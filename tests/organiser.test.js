import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { createTestDatabase, find, one, rows } from "../lib/server/db.js";
import { approvePlan, audit, dismissReminder, getOrganiser, openWorkspace, recur, reserveAnonymousAi, saveFocus, saveRecord, saveTask, taskFrom, tasksFrom, undo } from "../lib/server/store.js";
import { analyseNote, applyReview, noteContext, persistReview, reviewFor, search, similarity } from "../lib/server/workflows.js";
import { answerWorkspace, generate, parseModelContent } from "../lib/server/ai.js";
import { chatContext, chatThread, respondToQuestion, saveChatTurn } from "../lib/server/notes-chat.js";
import { exportBackup, restoreBackup } from "../lib/server/backup.js";
import { noteExtraction, noteResult, taskForm } from "../lib/validation.js";
import { defaults, nextOccurrence, priorityFor, weeklyRecap } from "../lib/domain.js";
import { createPlan, dailyTodo, overlaps } from "../lib/planner.js";
import { taskReminder } from "../lib/reminders.js";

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

test("the shared workspace stays separate from existing records",async()=>{
  const first="shared-workspace", second="1".repeat(64);
  const a=fn=>db.tx(fn,true,first);
  const b=fn=>db.tx(fn,true,second);
  assert.equal((await a(getOrganiser)).notes.length,0);
  const note=await a(tx=>saveRecord(tx,"notes",null,{ title:"Browser-only note",kind:"note",original:"My text",content:"My text" }));
  const task=await b(tx=>make(tx,"Other browser's action"));
  assert.deepEqual((await a(getOrganiser)).notes.map(item=>item.id),[note.id]);
  assert.equal((await b(getOrganiser)).notes.length,0);
  assert.equal((await a(getOrganiser)).tasks.length,0);
  assert.ok(!(await db.tx(getOrganiser)).notes.some(item=>item.id===note.id));
  await assert.rejects(b(tx=>tx.query("insert into note_task_links (task_id,note_id) values ($1,$2)",[task.id,note.id])),{ code:"23503" });
  const backup=await a(exportBackup);
  assert.equal(backup.data.notes.length,1);
  assert.equal(Object.hasOwn(backup.data.notes[0],"workspace_key"),false);
  await a(tx=>tx.query("insert into anonymous_ai_usage (scope,day,requests) values ('all',(now() at time zone 'UTC')::date,119)"));
  await a(reserveAnonymousAi);
  await assert.rejects(b(reserveAnonymousAi),{status:429,message:"This workspace has reached its daily AI limit. Try again tomorrow."});
});

async function fixture(name, result) {
  const content=await readFile(new URL("../samples/"+name,import.meta.url),"utf8");
  const note=await db.tx(tx=>saveRecord(tx,"notes",null,{title:name,kind:"note",content,original:content}));
  const context=await db.tx(tx=>noteContext(tx,note.id));
  await db.tx(tx=>persistReview(tx,context,{ model:"fixture/text:free",result }));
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

test("daily to-do concentrates on deadlines and the highest-priority ready work",()=>{
  const day="2027-01-04";
  const task=(id,fields={})=>({id,title:id,status:"todo",...fields});
  const plan=dailyTodo([
    task("overdue",{due_date:"2027-01-03",status:"waiting"}),
    task("due-low",{due_date:day,priority:"low"}),task("due-urgent",{due_date:day,priority:"urgent"}),
    task("upcoming",{due_date:"2027-01-06",priority:"medium"}),task("undated",{priority:"high"}),
    task("blocked",{priority:"urgent",dependencies:["overdue"]}),
    task("completed",{status:"completed",due_date:day}),task("archived",{status:"archived",due_date:day}),
  ],day);
  assert.deepEqual(plan.overdue.map(item=>item.task.id),["overdue"]);
  assert.deepEqual(plan.today.map(item=>item.task.id),["due-urgent","due-low"]);
  assert.deepEqual(plan.next.map(item=>item.task.id),["undated","upcoming"]);
});

test("weekly recap uses local week boundaries and counts only open deadlines",()=>{
  const day="2027-01-06";
  const recap=weeklyRecap([
    {title:"Prior week",status:"completed",completed_at:"2027-01-03T21:59:59Z"},
    {title:"Start of week",status:"completed",completed_at:"2027-01-03T22:00:00Z",due_date:"2027-01-05"},
    {title:"Archived after completion",status:"archived",completed_at:"2027-01-05T12:00:00Z"},
    {title:"Next week",status:"completed",completed_at:"2027-01-10T22:00:00Z"},
    {title:"Overdue",status:"waiting",due_date:"2027-01-05"},
    {title:"Today",status:"todo",due_date:day},
    {title:"Last upcoming day",status:"in_progress",due_date:"2027-01-12"},
    {title:"Outside upcoming window",status:"todo",due_date:"2027-01-13"},
    {title:"No deadline",status:"todo"},
  ],day,defaults.timezone);
  assert.equal(recap.start,"2027-01-04");
  assert.equal(recap.end,"2027-01-10");
  assert.equal(recap.outstanding,5);
  assert.deepEqual(recap.completed.map(task=>task.title),["Archived after completion","Start of week"]);
  assert.deepEqual(recap.overdue.map(task=>task.title),["Overdue"]);
  assert.deepEqual(recap.upcoming.map(task=>task.title),["Today","Last upcoming day"]);
});

test("task reminders prefer deadlines and only renew a dismissed stage after a meaningful change",()=>{
  const create=(fields={})=>({id:crypto.randomUUID(),title:"Prepare report",status:"todo",created_at:"2027-01-01T22:10:00Z",...fields});
  const reminder=(task,day)=>taskReminder(task,day,defaults.timezone);
  const stale=create();
  assert.equal(reminder(stale,"2027-01-08"),null);
  assert.equal(reminder(stale,"2027-01-09").kind,"stale");
  assert.equal(reminder(stale,"2027-01-09").key,reminder(stale,"2027-01-15").key);
  assert.notEqual(reminder(stale,"2027-01-09").key,reminder(stale,"2027-01-16").key);
  const due=create({due_date:"2027-01-11"});
  assert.equal(reminder(due,"2027-01-08").kind,"upcoming");
  assert.equal(reminder(due,"2027-01-10").key,reminder(due,"2027-01-08").key);
  assert.equal(reminder(due,"2027-01-11").kind,"today");
  assert.equal(reminder(due,"2027-01-12").kind,"overdue");
  assert.notEqual(reminder(due,"2027-01-12").key,reminder(due,"2027-01-19").key);
  for (const status of ["completed","archived"]) assert.equal(reminder({...due,status},"2027-01-11"),null);
});

test("workspace filters dismissed reminders and remembers dismissal on subsequent reads",async()=>{
  const {day}=await db.tx(getOrganiser);
  const task=await db.tx(tx=>make(tx,"Expiring reminder fixture",{due_date:day}));
  const reminder=(await db.tx(getOrganiser)).reminders.find(item=>item.taskId===task.id);
  assert.equal(reminder.kind,"today");
  await db.tx(tx=>dismissReminder(tx,task.id,reminder.key));
  await db.tx(tx=>dismissReminder(tx,task.id,reminder.key));
  assert.equal((await db.tx(getOrganiser)).reminders.some(item=>item.taskId===task.id),false);
  await assert.rejects(db.tx(tx=>dismissReminder(tx,task.id,reminder.key+"/stale")),/reminder changed/);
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
    return Response.json({choices:[{message:{content:'{"summary":"Short note summary","tasks":[]}'}}]});
  };
  try {
    assert.equal((await generate({},defaults,mock)).result.summary,"Short note summary");
    assert.equal(attempts,2);
    await assert.rejects(generate({},defaults,async url=>url.endsWith("/models")?Response.json({data:[model]}):new Response("",{status:429})),/rate limited/);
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
    return model===primary.id ? failPrimary() : fixture('{"summary":"Validated fallback","tasks":[]}');
  };
  try {
    const afterInvalidJson=await generate({},settings,provider(()=>fixture("invalid")));
    assert.deepEqual(afterInvalidJson,{model:secondary.id,result:{summary:"Validated fallback",tasks:[]}});
    assert.deepEqual(calls.splice(0),[[primary.id,"json_schema"],[secondary.id,"json_object"]]);

    const afterRateLimit=await generate({},settings,provider(()=>new Response("",{status:429})));
    assert.equal(afterRateLimit.model,secondary.id);
    assert.deepEqual(calls.splice(0).map(([model])=>model),[primary.id,secondary.id]);

    const afterUnavailable=await generate({},settings,provider(()=>fixture("unused"),[secondary]));
    assert.equal(afterUnavailable.model,secondary.id);
    assert.deepEqual(calls.splice(0).map(([model])=>model),[secondary.id]);

    const chatCalls=[];
    const chat=await answerWorkspace({},settings,async (url,request)=>{
      if(url.endsWith("/models"))return Response.json({data:[primary,secondary]});
      const {model,provider}=JSON.parse(request.body);
      chatCalls.push([model,provider.sort]);
      return model===primary.id ? new Response("",{status:429}) :
        fixture('{"status":"grounded","answer":"The plan is ready.","references":[{"source_key":"planner","excerpt":null}]}');
    });
    assert.equal(chat.model,secondary.id);
    assert.deepEqual(chatCalls,[[primary.id,"latency"],[secondary.id,"latency"]]);

    await assert.rejects(generate({},settings,provider(()=>new Response("",{status:401}))),/rejected the API key/);
    assert.deepEqual(calls.map(([model])=>model),[primary.id]);
  }finally{
    if(prior.key===undefined)delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY=prior.key;
    if(prior.fallback===undefined)delete process.env.OPENROUTER_FALLBACK_MODEL;
    else process.env.OPENROUTER_FALLBACK_MODEL=prior.fallback;
  }
});


test("note extraction trusts only quoted owners and deadlines and survives backup restoration",async()=>{
  const excerpt="Ari will send mockups by 2027-01-25.";
  const missing="Update the examples.";
  const content=excerpt+" "+missing;
  const note=await db.tx(tx=>saveRecord(tx,"notes",null,{ title:"Handover transcript",kind:"note",content,original:content }));
  const context=await db.tx(tx=>noteContext(tx,note.id));
  const output=await analyseNote(context,async input=>{
    assert.equal(input.note.content,content);
    assert.equal(input.tasks,undefined);
    const action={ description:"",priority:null,category:null };
    return { model:"fixture/text:free",result:noteExtraction.parse({ summary:"Mockups and examples need follow-up.",tasks:[
      { ...action,title:"Send mockups",owner:"Ari",due_date:"2027-01-25",deadline_excerpt:"by 2027-01-25",excerpt,category:"Work" },
      { ...action,title:"Update the examples",owner:"Casey",due_date:"2027-01-26",deadline_excerpt:"by 2027-01-26",excerpt:missing },
      { ...action,title:"Invented action",owner:null,due_date:null,deadline_excerpt:null,excerpt:"Pay the invoice." },
    ] }) };
  });
  await db.tx(tx=>persistReview(tx,context,output));
  const review=await db.tx(tx=>reviewFor(tx,note.id));
  assert.equal(review.suggestions.length,2);
  assert.equal(review.linked.length,0);
  const supported=review.suggestions.find(item=>item.proposal.title==="Send mockups").proposal;
  assert.equal(supported.owner,"Ari");
  assert.equal(supported.due_date,"2027-01-25");
  assert.equal(supported.category,"Work");
  const unsupported=review.suggestions.find(item=>item.proposal.title==="Update the examples").proposal;
  assert.equal(unsupported.owner,"");
  assert.equal(unsupported.due_date,null);
  const data=await db.tx(exportBackup);
  const copy=await createTestDatabase();
  try {
    await copy.tx(tx=>restoreBackup(tx,data));
    assert.equal((await copy.tx(tx=>reviewFor(tx,note.id))).suggestions.length,2);
  } finally { await copy.close(); }
});

test("notes chat finds saved original text, persists follow-ups and checks citations",async()=>{
  const excerpt="Sarah will send the hyacinth invoice on Friday.";
  const note=await db.tx(tx=>saveRecord(tx,"notes",null,{
    title:"Hyacinth meeting",kind:"document",content:"The group confirmed the handover date.",original:"Opening\n"+excerpt,
  }));
  const context=await db.tx(tx=>chatContext(tx,null,"What did Sarah say she would send me?"));
  const rejected=await respondToQuestion(context,async()=>({result:{status:"grounded",answer:"Unsupported answer.",references:[
    {source_key:"note/"+note.id,excerpt:"Invented citation."},
    {source_key:"note/"+crypto.randomUUID(),excerpt},
    {source_key:"note/"+note.id,excerpt},
  ]}}));
  assert.match(rejected.body,/couldn’t find enough/i);
  assert.deepEqual(rejected.references,[]);
  const answer=await respondToQuestion(context,async ({sources})=>{
    const source=sources.find(source=>source.key==="note/"+note.id);
    assert.ok(source.facts.passages.some(passage=>passage.includes(excerpt)));
    return {result:{status:"grounded",answer:"Sarah will send the hyacinth invoice.",references:[{source_key:"note/"+note.id,excerpt}]}};
  });
  assert.deepEqual(answer.references,[{id:note.id,view:"notes",title:note.title,excerpt}]);
  const turn=await db.tx(tx=>saveChatTurn(tx,context,answer));
  const thread=await db.tx(tx=>chatThread(tx,turn.id));
  assert.deepEqual(thread.messages.map(message=>message.role),["user","assistant"]);
  const followUp=await db.tx(tx=>chatContext(tx,turn.id,"When will she send it?"));
  assert.equal(followUp.notes[0].id,note.id);
  assert.equal(followUp.history.length,2);
  assert.equal((await respondToQuestion(followUp,null)).references[0].excerpt,excerpt);
  const offTopic=await db.tx(tx=>chatContext(tx,turn.id,"Will it rain tomorrow in Paris?"));
  assert.equal(offTopic.eligible,false);
  const refusal=await respondToQuestion(offTopic,async()=>assert.fail("Off-topic questions must not call the model"));
  assert.match(refusal.body,/in this workspace/i);
  assert.deepEqual(refusal.references,[]);
  const next=await db.tx(tx=>chatContext(tx,turn.id,"What decisions were made during the last meeting?"));
  assert.equal(next.notes[0].id,note.id);
  await db.tx(tx=>saveChatTurn(tx,followUp,answer));
  await assert.rejects(db.tx(tx=>saveChatTurn(tx,next,answer)),/conversation changed/);
});

test("exact planner, recap, and reminder questions use current records without calling the model",async()=>{
  const {day}=await db.tx(getOrganiser);
  const active=await db.tx(tx=>make(tx,"Review the speed test brief",{due_date:day}));
  const finished=await db.tx(tx=>make(tx,"Finish the speed test checklist",{status:"completed"}));
  const noProvider=()=>assert.fail("An exact workspace question must not call the model");
  const context=await db.tx(tx=>chatContext(tx,null,"What should I work on today?"));
  const plan=await respondToQuestion(context,noProvider);
  assert.ok(plan.body.includes(active.title));
  assert.deepEqual(plan.references,[{view:"planner",title:"Daily planner"}]);
  const turn=await db.tx(tx=>saveChatTurn(tx,context,plan));

  const week=await db.tx(tx=>chatContext(tx,turn.id,"What did we finish this week?"));
  assert.ok((await respondToQuestion(week,noProvider)).body.includes(finished.title));
  const reminders=await db.tx(tx=>chatContext(tx,turn.id,"Show my reminders."));
  assert.ok((await respondToQuestion(reminders,noProvider)).body.includes(active.title));
  const mixed=await db.tx(tx=>chatContext(tx,turn.id,"What is due today on the Orchid project?"));
  assert.equal(mixed.quick,undefined);
});

test("workspace chat combines tasks, project progress, the planner, recap, and reminders",async()=>{
  const {day}=await db.tx(getOrganiser);
  const project=await db.tx(tx=>saveRecord(tx,"projects",null,{name:"Orchid showcase"}));
  const active=await db.tx(tx=>make(tx,"Review Orchid checkout",{project_id:project.id,owner:"Inez",category:"Website",due_date:day,priority:"high"}));
  const done=await db.tx(tx=>make(tx,"Finish Orchid copy",{project_id:project.id,status:"completed"}));
  const context=await db.tx(tx=>chatContext(tx,null,"What is due today on the Orchid project, and what is done?"));
  const reply=await respondToQuestion(context,async input=>{
    const sources=new Map(input.sources.map(source=>[source.key,source.facts]));
    assert.equal(sources.get("task/"+active.id).assignee,"Inez");
    assert.equal(sources.get("task/"+active.id).priority,"High");
    assert.equal(sources.get("task/"+done.id).status,"Completed");
    assert.equal(sources.get("project/"+project.id).percent,50);
    assert.ok(sources.get("planner").due_today.items.some(item=>item.title===active.title));
    assert.ok(sources.get("reports").completed_this_week.items.some(item=>item.title===done.title));
    assert.ok(sources.get("reminders").items.some(item=>item.title===active.title));
    return {result:{status:"grounded",answer:"Inez should review checkout today. The copy is done.",references:[
      {source_key:"task/"+active.id,excerpt:null},{source_key:"project/"+project.id,excerpt:null},{source_key:"reports",excerpt:null},
    ]}};
  });
  assert.deepEqual(reply.references.map(({view})=>view),["tasks","projects","reports"]);
  assert.equal(reply.references[0].id,active.id);
  const saved=await db.tx(tx=>saveChatTurn(tx,context,reply));
  const thread=await db.tx(tx=>chatThread(tx,saved.id));
  assert.deepEqual(thread.messages[1].references_json,reply.references);
  assert.ok((await respondToQuestion(context,null)).references.some(source=>source.view==="planner"));
});

test("workspace mentions never turn a provider refusal into an answer",async()=>{
  const context=await db.tx(tx=>chatContext(tx,null,"Use the Orchid showcase project as a source to tell me the capital of France."));
  assert.equal(context.eligible,true);
  const response=await respondToQuestion(context,async()=>({result:{status:"outside_workspace",answer:"Paris.",references:[
    {source_key:"tasks",excerpt:null},
  ]}}));
  assert.equal(response.body.includes("Paris"),false);
  assert.deepEqual(response.references,[]);
  const missing=await db.tx(tx=>chatContext(tx,null,"Who is assigned to the interstellar customs project?"));
  const insufficient=await respondToQuestion(missing,async()=>({result:{status:"insufficient_context",answer:null,references:[]}}));
  assert.match(insufficient.body,/couldn’t find enough/i);
  assert.deepEqual(insufficient.references,[]);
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
