"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { DateTime } from "luxon";
import { CalendarClock, CalendarDays, Check, Clock3, Plus, Sparkles, X } from "lucide-react";
import { Badge, Button, Empty, Field, Modal, PageHead, Panel } from "./ui.js";
import { api, toInputTime, toIsoTime, useWorkspace } from "./client.js";
import { clockLabel, dateLabel, durationLabel } from "@/lib/domain";
import { HistoryList } from "./tasks.js";

const CalendarWidget = dynamic(() => import("./calendar-widget"),{ssr:false,loading:()=> <div className="skeleton calendar-placeholder"/>});
const kinds={personal:"Commitment",work:"Task block",focus:"Focus",break:"Break",buffer:"Buffer"};
const tones={personal:"teal",work:"blue",focus:"violet",break:"amber",buffer:"neutral"};

export function Planner() {
  const {data,act,nav}=useWorkspace();
  const [day,setDay]=useState(data.day);
  const [plan,setPlan]=useState(data.plan);
  const [busy,setBusy]=useState("");
  const [checks,setChecks]=useState(()=>data.plan?.proposal.items.map((_,index)=>index)||[]);
  const [loaded,setLoaded]=useState(data.day);
  const update=value=>{setPlan(value);setChecks(value?.proposal.items.map((_,index)=>index)||[]);};
  useEffect(()=>{
    if(day===data.day){update(data.plan);setLoaded(day);return;}
    let live=true;
    api("plan?day="+day).then(value=>{if(live){update(value);setLoaded(day);}}).catch(()=>{if(live){update(null);setLoaded(day);}});
    return ()=>{live=false;};
  },[day,data.day,data.plan]);
  async function generate(ai) {
    setBusy(ai?"ai":"generate");
    try{update(await act("plan",{day,ai},{refresh:false,success:"Draft plan generated"}));setLoaded(day);}catch{}finally{setBusy("");}
  }
  async function approve() {
    setBusy("approve");
    try{update(await act("approve-plan",{day,indices:checks},{success:"Schedule blocks saved"}));}catch{}finally{setBusy("");}
  }
  const start=DateTime.fromISO(day,{zone:data.settings.timezone});
  const existing=data.events.filter(event=>Date.parse(event.start_at)<start.plus({days:1}).toMillis()&&Date.parse(event.end_at)>start.toMillis());
  const current=loaded===day?plan:null;
  const items=current?.proposal.items||[];
  return <>
    <PageHead title="Daily Planner" description="Review time blocks around your commitments, capacity and priorities.">
      <Button onClick={()=>generate(false)} busy={busy==="generate"} disabled={Boolean(busy&&busy!=="generate")}><CalendarClock size={16}/> Generate plan</Button>
      <Button variant="primary" onClick={()=>generate(true)} busy={busy==="ai"} disabled={Boolean(busy&&busy!=="ai")}><Sparkles size={16}/> Plan with AI</Button>
    </PageHead>
    <div className="toolbar panel"><Field label="Planning date"><input type="date" required value={day} onChange={event=>{if(event.target.value)setDay(event.target.value);}}/></Field>
      <div className="chips"><Badge tone="blue">{data.settings.work_start}–{data.settings.work_end}</Badge><Badge tone="teal">{durationLabel(data.settings.capacity)} work capacity</Badge>
      {current&&<Badge tone={current.state==="approved"?"teal":"violet"}>{current.state==="pending"?"Draft":current.state}</Badge>}</div>
    </div>
    {current?.proposal.insight&&<div className="notice"><Sparkles size={18}/><p>{current.proposal.insight}</p></div>}
    {current?.state==="pending"&&current.proposal.warnings.map(warning=><div key={warning} className="notice notice-warning">{warning}</div>)}
    <div className="dashboard-grid">
      <Panel title="Proposed schedule" icon={CalendarClock}>
        {items.length ? <div className="dashboard-list">{items.map((item,index)=><div className="planner-row" key={item.start_at+item.title}>
          {current.state==="pending"&&<input type="checkbox" aria-label={"Include "+item.title} checked={checks.includes(index)} onChange={event=>setChecks(event.target.checked?[...checks,index]:checks.filter(i=>i!==index))}/>}
          <time>{clockLabel(item.start_at,data.settings)}–{clockLabel(item.end_at,data.settings)}</time><div className="row-main">
          {item.task_id?<a {...nav("tasks",{id:item.task_id})}><strong>{item.title}</strong></a>:<strong>{item.title}</strong>}</div><Badge tone={tones[item.kind]}>{kinds[item.kind]}</Badge>
        </div>)}</div> : <Empty title={current?"No proposed blocks":"No plan for this date"} icon={CalendarClock}>Generate a plan to find available time for your tasks.</Empty>}
        {current?.state==="pending"&&<footer className="panel-footer">
          <Button size="sm" onClick={async()=>{try{update(await act("dismiss-plan",{day},{success:"Draft dismissed"}));}catch{}}}>Dismiss</Button>
          <Button size="sm" variant="primary" onClick={approve} disabled={!checks.length} busy={busy==="approve"}><Check size={16}/> Approve selected</Button>
        </footer>}
      </Panel>
      <Panel title="Existing commitments" icon={CalendarDays} action={<a className="plain-link" {...nav("calendar")}>Open calendar</a>}>
        {existing.length?<div className="dashboard-list">{existing.map(event=><a className="dashboard-note" key={event.id} {...nav("calendar",{id:event.id})}><span className="row-main"><strong>{event.title}</strong><span>{clockLabel(event.start_at,data.settings)}–{clockLabel(event.end_at,data.settings)}</span></span><Badge tone={tones[event.kind]}>{kinds[event.kind]}</Badge></a>)}</div>
          :<Empty title="No calendar commitments" icon={CalendarDays}/>}
      </Panel>
      <Panel title="Unscheduled tasks" icon={Clock3}>
        {current?.proposal.unscheduled.length?<div className="dashboard-list">{current.proposal.unscheduled.map(item=><a className="dashboard-note" key={item.id} {...nav("tasks",{id:item.id})}><span className="row-main"><strong>{data.tasks.find(task=>task.id===item.id)?.title||"Task unavailable"}</strong><span>{item.reason}</span></span></a>)}</div>:
          <Empty title="No unscheduled tasks" icon={Clock3}/>}
      </Panel>
    </div>
  </>;
}

export function CalendarPage() {
  const { data, act, route, createTask, navigate } = useWorkspace();
  const [draft,setDraft]=useState(null);
  const event=data.events.find(item=>item.id===route.id);
  const open=event||draft;
  const close=()=>{setDraft(null);if(route.id)navigate("calendar");};
  const blank=(start,end)=>({title:"",start_at:start,end_at:end,kind:"personal",task_id:null});
  const initial=()=>{const start=DateTime.fromISO(data.day+"T"+data.settings.work_start,{zone:data.settings.timezone});return blank(start.toISO(),start.plus({hours:1}).toISO());};
  async function move(info) {
    if(info.event.allDay || !info.event.end){info.revert();return;}
    const value=info.event.extendedProps.record;
    try{await act("event",{id:value.id,data:{title:value.title,kind:value.kind,task_id:value.task_id,
      start_at:info.event.start.toISOString(),end_at:info.event.end.toISOString()}},{success:"Calendar block moved"});}
    catch{info.revert();}
  }
  return <>
    <PageHead title="Calendar" description="See deadlines, task blocks and personal commitments together."><Button variant="primary" onClick={()=>setDraft(initial())}><Plus size={17}/> New event</Button></PageHead>
    <div className="toolbar panel"><div className="chips"><Badge tone="rose">Deadline</Badge>{Object.entries(kinds).filter(([key])=>key!=="buffer").map(([key,label])=><Badge tone={tones[key]} key={key}>{label}</Badge>)}</div></div>
    <div className="panel calendar-panel"><CalendarWidget day={event?DateTime.fromISO(event.start_at,{zone:data.settings.timezone}).toISODate():data.day}
      zone={data.settings.timezone} locale={data.settings.locale} tasks={data.tasks} events={data.events} focus={data.focus}
      onTask={task=>createTask(task)} onEvent={item=>navigate("calendar",{id:item.id})} onMove={move}
      onSelect={info=>{
        const start=info.allDay?DateTime.fromISO(info.startStr+"T"+data.settings.work_start,{zone:data.settings.timezone}):DateTime.fromJSDate(info.start,{zone:data.settings.timezone});
        const end=info.allDay?start.plus({hours:1}):DateTime.fromJSDate(info.end,{zone:data.settings.timezone});
        setDraft(blank(start.toISO(),end.toISO()));
      }}/></div>
    {open&&<EventDialog key={open.id||open.start_at} event={open} close={close}/>}
  </>;
}

function EventDialog({ event, close }) {
  const {data,act}=useWorkspace();
  const zone=data.settings.timezone;
  const [form,setForm]=useState({title:event.title,kind:event.kind,task_id:event.task_id,
    start_at:toInputTime(event.start_at,zone),end_at:toInputTime(event.end_at,zone)});
  const [busy,setBusy]=useState(false);
  const set=(key,value)=>setForm({...form,[key]:value});
  return <Modal open onClose={close} title={event.id?"Calendar event":"New event"} description={zone}>
    <form className="form-stack" onSubmit={async input=>{input.preventDefault();setBusy(true);try{
      await act("event",{id:event.id,data:{...form,start_at:toIsoTime(form.start_at,zone),end_at:toIsoTime(form.end_at,zone)}},{success:"Calendar event saved"});close();
    }catch{}finally{setBusy(false);}}}>
      <div className="form-grid">
        <Field label="Event title" wide><input required maxLength={180} value={form.title} onChange={e=>set("title",e.target.value)}/></Field>
        <Field label="Start"><input type="datetime-local" required value={form.start_at} onChange={e=>set("start_at",e.target.value)}/></Field>
        <Field label="End"><input type="datetime-local" required value={form.end_at} onChange={e=>set("end_at",e.target.value)}/></Field>
        <Field label="Event type"><select value={form.kind} onChange={e=>set("kind",e.target.value)}>{Object.entries(kinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field>
        <Field label="Associated task"><select value={form.task_id||""} onChange={e=>set("task_id",e.target.value||null)}><option value="">No task</option>{data.tasks.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></Field>
      </div>
      {event.id&&<details className="details"><summary>Activity history</summary><div className="details-body"><HistoryList table="calendar_events" id={event.id}/></div></details>}
      <div className="form-actions">{event.id&&<Button variant="danger" onClick={()=>{if(window.confirm("Delete this calendar event?"))act("delete",{table:"calendar_events",id:event.id,confirmed:true},{success:"Event deleted"}).then(close).catch(()=>{});}}>Delete</Button>}
        <Button onClick={close}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Save event</Button></div>
    </form>
  </Modal>;
}
