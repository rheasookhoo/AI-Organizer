import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { createTestDatabase, find, one, rows } from "../lib/server/db.js";
import { approvePlan, audit, openWorkspace, recur, saveFocus, saveRecord, saveTask, taskFrom, tasksFrom, undo } from "../lib/server/store.js";
import { analyseNote, applyReview, noteContext, persistReview, reviewFor, search, similarity } from "../lib/server/workflows.js";
import { generate, parseModelContent, transcribe } from "../lib/server/ai.js";
import { exportBackup, restoreBackup } from "../lib/server/backup.js";
import { extractDocument, validateFile } from "../lib/server/files.js";
import { noteResult, taskForm } from "../lib/validation.js";
import { defaults, nextOccurrence, priorityFor } from "../lib/domain.js";
import { createPlan, overlaps } from "../lib/planner.js";

let db;
before(async()=>{db=await createTestDatabase(true);});
after(async()=>{await db?.close();});
const make=(tx,title,extra={})=>saveTask(tx,taskForm.parse({title,...extra}));
const west="10000000-0000-4000-8000-000000000001";
const duplicate="30000000-0000-4000-8000-000000000001";
const action=(title,extra={})=>({
  title,description:"",owner:"",owner_source:"missing",due_date:null,deadline_source:"missing",
  deadline_question:"When should this task be due?",project_id:null,new_project:"",priority:"medium",
  impact:60,urgency:30,estimate:30,tags:[],excerpt:"",dependency_ids:[],prerequisite_titles:[],
  duplicate_id:null,match:"new",reason:"Follow up from captured note",...extra,
});
const response=(summary,tasks,other={})=>noteResult.parse({summary,tasks,decisions:[],items:[],tags:["test"],...other});

async function fixture(name, result) {
  const content=await readFile(new URL("../samples/"+name,import.meta.url),"utf8");
  const note=await db.tx(tx=>saveRecord(tx,"notes",null,{title:name,kind:"note",content,original:content}));
  const context=await db.tx(tx=>noteContext(tx,note.id));
  const output=await analyseNote(context,async(kind,input)=>{
    assert.equal(kind,"note");
    assert.equal(input.note.content,content);
    assert.ok(input.tasks.length>0);
    return {model:"fixture/text:free",result};
  });
  await db.tx(tx=>persistReview(tx,context,output));
  return db.tx(tx=>reviewFor(tx,note.id));
}

test("seed, date-only types, database-derived report and deduplication",async()=>{
  const first=await db.tx(openWorkspace);
  assert.equal(first.tasks.length,9);
  assert.equal(first.notes.length,3);
  assert.match(first.tasks[0].due_date,/^\d{4}-\d{2}-\d{2}$/);
  assert.equal(first.reports.length,2);
  assert.equal(first.reports.find(report=>report.period==="daily").metrics.active,6);
  const second=await db.tx(openWorkspace);
  assert.equal(second.reports.length,2);
  assert.equal(second.notifications.length,first.notifications.length);
});

test("sample 1: approved task and original excerpt persist across requests",async()=>{
  const excerpt="Naledi will review the accessibility checklist by 2026-12-23.";
  const review=await fixture("01-meeting.md",response("The release depends on accessibility sign-off.",[
    action("Review the accessibility checklist",{owner:"Naledi",owner_source:"explicit",due_date:"2026-12-23",deadline_source:"explicit",project_id:west,excerpt}),
    action("Send homepage copy",{owner:"Rowan",owner_source:"explicit",due_date:"2026-12-24",deadline_source:"explicit",
      excerpt:"Rowan will send the final homepage copy by 2026-12-24."}),
  ]));
  const item=review.suggestions.find(item=>item.proposal.owner==="Naledi");
  assert.equal(item.proposal.owner_source,"explicit");
  assert.equal(item.proposal.due_date,"2026-12-23");
  assert.equal((await db.tx(tasksFrom)).length,9);
  const result=await db.tx(tx=>applyReview(tx,review.note.id,[{id:item.id,mode:"create",same_run:[],
    task:taskForm.parse({title:item.proposal.title,owner:"Naledi",project_id:west,due_date:"2026-12-23",priority:"high"})}],
    {saveSummary:true,summary:"Accessibility remains a prerequisite."}));
  assert.equal(result.approved,1);
  assert.equal(result.remaining,1);
  const refreshed=await db.tx(tx=>reviewFor(tx,review.note.id));
  assert.equal(refreshed.note.original,review.note.original);
  assert.equal(refreshed.note.summary,"Accessibility remains a prerequisite.");
  assert.equal(refreshed.linked[0].excerpt,excerpt);
});

test("sample 2: a brain dump keeps ideas, reference and tasks separate",async()=>{
  const review=await fixture("02-brain-dump.txt",response("Personal administration and a possible new project.",[
    action("Update the budget tracker",{excerpt:"Need to update the budget tracker, maybe start with receipts from the weekend."}),
  ],{items:[
    {kind:"idea",content:"Template for handovers",excerpt:"Idea: make a template for recurring client handovers."},
    {kind:"reference",content:"Receipts in Personal Admin",excerpt:"Reference: the receipts folder is under Personal Admin."},
    {kind:"question",content:"Move planning meeting earlier?",excerpt:"Question: can we move the planning meeting earlier?"},
  ]}));
  assert.deepEqual(review.run.result.items.map(item=>item.kind),["idea","reference","question"]);
  assert.equal(review.suggestions.length,1);
});

test("sample 3: owner remains suggested and absent deadlines require a question",async()=>{
  const review=await fixture("03-missing-details.txt",response("Potential onboarding tasks without confirmed owners.",[
    action("Prepare accessibility summary",{owner:"Alex",owner_source:"suggested",due_date:"2026-12-25",deadline_source:"missing",
      excerpt:"For Client Onboarding, prepare a short accessibility summary for new customers."}),
  ]));
  const item=review.suggestions[0].proposal;
  assert.equal(item.owner_source,"suggested");
  assert.equal(item.due_date,null);
  assert.match(item.deadline_question,/due/i);
  assert.equal(review.linked.length,0);
});

test("sample 4: identical task can merge while retaining history and chosen priority",async()=>{
  assert.equal(similarity("Review homepage feedback!","review homepage feedback"),1);
  const review=await fixture("04-duplicate.txt",response("Repeated design instructions.",[action("Review homepage feedback",{
    excerpt:"Studio Website: please review the homepage feedback and consolidate the existing comments.",
  })]));
  assert.equal(review.suggestions[0].proposal.duplicate_id,duplicate);
  const previous=await db.tx(tx=>taskFrom(tx,duplicate));
  const count=(await db.tx(tasksFrom)).length;
  await db.tx(tx=>applyReview(tx,review.note.id,[{id:review.suggestions[0].id,mode:"merge",existing_id:duplicate,expected_at:previous.updated_at,same_run:[],
    task:taskForm.parse({title:previous.title,status:previous.status,description:"Consolidate comments",project_id:west})}]));
  const saved=await db.tx(tx=>taskFrom(tx,duplicate));
  assert.equal((await db.tx(tasksFrom)).length,count);
  assert.equal(saved.priority,"high");
  assert.ok(saved.description.includes(previous.description));
  assert.equal(saved.sources[0].note_id,review.note.id);
});

test("sample 5: conflicting decisions remain unchanged until confirmed",async()=>{
  const decisionId="50000000-0000-4000-8000-000000000001";
  const review=await fixture("05-conflict.txt",response("A changed deadline and a possible conflict.",[],{decisions:[{
    title:"Release before accessibility review",description:"Rowan reports a change in the launch condition.",decision_on:null,project_id:west,
    people:["Rowan"],excerpt:"Rowan says the team has abandoned that condition and wants to release before the accessibility review.",certainty:"explicit",conflict_id:decisionId,
  }]}));
  const prior=await db.tx(tx=>find(tx,"decisions",decisionId));
  assert.equal(prior.status,"confirmed");
  assert.equal(review.suggestions[0].proposal.conflict_id,decisionId);
  await db.tx(tx=>applyReview(tx,review.note.id,[{id:review.suggestions[0].id,mode:"update",existing_id:decisionId,expected_at:prior.updated_at,same_run:[],
    decision:{title:"Release exception confirmed",description:"Checked by user",decision_on:null,project_id:west,people:["Rowan"],note_id:review.note.id,task_id:null,status:"confirmed"}}]));
  assert.equal((await db.tx(tx=>find(tx,"decisions",decisionId))).status,"superseded");
  assert.ok(await db.tx(tx=>one(tx,"select id from decisions where supersedes_id=$1",[decisionId])));
});

test("sample 6: same-review prerequisites save in dependency order",async()=>{
  const review=await fixture("06-dependencies.txt",response("Collect files before preparing the kit.",[
    action("Collect updated brand files"),action("Assemble client brand kit",{prerequisite_titles:["Collect updated brand files"]}),
  ]));
  const parent=review.suggestions.find(item=>item.proposal.title==="Collect updated brand files");
  const child=review.suggestions.find(item=>item.proposal.title==="Assemble client brand kit");
  const makeChoice=(item,same_run)=>({id:item.id,mode:"create",same_run,task:taskForm.parse({title:item.proposal.title})});
  await assert.rejects(db.tx(tx=>applyReview(tx,review.note.id,[makeChoice(child,[parent.id])])),/prerequisite suggestion/);
  await db.tx(tx=>applyReview(tx,review.note.id,[makeChoice(child,[parent.id]),makeChoice(parent,[])]));
  const tasks=await db.tx(tasksFrom);
  assert.deepEqual(tasks.find(task=>task.title===child.proposal.title).dependencies,[tasks.find(task=>task.title===parent.proposal.title).id]);
});

test("cycles, blockers and stale task edits are rejected",async()=>{
  const first=await db.tx(tx=>make(tx,"Dependency A"));
  const second=await db.tx(tx=>make(tx,"Dependency B",{dependencies:[first.id]}));
  await assert.rejects(db.tx(tx=>saveTask(tx,taskForm.parse({title:first.title,dependencies:[second.id]}),{id:first.id})),/circular/);
  await assert.rejects(db.tx(tx=>saveTask(tx,taskForm.parse({title:second.title,dependencies:[first.id],status:"in_progress"}),{id:second.id})),/prerequisites/);
  await db.tx(tx=>saveTask(tx,taskForm.parse({title:first.title,status:"completed"}),{id:first.id}));
  const updated=await db.tx(tx=>saveTask(tx,taskForm.parse({title:second.title,dependencies:[first.id],status:"in_progress"}),{id:second.id}));
  assert.equal(updated.status,"in_progress");
  await assert.rejects(db.tx(tx=>saveTask(tx,taskForm.parse({title:"Old revision"}),{id:second.id,expected:second.updated_at})),/changed/);
});

test("recurring instances are unique and monthly recurrence returns to anchor date",async()=>{
  const repeat={kind:"monthly",interval:1,weekdays:[]};
  assert.equal(nextOccurrence(repeat,"2027-01-31","2027-01-31"),"2027-02-28");
  assert.equal(nextOccurrence(repeat,"2027-02-28","2027-01-31"),"2027-03-31");
  const root=await db.tx(tx=>saveTask(tx,taskForm.parse({title:"Recurring January work",due_date:"2027-01-31"}),{repeat}));
  await db.tx(tx=>recur(tx,"2027-03-31"));
  await db.tx(tx=>recur(tx,"2027-03-31"));
  const dates=(await db.tx(tasksFrom)).filter(task=>task.recurrence_id===root.recurrence_id).map(task=>task.due_date).sort();
  assert.deepEqual(dates,["2027-01-31","2027-02-28","2027-03-31"]);
});

test("planner respects capacity, commitments, working hours and dependencies",()=>{
  const day="2027-01-04";
  const tasks=[
    {id:"a",title:"One",estimate:30,status:"todo",due_date:day,dependencies:[]},
    {id:"b",title:"Two",estimate:30,status:"todo",due_date:day,dependencies:["a"]},
    {id:"c",title:"Too large",estimate:200,status:"todo",dependencies:[]},
  ];
  const events=[{start_at:day+"T09:00:00+02:00",end_at:day+"T10:00:00+02:00",kind:"personal"}];
  const plan=createPlan({day,tasks,events,settings:{...defaults,capacity:45},now:new Date("2027-01-03T16:00:00Z")});
  const all=[...events,...plan.items];
  all.forEach((item,index)=>assert.ok(all.every((other,i)=>index===i||!overlaps(item,other))));
  assert.equal(plan.items.filter(item=>item.task_id).length,1);
  assert.match(plan.unscheduled.find(item=>item.id==="b").reason,/prerequisite|first/);
  assert.match(plan.unscheduled.find(item=>item.id==="c").reason,/capacity/);
  assert.ok(priorityFor(tasks[0],tasks,day).score>=priorityFor(tasks[2],tasks,day).score);
});

test("rejected schedule approval saves no partial blocks and preserves deadline",async()=>{
  const day="2099-01-05";
  const task=await db.tx(tx=>make(tx,"Plan approval task",{due_date:day}));
  const planned={ title:"Planned slot",start_at:day+"T08:00:00Z",end_at:day+"T09:00:00Z",kind:"work",task_id:task.id };
  await db.tx(tx=>saveRecord(tx,"calendar_events",null,{...planned,title:"Existing appointment",task_id:null}));
  await db.tx(tx=>saveRecord(tx,"daily_plans",null,{day,state:"pending",proposal:{items:[{...planned,start_at:day+"T07:00:00Z",end_at:day+"T08:00:00Z"},planned],unscheduled:[],warnings:[],insight:""}}));
  await assert.rejects(db.tx(tx=>approvePlan(tx,day,[0,1])),/overlaps/);
  assert.equal((await db.tx(tx=>rows(tx,"select id from calendar_events where task_id=$1",[task.id]))).length,0);
  const approved=await db.tx(tx=>approvePlan(tx,day,[0]));
  assert.equal(approved.state,"approved");
  assert.equal((await db.tx(tx=>taskFrom(tx,task.id))).due_date,day);
});

test("validated AI output, transient rate limits and a successful provider fixture",async()=>{
  assert.throws(()=>parseModelContent({choices:[{message:{content:"not-json"}}]},noteResult),/invalid JSON/);
  assert.throws(()=>parseModelContent({choices:[{message:{content:'{"summary":"Missing fields"}'}}]},noteResult),/incomplete/);
  const before=process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY="fixture-key";
  const model={id:"fixture/text:free",architecture:{input_modalities:["text"],output_modalities:["text"]},
    supported_parameters:["structured_outputs"],pricing:{prompt:"0",completion:"0"},context_length:32000};
  let attempts=0;
  const mock=async(url,request)=>{
    if(url.endsWith("/models"))return Response.json({data:[model]});
    attempts++;
    const body=JSON.parse(request.body);
    assert.equal(body.model,model.id);assert.equal(body.response_format.type,"json_schema");
    assert.equal(body.provider.require_parameters,true);
    assert.deepEqual(body.plugins,[{id:"response-healing"}]);
    if(attempts===1)return new Response("",{status:503});
    return Response.json({choices:[{message:{content:'{"text":"Briefing from measured work"}'}}]});
  };
  try {
    assert.equal((await generate("briefing",{},defaults,mock)).result.text,"Briefing from measured work");
    assert.equal(attempts,2);
    await assert.rejects(generate("briefing",{},defaults,async url=>url.endsWith("/models")?Response.json({data:[model]}):new Response("",{status:429})),/rate limited/);
  }finally{if(before===undefined)delete process.env.OPENROUTER_API_KEY;else process.env.OPENROUTER_API_KEY=before;}
});

test("configured model fallback validates output and never masks a credential error",async()=>{
  const prior={key:process.env.OPENROUTER_API_KEY,fallback:process.env.OPENROUTER_FALLBACK_MODEL};
  const modality={input_modalities:["text"],output_modalities:["text"]};
  const primary={id:"fixture/primary",architecture:modality,supported_parameters:["structured_outputs"]};
  const secondary={id:"fixture/secondary",architecture:modality,supported_parameters:["response_format"]};
  process.env.OPENROUTER_API_KEY="fixture-key";
  process.env.OPENROUTER_FALLBACK_MODEL=secondary.id;
  const settings={...defaults,text_model:primary.id};
  const calls=[];
  const fixture=content=>Response.json({choices:[{message:{content}}]});
  const provider=(failPrimary, available=[primary,secondary])=>async (url,request)=>{
    if(url.endsWith("/models"))return Response.json({data:available});
    const {model,response_format}=JSON.parse(request.body);
    calls.push([model,response_format.type]);
    return model===primary.id ? failPrimary() : fixture('{"text":"Validated fallback"}');
  };
  try {
    const afterInvalidJson=await generate("briefing",{},settings,provider(()=>fixture("invalid")));
    assert.deepEqual(afterInvalidJson,{model:secondary.id,result:{text:"Validated fallback"}});
    assert.deepEqual(calls.splice(0),[[primary.id,"json_schema"],[secondary.id,"json_object"]]);

    const afterRateLimit=await generate("briefing",{},settings,provider(()=>new Response("",{status:429})));
    assert.equal(afterRateLimit.model,secondary.id);
    assert.deepEqual(calls.splice(0).map(([model])=>model),[primary.id,secondary.id]);

    const afterUnavailable=await generate("briefing",{},settings,provider(()=>fixture("unused"),[secondary]));
    assert.equal(afterUnavailable.model,secondary.id);
    assert.deepEqual(calls.splice(0).map(([model])=>model),[secondary.id]);

    await assert.rejects(generate("briefing",{},settings,provider(()=>new Response("",{status:401}))),/rejected the API key/);
    assert.deepEqual(calls.map(([model])=>model),[primary.id]);
  }finally{
    if(prior.key===undefined)delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY=prior.key;
    if(prior.fallback===undefined)delete process.env.OPENROUTER_FALLBACK_MODEL;
    else process.env.OPENROUTER_FALLBACK_MODEL=prior.fallback;
  }
});

test("extraction keeps CSV cells and rejects misleading file type",async()=>{
  const doc=await extractDocument(new File(['Owner,Task,Date\n"Naledi, Lead",Review,2026-12-23'],"capture.csv"));
  assert.match(doc.content,/2\tNaledi, Lead\tReview\t2026-12-23/);
  await assert.rejects(validateFile(new File(["not audio"],"clip.wav"),"audio"),/do not match/);
  await assert.rejects(validateFile(new File(["not a document"],"clip.pdf"),"document"),/does not contain a PDF/);
  assert.equal((await extractDocument(new File(["# Capture\nDetails"],"capture.md"))).content,"# Capture\nDetails");
});

test("PDF, Word and Excel previews preserve readable content and blank spreadsheet cells",async()=>{
  const fixtureFile=async name=>new File([await readFile(new URL("./fixtures/"+name,import.meta.url))],name);
  assert.match((await extractDocument(await fixtureFile("text.pdf"))).content,/Ari to review the schedule/);
  await assert.rejects(extractDocument(await fixtureFile("no-text.pdf")),/no readable text/);
  assert.match((await extractDocument(await fixtureFile("handover.docx"))).content,/Ari to confirm the schedule/);
  const result=await extractDocument(await fixtureFile("structured.xlsx"));
  assert.match(result.content,/Sheet: Launch plan/);
  assert.match(result.content,/2\tNaledi\t\tReview copy/);
});

test("transcription verifies the dedicated speech-to-text catalogue and validates the response",async()=>{
  const before=process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY="fixture-key";
  const audio=new File(["RIFF0000WAVEexample"],"recording.wav");
  const model="fixture/transcription";
  try {
    const value=await transcribe(audio,{...defaults,audio_model:model},async(url,request)=>{
      if(url.endsWith("output_modalities=transcription"))return Response.json({data:[{id:model}]});
      assert.ok(url.endsWith("/audio/transcriptions"));
      const body=JSON.parse(request.body);
      assert.equal(body.input_audio.format,"wav");
      assert.equal(body.model,model);
      return Response.json({text:"Edited source transcript"});
    });
    assert.equal(value,"Edited source transcript");
    await assert.rejects(transcribe(audio,{...defaults,audio_model:"fixture/unsupported"},async()=>Response.json({data:[{id:model}]})),/not listed for transcription/);
  }finally{if(before===undefined)delete process.env.OPENROUTER_API_KEY;else process.env.OPENROUTER_API_KEY=before;}
});

test("focus persistence, search, undo and structural backup restoration",async()=>{
  const task=await db.tx(tx=>make(tx,"Focus search unique cue",{owner:"Casey"}));
  const input={id:crypto.randomUUID(),task_id:task.id,started_at:"2026-12-20T08:00:00Z",ended_at:"2026-12-20T08:30:00Z",seconds:1800,mode:"pomodoro"};
  await db.tx(tx=>saveFocus(tx,input));
  await db.tx(tx=>saveFocus(tx,input));
  assert.equal((await db.tx(tx=>taskFrom(tx,task.id))).actual,30);
  assert.ok((await db.tx(tx=>search(tx,"Casey"))).some(item=>item.id===task.id&&item.view==="tasks"));
  const old=await db.tx(tx=>make(tx,"Undo original"));
  await db.tx(tx=>saveTask(tx,taskForm.parse({title:"Undo changed"}),{id:old.id,initiator:"ai"}));
  const entry=await db.tx(tx=>one(tx,"select id from activity_logs where record_id=$1 and initiator='ai'",[old.id]));
  await db.tx(tx=>undo(tx,entry.id));
  assert.equal((await db.tx(tx=>taskFrom(tx,old.id))).title,"Undo original");
  await assert.rejects(db.tx(tx=>undo(tx,entry.id)),/cannot be undone/);
  const exported=await db.tx(exportBackup);
  await db.tx(tx=>make(tx,"Created after backup"));
  await db.tx(tx=>restoreBackup(tx,JSON.parse(JSON.stringify(exported))));
  assert.equal((await db.tx(tasksFrom)).length,exported.data.tasks.length);
  const broken={...exported,version:2};
  await assert.rejects(db.tx(tx=>restoreBackup(tx,broken)));
  assert.equal((await db.tx(tasksFrom)).length,exported.data.tasks.length);
});
