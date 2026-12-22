import { AppError, find, insert, rows, update } from "./db.js";
import { answerNotes } from "./ai.js";
import { preferences } from "./store.js";

const noAnswer = "I couldn’t find an answer in your saved notes.";
const ignoredWords = new Set(("about according all also and are based been can could did does from had has have how into last latest made " +
  "more most note notes recent said say saved send she should tell than that the their them then there these they this those through " +
  "together uploaded use was were what when where which who will with would you your").split(" "));
const meetingWords = String.raw`\m(meetings?|minutes|stand.?ups?|syncs?|retrospectives?)\M`;
const latestMeeting = /\b(?:last|latest|most recent)\s+(?:\w+\s+){0,2}(?:meeting|stand.?up|sync|retrospective)\b/i;

function keywords(question) {
  return [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])]
    .filter(word => !ignoredWords.has(word) && word !== "me" && word !== "it").slice(0,16);
}

function scorePassage(passage, terms) {
  const text = passage.toLowerCase();
  return terms.reduce((score, word) => score + Number(text.includes(word)), 0);
}

function passagesFor(note, terms, limit, includeOpening) {
  const items = new Set();
  for (const text of [note.content, note.original, note.summary]) {
    for (let offset = 0; offset < text.length; offset += 780) {
      items.add(text.slice(offset, offset + 1000).trim());
      if (offset + 1000 >= text.length) break;
    }
  }
  const ranked = [...items].map(passage => ({ passage, score:scorePassage(passage,terms) }))
    .sort((a,b) => b.score - a.score).slice(0,limit).map(item => item.passage);
  return includeOpening ? [...new Set([note.content.slice(0,1000).trim(),...ranked])].slice(0,limit) : ranked;
}

async function relevantNotes(tx, question, history) {
  const priorQuestion = history.filter(message => message.role === "user").at(-1)?.body || "";
  const terms = keywords(question);
  const searchTerms = terms.length >= 3 ? terms : [...new Set([...terms, ...keywords(priorQuestion)])].slice(0,16);
  const latest = latestMeeting.test(question);
  const notes = latest ? await rows(tx,
    "select id,title,content,original,summary,created_at from notes where title ~* $1 or left(content,600) ~* $1 " +
    "order by (title ~* $1) desc,created_at desc,id limit 3",
    [meetingWords]) : searchTerms.length ? await rows(tx,
    "with query as (select websearch_to_tsquery('english',$1) as terms) " +
    "select id,title,content,original,summary,created_at from notes cross join query " +
    "where to_tsvector('english',title || ' ' || content || ' ' || summary) @@ terms " +
      "or (original <> content and to_tsvector('english',original) @@ terms) " +
    "order by ts_rank_cd(to_tsvector('english',title),terms) * 3 + " +
      "ts_rank_cd(to_tsvector('english',content || ' ' || summary),terms) + " +
      "case when original <> content then ts_rank_cd(to_tsvector('english',original),terms) else 0 end desc, created_at desc,id limit 6",
    [searchTerms.join(" OR ")]) : [];
  return {
    terms:searchTerms,
    notes:notes.map(note => ({
      id:note.id, title:note.title, saved_at:note.created_at,
      passages:passagesFor(note,searchTerms,latest ? 4 : 2,latest),
    })),
  };
}

export async function chatThread(tx, id) {
  const conversations = await rows(tx,"select id,title from ai_conversations order by updated_at desc,id limit 40");
  if (!id) return { conversations, messages:[] };
  await find(tx,"ai_conversations",id);
  const messages = await rows(tx,"select id,role,body,references_json from ai_messages where conversation_id=$1 order by created_at desc,role,id desc limit 100",[id]);
  return { conversations, messages:messages.reverse() };
}

export async function chatContext(tx, id, question) {
  const conversation = id ? await find(tx,"ai_conversations",id) : null;
  const recent = conversation ? await rows(tx,"select role,body from ai_messages where conversation_id=$1 order by created_at desc,role,id desc limit 6",[id]) : [];
  const history = recent.reverse();
  const { terms, notes } = await relevantNotes(tx,question,history);
  return { conversation, question, history, terms, notes, settings:await preferences(tx) };
}

function citedNotes(notes, citations) {
  const sources = new Map(notes.map(note => [note.id,note]));
  const used = new Set();
  return citations.flatMap(({ note_id, excerpt }) => {
    const note = sources.get(note_id);
    if (!note || used.has(note_id) || !note.passages.some(passage => passage.includes(excerpt))) return [];
    used.add(note_id);
    return [{ id:note.id, view:"notes", title:note.title, excerpt }];
  });
}

export async function respondToQuestion(context, ai = process.env.OPENROUTER_API_KEY?.trim() ? answerNotes : null) {
  const { question, history, notes, terms, settings } = context;
  if (!notes.length) return { body:noAnswer, references:[] };
  if (!ai) {
    const citations = notes.slice(0,3).map(note => {
      const excerpt = note.passages.flatMap(passage => passage.match(/[^.!?\r\n]+[.!?]?/g) || [passage])
        .sort((a,b) => scorePassage(b,terms) - scorePassage(a,terms))[0].trim().slice(0,500);
      return { note_id:note.id, excerpt };
    });
    return { body:"I found these passages in your saved notes.", references:citedNotes(notes,citations) };
  }
  const { result } = await ai({
    question, notes, timezone:settings.timezone,
    history:history.map(({role,body}) => ({ role,body:body.slice(0,700) })),
  }, settings);
  const references = citedNotes(notes,result.references);
  return { body:references.length ? result.answer : noAnswer, references };
}

export async function saveChatTurn(tx, context, response) {
  const previous = context.conversation;
  if (previous) {
    const current = await find(tx,"ai_conversations",previous.id);
    if (current.updated_at !== previous.updated_at) throw new AppError("This conversation changed. Open it again before sending another question.",409);
  }
  const conversation = previous
    ? await update(tx,"ai_conversations",previous.id,{})
    : await insert(tx,"ai_conversations",{ title:context.question.slice(0,180) });
  const user = await insert(tx,"ai_messages",{ conversation_id:conversation.id,role:"user",body:context.question });
  const assistant = await insert(tx,"ai_messages",{
    conversation_id:conversation.id, role:"assistant", body:response.body, references_json:response.references,
  });
  return { id:conversation.id, messages:[user,assistant] };
}
