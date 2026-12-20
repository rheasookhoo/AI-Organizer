"use client";

import { useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, Bell, Check, Clock3, Copy, Download, Pause, Play, RotateCcw, Sparkles, Square, Timer } from "lucide-react";
import { Badge, Button, Empty, Field, PageHead, Panel } from "./ui.js";
import { csvText, download, useWorkspace } from "./client.js";
import { buildMetrics, dateLabel, durationLabel, isActive, periodBounds } from "@/lib/domain";

const timerKey="organiser-timer";
const timerLabels={pomodoro:"Pomodoro",custom:"Custom",stopwatch:"Stopwatch",break:"Break"};
const blankTimer={id:null,mode:"pomodoro",task:null,minutes:null,elapsed:0,resumed:null,started:null};
const elapsedAt=(timer,now)=>timer.elapsed+(timer.resumed?Math.max(0,now-timer.resumed):0);
const timerText=seconds=>String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0");

export function Focus() {
  const {data,act,nav,notify}=useWorkspace();
  const [timer,setTimer]=useState(blankTimer);
  const [ready,setReady]=useState(false);
  const [now,setNow]=useState(0);
  const [busy,setBusy]=useState(false);
  const saving=useRef(false);
  const suppressed=useRef(false);
  useEffect(()=>{
    try {
      const value=JSON.parse(localStorage.getItem(timerKey)||"null");
      if(value&&Object.hasOwn(timerLabels,value.mode)&&typeof value.elapsed==="number")setTimer({...blankTimer,...value});
    } catch { /* A corrupt browser entry can be replaced with a fresh timer. */ }
    setNow(Date.now());setReady(true);
    const interval=window.setInterval(()=>setNow(Date.now()),300);
    return ()=>window.clearInterval(interval);
  },[]);
  useEffect(()=>{if(ready)localStorage.setItem(timerKey,JSON.stringify(timer));},[timer,ready]);
  const duration=timer.minutes||(timer.mode==="break"?data.settings.break_minutes:data.settings.focus_minutes);
  const elapsed=Math.min(86400,Math.floor(elapsedAt(timer,now)/1000));
  const countdown=timer.mode!=="stopwatch";
  const remaining=countdown?Math.max(0,duration*60-elapsed):elapsed;
  const progress=countdown?Math.min(100,100*elapsed/(duration*60)):elapsed?100:0;
  useEffect(()=>{
    if(ready&&timer.resumed&&((countdown&&remaining===0)||elapsed>=86400)&&!suppressed.current)finish(true);
  },[ready,remaining,elapsed,countdown,timer.resumed]);
  const set=(key,value)=>setTimer(previous=>({...previous,[key]:value}));
  function start() {
    const at=Date.now();suppressed.current=false;
    setNow(at);
    setTimer(previous=>({...previous,id:previous.id||crypto.randomUUID(),started:previous.started||at,resumed:at}));
  }
  function pause() {
    const at=Date.now();setNow(at);
    setTimer(previous=>({...previous,elapsed:elapsedAt(previous,at),resumed:null}));
  }
  async function finish(automatic=false) {
    if(saving.current||!timer.started)return;
    const ended=Date.now();
    const seconds=Math.min(86400,Math.floor(elapsedAt(timer,ended)/1000),countdown?duration*60:86400);
    if(seconds<1){notify("Run the timer for at least one second before saving.");return;}
    saving.current=true;setBusy(true);
    try{
      await act("focus",{id:timer.id,task_id:timer.mode==="break"?null:timer.task,started_at:new Date(timer.started).toISOString(),
        ended_at:new Date(automatic&&timer.resumed?Math.min(ended,timer.resumed+seconds*1000-timer.elapsed):ended).toISOString(),
        seconds,mode:timer.mode},{success:timer.mode==="break"?"Break recorded":"Focus session recorded"});
      setTimer({...blankTimer,mode:timer.mode,task:timer.task,minutes:timer.minutes});
    }catch{
      suppressed.current=true;
      setTimer(previous=>({...previous,resumed:null,elapsed:seconds*1000}));
    }finally{saving.current=false;setBusy(false);}
  }
  const todaysFocus=buildMetrics(data,data.day,"daily",data.settings).focus;
  return <>
    <PageHead title="Focus Centre" description="Make room for focused work and track the time you spend."/>
    <div className="dashboard-grid">
      <Panel title="Focus timer" icon={Timer} className="focus-panel">
        <div className="focus-controls">
          <div className="segmented wrap">{Object.entries(timerLabels).map(([key,label])=><button key={key} disabled={Boolean(timer.started)} aria-pressed={timer.mode===key}
            onClick={()=>setTimer({...blankTimer,mode:key,task:timer.task})}>{label}</button>)}</div>
          <div className="timer-ring" style={{"--timer-progress":progress+"%"}}><div><strong>{timerText(remaining)}</strong><span>{timer.resumed?"Running":timer.started?"Paused":timerLabels[timer.mode]}</span></div></div>
          <div className="form-grid timer-options">
            {["custom","pomodoro","break"].includes(timer.mode)&&<Field label="Minutes"><input type="number" min={1} max={1440} disabled={Boolean(timer.started)} value={duration} onChange={event=>set("minutes",Math.max(1,Math.min(1440,Number(event.target.value))))}/></Field>}
            {timer.mode!=="break"&&<Field label="Associated task"><select value={timer.task||""} disabled={Boolean(timer.started)} onChange={event=>set("task",event.target.value||null)}><option value="">No task</option>{data.tasks.filter(isActive).map(task=><option key={task.id} value={task.id}>{task.title}</option>)}</select></Field>}
          </div>
          <div className="inline-fields">
            <Button variant="primary" onClick={timer.resumed?pause:start} disabled={!ready||busy}>{timer.resumed?<Pause size={17}/>:<Play size={17}/>} {timer.resumed?"Pause":timer.started?"Resume":"Start"}</Button>
            <Button onClick={()=>finish()} busy={busy} disabled={!timer.started}><Square size={15}/> Finish & save</Button>
            <Button variant="ghost" size="icon" aria-label="Reset timer" disabled={!timer.started||busy} onClick={()=>{if(window.confirm("Reset this timer and discard the unsaved session?"))setTimer({...blankTimer,mode:timer.mode,task:timer.task,minutes:timer.minutes});}}><RotateCcw size={17}/></Button>
          </div>
        </div>
      </Panel>
      <Panel title="Session history" icon={Clock3} action={<Badge tone="violet">{durationLabel(todaysFocus)} today</Badge>}>
        {data.focus.length ? <div className="dashboard-list">{data.focus.slice(0,20).map(item=>{
          const task=data.tasks.find(task=>task.id===item.task_id);
          return <div key={item.id} className="dashboard-note"><div className="row-main">{task?<a {...nav("tasks",{id:task.id})}><strong>{task.title}</strong></a>:<strong>{timerLabels[item.mode]}</strong>}
            <span>{dateLabel(item.started_at,data.settings)}{task?" · "+durationLabel(task.estimate)+" estimated / "+durationLabel(task.actual)+" actual":""}</span></div>
            <Badge tone={item.mode==="break"?"amber":"teal"}>{item.seconds<60?item.seconds+"s":durationLabel(Math.round(item.seconds/60))}</Badge></div>;
        })}</div> : <Empty title="No sessions recorded" icon={Timer}/>}
      </Panel>
    </div>
  </>;
}

export function Reports() {
  const {data,act,nav}=useWorkspace();
  const [period,setPeriod]=useState("weekly");
  const [day,setDay]=useState(data.day);
  const [busy,setBusy]=useState("");
  const periodStart=periodBounds(day,period,data.settings.timezone).start.toISODate();
  const stored=data.reports.find(item=>item.period===period&&item.period_start===periodStart);
  const metrics=stored?.metrics||buildMetrics(data,day,period,data.settings);
  const numbers=[["Tasks created",metrics.created],["Completed",metrics.completed],["Outstanding",metrics.active],["Overdue",metrics.overdue],
    ["Completion rate",metrics.rate+"%"],["Focus time",durationLabel(metrics.focus)],["Estimated",durationLabel(metrics.estimated)],
    ["Actual",durationLabel(metrics.actual)],["Blocked",metrics.blocked],["Due this week",metrics.upcoming]];
  async function generate(ai) {
    setBusy(ai?"ai":"report");
    try{await act("report",{day,period,ai},{success:"Report updated"});}catch{}finally{setBusy("");}
  }
  return <>
    <PageHead title="Reports" description="Measure work completed, focus time and project workload.">
      <Button onClick={()=>download("organiser-"+period+"-"+periodStart+".csv",csvText([["Metric","Value"],...numbers,["AI observation",stored?.observation],["Project","Outstanding minutes","Completed","Total"],...metrics.workload.map(p=>[p.name,p.minutes,p.done,p.total])]),"text/csv")}><Download size={16}/> Export CSV</Button>
      <Button variant="primary" busy={busy==="ai"} onClick={()=>generate(true)}><Sparkles size={16}/> AI observations</Button>
    </PageHead>
    <div className="toolbar panel"><div className="segmented">{["daily","weekly"].map(key=><button key={key} aria-pressed={period===key} onClick={()=>setPeriod(key)}>{key==="daily"?"Daily":"Weekly"}</button>)}</div>
      <Field label="Reporting date"><input aria-label="Reporting date" type="date" value={day} onChange={event=>{if(event.target.value)setDay(event.target.value);}}/></Field>
      <Button busy={busy==="report"} onClick={()=>generate(false)}>Generate report</Button>
    </div>
    <div className="report-grid">{numbers.map(([label,value])=><div className="panel report-metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    <div className="dashboard-grid">
      <Panel title="Task activity" icon={BarChart3} subtitle={dateLabel(periodStart,data.settings)}>
        <div className="chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={metrics.activity} margin={{left:-18,right:12,top:8,bottom:0}}>
          <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 3"/><XAxis dataKey="day" tick={{fill:"var(--muted)"}} axisLine={false} tickLine={false}/>
          <YAxis allowDecimals={false} tick={{fill:"var(--muted)"}} axisLine={false} tickLine={false}/><Tooltip contentStyle={{background:"var(--panel)",border:"1px solid var(--line)"}} cursor={{fill:"var(--soft)"}}/>
          <Legend/><Bar dataKey="created" name="Created" fill="var(--chart-created)" radius={[4,4,0,0]}/><Bar dataKey="completed" name="Completed" fill="var(--chart-completed)" radius={[4,4,0,0]}/>
        </BarChart></ResponsiveContainer></div>
      </Panel>
      <Panel title="Workload by project" icon={BarChart3}>
        {metrics.workload.length?<div className="project-preview">{metrics.workload.map((item,index)=><div className="project-progress-row" key={item.name}>
          <div><strong>{item.name}</strong><span>{durationLabel(item.minutes)} remaining</span></div>
          <div><progress value={item.percent} max="100" aria-label={item.name+" progress"}/><strong>{item.done}/{item.total}</strong></div></div>)}</div>:<Empty title="No project data"/>}
        <footer className="panel-footer"><a className="plain-link" {...nav("tasks",{filter:"blocked"})}>Review blockers</a><a className="plain-link" {...nav("tasks",{filter:"upcoming"})}>Upcoming deadlines</a></footer>
      </Panel>
      <Panel title="AI observations" icon={Sparkles}>{stored?.observation?<div className="record-body pre-line">{stored.observation}</div>:<Empty title="No observations for this period" icon={Sparkles}>Generate insights from this report’s recorded statistics.</Empty>}</Panel>
      <Panel title="Saved reports" icon={Clock3}><div className="dashboard-list">{data.reports.slice(0,12).map(report=><button className="dashboard-note button-row" key={report.id}
        onClick={()=>{setDay(report.period_start);setPeriod(report.period);}}><div className="row-main"><strong>{report.period==="weekly"?"Weekly":"Daily"} report</strong><span>{dateLabel(report.period_start,data.settings)}</span></div><Badge tone="blue">{report.metrics.completed} completed</Badge></button>)}</div></Panel>
    </div>
  </>;
}

export function Notifications() {
  const {data,act,nav,route,notify}=useWorkspace();
  const [unread,setUnread]=useState(false);
  const [draft,setDraft]=useState(null);
  const [busy,setBusy]=useState("");
  const shown=data.notifications.filter(item=>!unread||!item.read_at);
  const waiting=data.tasks.filter(task=>task.status==="waiting");
  const mark=ids=>act("notifications",{ids},{success:"Notifications updated"}).catch(()=>{});
  const focused=waiting.find(task=>task.id===route.task);
  const ordered=focused?[focused,...waiting.filter(task=>task.id!==focused.id)]:waiting;
  return <>
    <PageHead title="Notifications" description="Review deadlines, blockers and work that needs a follow-up.">
      <Button disabled={!data.notifications.some(item=>!item.read_at)} onClick={()=>mark(data.notifications.filter(item=>!item.read_at).map(item=>item.id))}><Check size={17}/> Mark all read</Button></PageHead>
    <div className="dashboard-grid">
      <Panel title="In-app notifications" icon={Bell} action={<label className="check-label"><input type="checkbox" checked={unread} onChange={event=>setUnread(event.target.checked)}/> Unread only</label>}>
        {shown.length?<div className="dashboard-list">{shown.map(item=>{
          const target=new URL(item.destination,window.location.origin).searchParams;
          return <div className="dashboard-note" key={item.id}><span className={"notification-dot "+(!item.read_at?"unread":"")}/>
            <a className="row-main" {...nav(target.get("view"),{id:target.get("id")})}><strong>{item.title}</strong><span>{item.body}</span></a>
            {!item.read_at&&<Button size="icon" variant="ghost" aria-label={"Mark "+item.title+" read"} onClick={()=>mark([item.id])}><Check size={17}/></Button>}</div>;
        })}</div>:<Empty icon={Bell} title="No notifications"/>}
      </Panel>
      <Panel title="Follow-ups" icon={Sparkles}>
        {ordered.length ? <div className="dashboard-list">{ordered.map(task=><div className="followup-row" key={task.id}><div className="simple-row"><a className="row-main" {...nav("tasks",{id:task.id})}><strong>{task.title}</strong><span>{task.owner||"Owner unconfirmed"}</span></a>
          <Button size="sm" variant="soft" busy={busy===task.id} onClick={async()=>{setBusy(task.id);try{const result=await act("followup",{id:task.id},{refresh:false});setDraft({id:task.id,text:result.text});}catch{}finally{setBusy("");}}}><Sparkles size={15}/> Draft</Button></div>
          {draft?.id===task.id&&<><textarea rows={5} aria-label="Follow-up draft" value={draft.text} onChange={event=>setDraft({...draft,text:event.target.value})}/>
          <Button size="sm" onClick={()=>navigator.clipboard.writeText(draft.text).then(()=>notify("Draft copied")).catch(()=>notify("Clipboard is unavailable.","error"))}><Copy size={15}/> Copy draft</Button></>}
        </div>)}</div>:<Empty title="No tasks awaiting a response" icon={Bell}/>}
      </Panel>
    </div>
  </>;
}
