import { AppError, find, insert, rows, update } from "./db.js";
import { answerWorkspace } from "./ai.js";
import { answerWorkspaceShortcut, workspaceShortcut, workspaceSources } from "./chat-workspace.js";
import { activeReminders, getOrganiser, preferences, tasksFrom } from "./store.js";
import { localDate } from "../domain.js";

const noAnswer = "I couldn’t find enough information in this workspace to answer that.";
const outsideWorkspace = "I can help with notes, action items, projects, planning, and progress in this workspace.";
const ignoredWords = new Set(("about according all also am an and are as at based be been by can could did do does for from had has have how if in into is last latest made " +
  "more most note notes recent said say saved send she should tell than that the their them then there these they this those through " +
  "together uploaded use was were what when where which who will with would you your me my of on or our to up us we").split(" "));
const meetingWords = String.raw`\m(meetings?|minutes|stand.?ups?|syncs?|retrospectives?)\M`;
const latestMeeting = /\b(?:last|latest|most recent)\s+(?:\w+\s+){0,2}(?:meeting|stand.?up|sync|retrospective)\b/i;
const generalTerms = new Set(("action actions again any anything app answer ask assigned assignee complete completed context count day deadline deadlines detail details done due " +
  "earlier explain find help is item items next now overdue owner planner planning priority project projects progress reminder reminders recap " +
  "left list many open same should show status task tasks today tomorrow update updates week work workspace").split(" "));
const followUpWords = /\b(?:it|its|they|them|their|he|him|she|her|that|those|these|same|more|earlier|again)\b|^and\b/i;
const words = text => text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [];

function keywords(question) {
  return [...new Set(words(question))].filter(word => !ignoredWords.has(word) && word !== "it").slice(0,16);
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

function searchTermsFor(question, history) {
  const latestAnswer = history.findLast(message => message.role === "assistant");
  const priorQuestion = history.filter(message => message.role === "user").at(-1)?.body || "";
  const terms = keywords(question);
  const followsRecord = Boolean(latestAnswer?.references_json?.length) &&
    followUpWords.test(question.trim()) && terms.every(term => generalTerms.has(term));
  return followsRecord ? [...new Set([...keywords(priorQuestion),...terms])].slice(0,16) : terms;
}

function recordMatches(source, anchors) {
  const facts = source.facts;
  const recordWords = new Set(words([source.title,facts.filename,facts.assignee,facts.project,facts.category,
    facts.details,facts.description,...(facts.tags || []),...(facts.passages || [])].join(" ")));
  return anchors.some(term => recordWords.has(term));
}

async function relevantNotes(tx, question, searchTerms, linkedNoteIds) {
  const latest = latestMeeting.test(question);
  const notes = latest ? await rows(tx,
    "select id,title,content,original,summary,created_at from notes where title ~* $1 or left(content,600) ~* $1 " +
    "order by (title ~* $1) desc,created_at desc,id limit 3",
    [meetingWords]) : searchTerms.length || linkedNoteIds.length ? await rows(tx,
    "with query as (select websearch_to_tsquery('english',$1) as terms) " +
    "select id,title,kind,content,original,summary,created_at,attachment->>'name' as filename from notes cross join query " +
    "where id=any($2::uuid[]) or to_tsvector('english',title || ' ' || content || ' ' || summary) @@ terms " +
      "or to_tsvector('english',coalesce(attachment->>'name','')) @@ terms " +
      "or (original <> content and to_tsvector('english',original) @@ terms) " +
    "order by ts_rank_cd(to_tsvector('english',title),terms) * 3 + (id=any($2::uuid[]))::int * 0.1 + " +
      "ts_rank_cd(to_tsvector('english',content || ' ' || summary),terms) + " +
      "case when original <> content then ts_rank_cd(to_tsvector('english',original),terms) else 0 end desc, created_at desc,id limit 6",
    [searchTerms.join(" OR "),linkedNoteIds]) : [];
  return notes.map(note => ({
    id:note.id,key:"note/"+note.id,view:"notes",title:note.title,requiresExcerpt:true,
    facts:{ saved_at:note.created_at,kind:note.kind,filename:note.filename,
      passages:passagesFor(note,searchTerms,latest ? 4 : 2,latest).filter(Boolean) },
  }));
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
  const shortcut = workspaceShortcut(question);
  if (shortcut) {
    const { timezone } = await preferences(tx);
    const day = localDate(timezone);
    const tasks = await tasksFrom(tx);
    const reminders = shortcut === "reminders" ? await activeReminders(tx,tasks,day,timezone) : [];
    return { conversation,question,quick:answerWorkspaceShortcut(shortcut,{ tasks,day,timezone,reminders }) };
  }
  const recent = conversation ? await rows(tx,"select role,body,references_json from ai_messages where conversation_id=$1 order by created_at desc,role,id desc limit 6",[id]) : [];
  const history = recent.reverse();
  const terms = searchTermsFor(question,history);
  const settings = await preferences(tx);
  const data = await getOrganiser(tx,settings);
  const scope = workspaceSources(data,question,terms);
  const notes = await relevantNotes(tx,question,terms,scope.linkedNoteIds);
  const anchored = terms.filter(term=>!generalTerms.has(term));
  const matches = [...notes,...scope.taskSources,...scope.projectSources].filter(source=>recordMatches(source,anchored));
  const usesWorkspaceView = Boolean(scope.scope || latestMeeting.test(question));
  return { conversation,question,history,terms,notes,scope,day:data.day,settings,matches,usesWorkspaceView,anchored,
    eligible:usesWorkspaceView || matches.length>0,
    hasData:Object.values(scope.totals).some(Boolean) };
}

function verifiedReferences(sources, citations) {
  const lookup = new Map(sources.map(source => [source.key,source]));
  const used = new Set();
  return citations.flatMap(({ source_key,excerpt }) => {
    const source = lookup.get(source_key);
    if (!source || used.has(source_key)) return [];
    if (source.requiresExcerpt && (!excerpt || !source.facts.passages.some(passage=>passage.includes(excerpt)))) return [];
    used.add(source_key);
    return [{ ...(source.id ? {id:source.id} : {}),view:source.view,title:source.title,
      excerpt:source.requiresExcerpt ? excerpt : source.summary }];
  });
}

function packSources(candidates) {
  const included = [];
  let remaining = 23_000;
  for (const source of candidates) {
    const fact = { key:source.key,title:source.title,facts:source.facts };
    const bytes = Buffer.byteLength(JSON.stringify(fact));
    if (bytes > remaining) continue;
    remaining -= bytes + 1;
    included.push(source);
  }
  return included;
}

export async function respondToQuestion(context, ai = process.env.OPENROUTER_API_KEY?.trim() ? answerWorkspace : null) {
  if (context.quick) return context.quick;
  const { question,history,notes,terms,settings,scope,day,hasData,eligible,matches,usesWorkspaceView,anchored } = context;
  if (!eligible) return { body:outsideWorkspace,references:[] };
  if (!hasData) return { body:noAnswer, references:[] };
  if (!ai) {
    const panel = scope.core.find(item=>item.key===scope.scope);
    if (panel && (!anchored.length || matches.length) && (scope.scope === "notes" ? !notes.length : scope.totals.tasks)) {
      const actions = scope.scope === "tasks" ? matches.filter(source=>source.view==="tasks").slice(0,3) : [];
      const sources = actions.length ? actions : [panel];
      return { body:actions.length ? "Here are the matching actions." : panel.summary,
        references:verifiedReferences(sources,sources.map(source=>({source_key:source.key}))) };
    }
    const candidates = usesWorkspaceView ? notes : matches.filter(source=>source.requiresExcerpt);
    const citations = candidates.slice(0,3).map(note => {
      const excerpt = note.facts.passages.flatMap(passage => passage.match(/[^.!?\r\n]+[.!?]?/g) || [passage])
        .sort((a,b) => scorePassage(b,terms) - scorePassage(a,terms))[0]?.trim().slice(0,500);
      return { source_key:note.key,excerpt };
    });
    const references = verifiedReferences(notes,citations);
    return { body:references.length ? "I found these passages in your saved notes." : noAnswer,references };
  }
  const included = packSources(usesWorkspaceView
    ? [...scope.core,...scope.projectSources,...scope.taskSources.slice(0,6),...notes,...scope.taskSources.slice(6)]
    : matches);
  const keys = new Set(included.map(source=>source.key));
  const { result } = await ai({
    question, today:day, timezone:settings.timezone,
    totals:scope.totals,
    task_records_shown:scope.taskSources.filter(source=>keys.has(source.key)).length,
    sources:included.map(({key,title,facts})=>({key,title,facts})),
    history:history.map(({role,body}) => ({ role,body:body.slice(0,700) })),
  }, settings);
  if (result.status === "outside_workspace") return { body:outsideWorkspace,references:[] };
  if (result.status !== "grounded" || !result.answer) return { body:noAnswer,references:[] };
  const references = verifiedReferences(included,result.references);
  if (!references.length || references.length !== result.references.length) return { body:noAnswer,references:[] };
  return { body:result.answer,references };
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
  return { id:conversation.id, title:conversation.title, messages:[user,assistant] };
}
