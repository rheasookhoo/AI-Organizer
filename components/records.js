"use client";

import { useState } from "react";
import { BookOpen, CalendarDays, FolderKanban, GitFork, Plus, Search, TriangleAlert, X } from "lucide-react";
import { Badge, Button, Empty, Field, Modal, PageHead, Panel } from "./ui.js";
import { useWorkspace } from "./client.js";
import { blocking, dateLabel, isActive, projectProgress, statuses } from "@/lib/domain";
import { DecisionFields } from "./inbox.js";
import { HistoryList } from "./tasks.js";

const baseProject={name:"",description:"",category:"",colour:"#555555",status:"active",start_date:null,target_date:null};
const projectTone={active:"teal",paused:"amber",completed:"blue",archived:"neutral"};
export function Projects() {
  const {data,route,nav,navigate,createTask,createCapture}=useWorkspace();
  const [editor,setEditor]=useState(undefined);
  const [q,setQ]=useState("");
  const [status,setStatus]=useState("all");
  const current=data.projects.find(item=>item.id===route.id);
  const visible=data.projects.filter(item=>(status==="all"||item.status===status)&&[item.name,item.description,item.category].join(" ").toLowerCase().includes(q.toLowerCase()));
  return <>
    <PageHead title="Projects" description="See related work, source notes and decisions in one place."><Button variant="primary" onClick={()=>setEditor(null)}><Plus size={17}/> New project</Button></PageHead>
    {current&&<section className="panel record-detail">
      <header className="panel-heading"><div><div className="chips"><span className="colour-dot" style={{background:current.colour}}/><Badge tone={projectTone[current.status]}>{current.status}</Badge></div>
        <h2>{current.name}</h2><p>{current.description}</p></div><Button size="icon" variant="ghost" aria-label="Close project" onClick={()=>navigate("projects")}><X size={18}/></Button></header>
      <div className="record-body"><div className="chips"><Badge tone="blue">{projectProgress(current,data.tasks).percent}% complete</Badge>
        {current.target_date&&<Badge tone="amber">Target {dateLabel(current.target_date,data.settings)}</Badge>}
        {current.category&&<Badge>{current.category}</Badge>}</div>
        <div className="page-actions"><Button onClick={()=>setEditor(current)}>Edit project</Button><Button onClick={()=>createTask(null,{initial:{project_id:current.id}})}>Add task</Button><Button onClick={()=>createCapture("note",current.id)}>Capture project note</Button></div>
        <div className="dashboard-grid">
          <Panel title="Tasks" icon={FolderKanban}>
            {data.tasks.filter(task=>task.project_id===current.id).map(task=><a className="dashboard-note" key={task.id} {...nav("tasks",{id:task.id})}><span className="row-main"><strong>{task.title}</strong>
              {blocking(task,data.tasks).length>0&&<span>Waiting for {blocking(task,data.tasks).map(item=>item.title).join(", ")}</span>}</span><Badge tone={task.status==="completed"?"teal":task.status==="blocked"?"rose":"neutral"}>{statuses[task.status]}</Badge></a>)}
            {!data.tasks.some(task=>task.project_id===current.id)&&<Empty title="No linked tasks"/>}
          </Panel>
          <Panel title="Notes and decisions" icon={BookOpen}>
            {data.notes.filter(note=>note.project_id===current.id).map(note=><a className="dashboard-note" key={note.id} {...nav("knowledge",{id:note.id})}><strong>{note.title}</strong><Badge>Note</Badge></a>)}
            {data.decisions.filter(note=>note.project_id===current.id).map(note=><a className="dashboard-note" key={note.id} {...nav("decisions",{id:note.id})}><strong>{note.title}</strong><Badge tone="violet">Decision</Badge></a>)}
            {!data.notes.some(note=>note.project_id===current.id)&&!data.decisions.some(note=>note.project_id===current.id)&&<Empty title="No linked knowledge"/>}
          </Panel>
        </div>
      </div>
    </section>}
    <div className="toolbar panel"><label className="search-input"><Search size={16}/><input aria-label="Search projects" placeholder="Search projects…" value={q} onChange={event=>setQ(event.target.value)}/></label>
      <select aria-label="Project status" value={status} onChange={event=>setStatus(event.target.value)}><option value="all">All statuses</option>{Object.keys(projectTone).map(key=><option key={key}>{key}</option>)}</select></div>
    <div className="tile-grid">{visible.map(item=>{
      const progress=projectProgress(item,data.tasks);
      const blocked=data.tasks.filter(task=>task.project_id===item.id&&isActive(task)&&(task.status==="blocked"||blocking(task,data.tasks).length)).length;
      return <a className="panel note-tile project-tile" key={item.id} {...nav("projects",{id:item.id})}>
        <div className="simple-row"><span className="project-icon" style={{"--project":item.colour}}><FolderKanban size={20}/></span><Badge tone={projectTone[item.status]}>{item.status}</Badge></div>
        <h2>{item.name}</h2><p>{item.description||item.category||"Project"}</p>
        <div className="simple-row"><span>{progress.done} of {progress.total} tasks</span><strong>{progress.percent}%</strong></div>
        <progress max="100" value={progress.percent} style={{"--progress-colour":item.colour}} aria-label={item.name+" progress"}/>
        <div className="tile-footer simple-row"><small>{item.target_date?dateLabel(item.target_date,data.settings):"No target date"}</small>{blocked>0&&<Badge tone="rose"><TriangleAlert size={12}/> {blocked} blocked</Badge>}</div>
      </a>;
    })}</div>
    {!visible.length&&<div className="panel"><Empty title="No projects match" icon={FolderKanban}/></div>}
    {editor!==undefined&&<ProjectDialog project={editor} close={()=>setEditor(undefined)}/>}
  </>;
}

function ProjectDialog({project,close}) {
  const {act,navigate}=useWorkspace();
  const [form,setForm]=useState(()=>Object.fromEntries(Object.keys(baseProject).map(key=>[key,project?.[key]??baseProject[key]])));
  const [busy,setBusy]=useState(false);
  const set=(key,value)=>setForm({...form,[key]:value});
  return <Modal open onClose={close} title={project?"Edit project":"New project"}>
    <form className="form-stack" onSubmit={async event=>{event.preventDefault();setBusy(true);try{
      const saved=await act("project",{id:project?.id,data:form},{success:"Project saved"});close();navigate("projects",{id:saved.id});
    }catch{}finally{setBusy(false);}}}>
      <div className="form-grid">
        <Field label="Name" wide><input required maxLength={180} value={form.name} onChange={event=>set("name",event.target.value)}/></Field>
        <Field label="Description" wide><textarea rows={4} value={form.description} onChange={event=>set("description",event.target.value)}/></Field>
        <Field label="Category"><input value={form.category} onChange={event=>set("category",event.target.value)}/></Field>
        <Field label="Colour"><input type="color" value={form.colour} onChange={event=>set("colour",event.target.value)}/></Field>
        <Field label="Start date"><input type="date" value={form.start_date||""} onChange={event=>set("start_date",event.target.value||null)}/></Field>
        <Field label="Target date"><input type="date" value={form.target_date||""} onChange={event=>set("target_date",event.target.value||null)}/></Field>
        <Field label="Status"><select value={form.status} onChange={event=>set("status",event.target.value)}>{Object.keys(projectTone).map(key=><option key={key}>{key}</option>)}</select></Field>
      </div>
      <div className="form-actions">{project&&<Button variant="danger" onClick={()=>{if(window.confirm("Delete this project? Its tasks and notes will be unassigned."))act("delete",{table:"projects",id:project.id,confirmed:true},{success:"Project deleted"}).then(()=>{close();navigate("projects");}).catch(()=>{});}}>Delete</Button>}
        <Button onClick={close}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Save project</Button></div>
    </form>
  </Modal>;
}

const baseDecision={title:"",description:"",decision_on:null,project_id:null,people:[],note_id:null,task_id:null,status:"confirmed"};
export function Decisions() {
  const {data,route,nav,navigate}=useWorkspace();
  const [q,setQ]=useState("");
  const [editor,setEditor]=useState(undefined);
  const [filter,setFilter]=useState("all");
  const decision=data.decisions.find(item=>item.id===route.id);
  const visible=data.decisions.filter(item=>(filter==="all"||item.status===filter)&&[item.title,item.description,...item.people].join(" ").toLowerCase().includes(q.toLowerCase()));
  return <>
    <PageHead title="Decision Tracker" description="Trace decisions to their source and review revisions over time."><Button variant="primary" onClick={()=>setEditor(null)}><Plus size={17}/> New decision</Button></PageHead>
    {decision&&<Panel title={decision.title} icon={GitFork} className="record-detail" action={<Button size="icon" variant="ghost" aria-label="Close decision" onClick={()=>navigate("decisions")}><X size={18}/></Button>}>
      <div className="record-body"><div className="chips"><Badge tone="violet">{decision.status}</Badge><Badge>{decision.decision_on?dateLabel(decision.decision_on,data.settings):"No confirmed date"}</Badge>
        {decision.people.map(name=><Badge key={name}>{name}</Badge>)}</div>
        <p>{decision.description}</p>{decision.excerpt&&<blockquote>{decision.excerpt}</blockquote>}
        <div className="chips">
          {decision.note_id&&<a className="plain-link" {...nav("knowledge",{id:decision.note_id})}>View original note</a>}
          {decision.task_id&&<a className="plain-link" {...nav("tasks",{id:decision.task_id})}>View related task</a>}
          {decision.project_id&&<a className="plain-link" {...nav("projects",{id:decision.project_id})}>View project</a>}
          {decision.supersedes_id&&<a className="plain-link" {...nav("decisions",{id:decision.supersedes_id})}>Previous decision</a>}
          {data.decisions.filter(item=>item.supersedes_id===decision.id).map(item=><a className="plain-link" key={item.id} {...nav("decisions",{id:item.id})}>Revision · {item.title}</a>)}
        </div>
        <details className="details"><summary>Revision history</summary><div className="details-body"><HistoryList table="decisions" id={decision.id}/></div></details>
        <Button onClick={()=>setEditor(decision)}>Edit decision</Button>
      </div>
    </Panel>}
    <div className="toolbar panel"><label className="search-input"><Search size={16}/><input aria-label="Search decisions" placeholder="Search decisions…" value={q} onChange={event=>setQ(event.target.value)}/></label>
      <select aria-label="Decision status" value={filter} onChange={event=>setFilter(event.target.value)}><option value="all">All decisions</option>{["confirmed","proposed","superseded","rejected"].map(key=><option key={key}>{key}</option>)}</select></div>
    <div className="tile-grid">{visible.map(item=><a className="panel note-tile" key={item.id} {...nav("decisions",{id:item.id})}>
      <div className="simple-row"><span className="note-icon"><GitFork size={17}/></span><Badge tone={item.status==="confirmed"?"teal":"neutral"}>{item.status}</Badge></div>
      <h2>{item.title}</h2><p>{item.description||"No additional details"}</p>
      <div className="tile-footer"><CalendarDays size={14}/> {item.decision_on?dateLabel(item.decision_on,data.settings):"Undated"}</div>
    </a>)}</div>
    {!visible.length&&<div className="panel"><Empty title="No decisions match" icon={GitFork}/></div>}
    {editor!==undefined&&<DecisionEditor decision={editor} close={()=>setEditor(undefined)}/>}
  </>;
}

function DecisionEditor({decision,close}) {
  const {data,act,navigate}=useWorkspace();
  const [form,setForm]=useState(()=>Object.fromEntries(Object.keys(baseDecision).map(key=>[key,decision?.[key]??baseDecision[key]])));
  const [busy,setBusy]=useState(false);
  return <Modal open onClose={close} title={decision?"Edit decision":"New decision"}>
    <form className="form-stack" onSubmit={async event=>{event.preventDefault();setBusy(true);try {
      const saved=await act("decision",{id:decision?.id,data:form},{success:"Decision saved"});close();navigate("decisions",{id:saved.id});
    }catch{}finally{setBusy(false);}}}>
      <DecisionFields value={form} change={setForm} projects={data.projects} tasks={data.tasks}/>
      <Field label="Source note"><select value={form.note_id||""} onChange={event=>setForm({...form,note_id:event.target.value||null})}>
        <option value="">No source note</option>{data.notes.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></Field>
      <div className="form-actions">{decision&&<Button variant="danger" onClick={()=>{if(window.confirm("Delete this decision?"))act("delete",{table:"decisions",id:decision.id,confirmed:true},{success:"Decision deleted"}).then(()=>{close();navigate("decisions");}).catch(()=>{});}}>Delete</Button>}
        <Button onClick={close}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Save decision</Button></div>
    </form>
  </Modal>;
}
