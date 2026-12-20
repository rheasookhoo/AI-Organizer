"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { CalendarDays, Check, ChevronDown, CircleHelp, ClipboardList, Clock3, Copy, GitFork, History, Kanban, List, Plus, Search, Trash2 } from "lucide-react";
import { Badge, Button, Empty, Field, Modal, PageHead } from "./ui.js";
import { api, csvText, download, listString, splitList, useWorkspace } from "./client.js";
import { blocking, dateLabel, durationLabel, matchesFilter, priorities, priorityFor, statuses, weekdays } from "@/lib/domain";
import { taskTone } from "./dashboard.js";

const CalendarWidget = dynamic(() => import("./calendar-widget"), { ssr:false, loading:() => <div className="skeleton calendar-placeholder"/> });
const statusTone = { todo:"neutral", in_progress:"blue", waiting:"amber", blocked:"rose", completed:"teal", archived:"neutral" };
const filterOptions = { active:"Active", all:"All tasks", today:"Due today", overdue:"Overdue", upcoming:"Upcoming", blocked:"Blocked",
  waiting:"Waiting", unowned:"No confirmed owner", completed:"Completed", archived:"Archived" };
const defaultTask = { title:"", description:"", project_id:null, category:"", owner:"", priority:null, impact:50, urgency:0, status:"todo",
  due_date:null, estimate:30, actual:0, tags:[], subtasks:[], checklist:[], dependencies:[] };
export const cleanTask = task => Object.fromEntries(Object.keys(defaultTask).map(key => [key, task?.[key] ?? defaultTask[key]]));

export function TaskFields({ value, change, projects, tasks, suggestion = false, taskId, until, children }) {
  const set = (key, next) => change({ ...value, [key]:next });
  return <>
    <div className="form-grid">
      <Field label="Title" wide><input required maxLength={180} value={value.title} onChange={event=>set("title",event.target.value)}/></Field>
      <Field label="Description" wide><textarea rows={suggestion ? 2 : 3} value={value.description} onChange={event=>set("description",event.target.value)}/></Field>
      <Field label="Owner"><input placeholder="Unassigned" value={value.owner} onChange={event=>set("owner",event.target.value)}/></Field>
      <Field label="Due date"><input type="date" value={value.due_date || ""} onChange={event=>set("due_date",event.target.value || null)}/></Field>
      <Field label="Project"><select value={value.project_id || ""} onChange={event=>set("project_id",event.target.value || null)}>
        <option value="">No project</option>{projects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}
      </select></Field>
      <Field label="Priority"><select value={value.priority || ""} onChange={event=>set("priority",event.target.value || null)}>
        <option value="">Dynamic recommendation</option>{Object.entries(priorities).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></Field>
      <Field label="Estimate (minutes)"><input type="number" min={1} max={1440} required value={value.estimate} onChange={event=>set("estimate",Number(event.target.value))}/></Field>
      <Field label="Status"><select value={value.status} onChange={event=>set("status",event.target.value)}>
        {Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></Field>
    </div>
    <details className="details" open={until || undefined}>
      <summary><GitFork size={16}/> Details & prerequisites <ChevronDown size={16}/></summary>
      <div className="form-grid details-body">
        <Field label="Category"><input value={value.category} onChange={event=>set("category",event.target.value)}/></Field>
        <Field label="Tags" key={"tags-"+taskId}><input placeholder="Separate with commas" defaultValue={listString(value.tags)} onBlur={event=>set("tags",splitList(event.target.value))}/></Field>
        <Field label="Impact (0–100)"><input type="number" min={0} max={100} value={value.impact} onChange={event=>set("impact",Number(event.target.value))}/></Field>
        <Field label="Explicit urgency (0–100)"><input type="number" min={0} max={100} value={value.urgency} onChange={event=>set("urgency",Number(event.target.value))}/></Field>
        <Field label="Actual time (minutes)"><input type="number" min={0} max={1000000} value={value.actual} onChange={event=>set("actual",Number(event.target.value))}/></Field>
        {children}
        <div className="field field-wide">
          <span>Prerequisites</span>
          <div className="check-options">
            {tasks.filter(task=>task.id!==taskId && task.status!=="archived").map(task=><label key={task.id}><input type="checkbox" checked={value.dependencies.includes(task.id)}
              onChange={event=>set("dependencies",event.target.checked ? [...value.dependencies,task.id] : value.dependencies.filter(id=>id!==task.id))}/>{task.title}{task.status==="completed" && <Check size={13}/>}</label>)}
            {!tasks.length && <small>Add another task to select a prerequisite.</small>}
          </div>
        </div>
        {!suggestion && <><Checklist title="Subtasks" values={value.subtasks} onChange={items=>set("subtasks",items)}/>
          <Checklist title="Checklist" values={value.checklist} onChange={items=>set("checklist",items)}/></>}
      </div>
    </details>
  </>;
}

function Checklist({ title, values, onChange }) {
  const [draft,setDraft] = useState("");
  const add = () => {
    if (!draft.trim()) return;
    onChange([...values,{title:draft.trim(),done:false}]); setDraft("");
  };
  return <div className="field field-wide">
    <span>{title}</span>
    {values.map((item,index)=><div className="simple-row" key={index}><label className="check-label"><input type="checkbox" checked={item.done} onChange={event=>onChange(values.map((old,i)=>i===index ? {...old,done:event.target.checked}:old))}/>{item.title}</label>
      <Button size="icon" variant="ghost" aria-label={"Remove "+item.title} onClick={()=>onChange(values.filter((_,i)=>i!==index))}><Trash2 size={15}/></Button></div>)}
    <div className="inline-fields"><input aria-label={"New "+title.toLowerCase()+" item"} value={draft} onChange={event=>setDraft(event.target.value)} maxLength={180}
      onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();add();}}}/><Button onClick={add} disabled={!draft.trim()}><Plus size={16}/> Add</Button></div>
  </div>;
}

export function HistoryList({ table, id }) {
  const [history,setHistory] = useState(null);
  const { act, data, notify } = useWorkspace();
  useEffect(()=>{
    let live = true;
    api("history?table="+table+"&id="+id).then(items=>{if(live)setHistory(items);}).catch(error=>{if(live){notify(error.message,"error");setHistory([]);}});
    return ()=>{live=false;};
  },[table,id,data.activity]);
  if (!history) return <div className="skeleton skeleton-line"/>;
  if (!history.length) return <p className="muted">No activity recorded yet.</p>;
  return <div className="history-list">{history.map(entry=><div className="simple-row" key={entry.id}>
    <div><strong>{entry.action.replaceAll("_"," ")}</strong> <Badge tone={entry.initiator==="ai"?"violet":"neutral"}>{entry.initiator}</Badge>
      <small>{dateLabel(entry.created_at,data.settings,{...{day:"numeric",month:"short",year:"numeric"},hour:"2-digit",minute:"2-digit"})}</small></div>
    {entry.initiator==="ai" && !entry.undone_at && ["tasks","calendar_events","decisions"].includes(entry.record_type) &&
      <Button size="sm" onClick={()=>{if(window.confirm("Undo this change?"))act("undo",{id:entry.id},{success:"Change reversed"}).catch(()=>{});}}>Undo</Button>}
  </div>)}</div>;
}

export function TaskDialog({ task, initial, source, close }) {
  const { data, act, nav, createTask } = useWorkspace();
  const [form,setForm] = useState(()=>cleanTask(task || initial));
  const rule = data.recurrence.find(item=>item.id===task?.recurrence_id);
  const [pattern,setPattern] = useState(rule?.active ? rule.pattern.kind : "");
  const [interval,setIntervalValue] = useState(rule?.pattern.interval || 1);
  const [days,setDays] = useState(rule?.pattern.weekdays || [1,3,5]);
  const [series,setSeries] = useState(false);
  const [override,setOverride] = useState(false);
  const [history,setHistory] = useState(false);
  const [busy,setBusy] = useState(false);
  const blockers = blocking(form,data.tasks);
  const result = priorityFor({ ...task,...form },data.tasks,data.day);

  async function save(event) {
    event.preventDefault(); setBusy(true);
    try {
      await act("task",{id:task?.id, data:form, override, series, source, expected:task?.updated_at,
        repeat:pattern ? {kind:pattern,interval,weekdays:days} : null },{success:task?"Task updated":"Task created"});
      close();
    } catch { /* Stay in the form when saving fails. */ } finally { setBusy(false); }
  }

  async function remove() {
    if (!window.confirm("Permanently delete this task and its links?")) return;
    setBusy(true);
    try { await act("delete",{table:"tasks",id:task.id,confirmed:true},{success:"Task deleted"});close(); }
    catch { /* Keep the task open if removal fails. */ } finally { setBusy(false); }
  }

  return <Modal open onClose={close} title={task?"Task details":"New task"} description={task?.occurrence_on ? "Recurring occurrence · "+dateLabel(task.occurrence_on,data.settings) : undefined} wide>
    <form onSubmit={save} className="form-stack">
      <TaskFields value={form} change={setForm} projects={data.projects} tasks={data.tasks} taskId={task?.id}/>
      {blockers.length>0 && <div className="notice notice-warning"><div><strong>Incomplete prerequisites</strong><div>{blockers.map(item=>item.title).join(", ")}</div>
        {form.status==="in_progress" && task?.status!=="in_progress" && <label className="check-label"><input type="checkbox" checked={override} onChange={event=>setOverride(event.target.checked)}/> Start anyway</label>}</div></div>}
      <details className="details"><summary><Clock3 size={16}/> Recurrence <ChevronDown size={16}/></summary>
        <div className="form-grid details-body">
          {rule && <label className="check-label field-wide"><input type="checkbox" checked={series} onChange={event=>setSeries(event.target.checked)}/> Apply to the series template as well as this occurrence</label>}
          <Field label="Repeat"><select value={pattern} disabled={Boolean(rule&&!series)} onChange={event=>setPattern(event.target.value)}>
            <option value="">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="custom">Custom day interval</option><option value="weekdays">Selected weekdays</option>
          </select></Field>
          {pattern && pattern!=="weekdays" && <Field label="Interval"><input type="number" min={1} max={365} value={interval} disabled={Boolean(rule&&!series)} onChange={event=>setIntervalValue(Number(event.target.value))}/></Field>}
          {pattern==="weekdays" && <div className="chips field-wide">{weekdays.map((name,index)=><label className="check-label" key={name}><input type="checkbox" checked={days.includes(index+1)}
            disabled={Boolean(rule&&!series)} onChange={event=>setDays(event.target.checked?[...days,index+1]:days.filter(day=>day!==index+1))}/>{name}</label>)}</div>}
        </div>
      </details>
      <details className="details"><summary><CircleHelp size={16}/> Priority score <Badge tone={taskTone[result.level]}>{result.score}/100</Badge><ChevronDown size={16}/></summary>
        <div className="details-body"><p>Suggested {priorities[result.recommendation].toLowerCase()} priority{form.priority ? " · manual priority is "+priorities[form.priority].toLowerCase() : ""}.</p>
          {Object.entries(result.factors).map(([label,score])=><div className="simple-row" key={label}><span>{label}</span><b>+{score}</b></div>)}</div>
      </details>
      {task?.sources.length>0 && <div className="source-list"><strong>Source notes</strong>{task.sources.map(item=><div key={item.note_id}>
        <a className="plain-link" {...nav("knowledge",{id:item.note_id})} onClick={event=>{close();nav("knowledge",{id:item.note_id}).onClick(event);}}>{item.title}</a>
        {item.excerpt && <blockquote>{item.excerpt}</blockquote>}</div>)}</div>}
      {task && <Button variant="ghost" onClick={()=>setHistory(!history)}><History size={16}/> {history?"Hide":"Show"} activity history</Button>}
      {history && <HistoryList table="tasks" id={task.id}/>}
      <div className="form-actions">
        {task && <><Button variant="danger" onClick={remove} aria-label="Delete task"><Trash2 size={15}/> Delete</Button>
          <Button onClick={()=>createTask(null,{initial:{...form,title:form.title+" (copy)",status:"todo",actual:0}})}><Copy size={15}/> Duplicate</Button></>}
        <Button onClick={close}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Save task</Button>
      </div>
    </form>
  </Modal>;
}

export function Tasks() {
  const { data, route, navigate, createTask, act, nav } = useWorkspace();
  const [view,setView] = useState("list");
  const [search,setSearch] = useState("");
  const [project,setProject] = useState("");
  const [sort,setSort] = useState("priority");
  const [chosen,setChosen] = useState([]);
  const [bulk,setBulk] = useState("completed");
  const [busy,setBusy] = useState(false);
  const filter = route.filter || "active";
  const filtered = useMemo(()=>{
    const q = search.trim().toLowerCase();
    return data.tasks.filter(task=>matchesFilter(task,filter,data.day,data.tasks) &&
      (!project || task.project_id===project) && (!q || [task.title,task.description,task.owner,...task.tags].join(" ").toLowerCase().includes(q)))
      .sort((a,b)=> sort==="date" ? (a.due_date||"9999").localeCompare(b.due_date||"9999") :
        sort==="title" ? a.title.localeCompare(b.title) : sort==="newest" ? Date.parse(b.created_at)-Date.parse(a.created_at) : priorityFor(b,data.tasks,data.day).score-priorityFor(a,data.tasks,data.day).score);
  },[data.tasks,data.day,filter,search,project,sort]);
  const chosenVisible = chosen.filter(id=>filtered.some(task=>task.id===id));
  const choose = (id, checked) => setChosen(checked?[...chosen,id]:chosen.filter(item=>item!==id));
  const statusUpdate = (task,status) => {
    if (status===task.status) return;
    const waiting = status==="in_progress" ? blocking(task,data.tasks) : [];
    if (waiting.length && !window.confirm("Start anyway? Waiting for "+waiting.map(item=>item.title).join(", "))) return;
    act("task",{ id:task.id,data:{...cleanTask(task),status},expected:task.updated_at,override:Boolean(waiting.length) },{success:"Task status updated"}).catch(()=>{});
  };
  const open = task => createTask(task);
  const exportTasks = () => download("organiser-tasks.csv",csvText([
    ["Title","Description","Owner","Status","Priority","Due date","Estimated minutes","Actual minutes","Project","Tags"],
    ...filtered.map(item=>[item.title,item.description,item.owner,statuses[item.status],priorityFor(item,data.tasks,data.day).level,item.due_date,item.estimate,item.actual,data.projects.find(project=>project.id===item.project_id)?.name,listString(item.tags)]),
  ]),"text/csv");

  return <>
    <PageHead title="My Tasks" description="Organise, prioritise and move work forward."><Button onClick={exportTasks}>Export CSV</Button><Button variant="primary" onClick={()=>createTask()}><Plus size={17}/> New task</Button></PageHead>
    <div className="toolbar panel">
      <div className="segmented" aria-label="Task view">{[["list","List",List],["board","Board",Kanban],["calendar","Calendar",CalendarDays]].map(([key,label,Icon])=><button key={key} aria-pressed={view===key} onClick={()=>setView(key)}><Icon size={16}/><span>{label}</span></button>)}</div>
      <div className="toolbar-filters"><label className="search-input"><Search size={16}/><input aria-label="Search tasks" placeholder="Search tasks…" value={search} onChange={event=>setSearch(event.target.value)}/></label>
      <select aria-label="Filter tasks" value={filter} onChange={event=>navigate("tasks",{filter:event.target.value})}>{Object.entries(filterOptions).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
      <select aria-label="Filter by project" value={project} onChange={event=>setProject(event.target.value)}><option value="">All projects</option>{data.projects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select>
      <select aria-label="Sort tasks" value={sort} onChange={event=>setSort(event.target.value)}><option value="priority">Priority</option><option value="date">Due date</option><option value="title">Title</option><option value="newest">Newest</option></select></div>
    </div>
    {chosenVisible.length>0 && <div className="notice bulk-bar"><strong>{chosenVisible.length} selected</strong><select aria-label="Bulk status" value={bulk} onChange={event=>setBulk(event.target.value)}>{Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
      <Button size="sm" variant="primary" busy={busy} onClick={async()=>{setBusy(true);try{await act("bulk",{ids:chosenVisible,status:bulk},{success:"Selected tasks updated"});setChosen([]);}catch{}finally{setBusy(false);}}}>Apply</Button></div>}
    {view==="calendar" ? <div className="panel calendar-panel"><CalendarWidget tasks={filtered} zone={data.settings.timezone} onTask={open} day={data.day}/></div>
      : !filtered.length ? <div className="panel"><Empty title="No matching tasks" icon={ClipboardList} action={<Button onClick={()=>createTask()}>New task</Button>}>Try a different filter or create a task.</Empty></div>
      : view==="board" ? <div className="board">{Object.entries(statuses).filter(([key])=>key!=="archived" || filter==="archived" || filter==="all").map(([key,label])=><section className="board-column" key={key}
          onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();const task=filtered.find(item=>item.id===event.dataTransfer.getData("text/plain"));if(task)statusUpdate(task,key);}}>
          <header><Badge tone={statusTone[key]}>{label}</Badge><span>{filtered.filter(task=>task.status===key).length}</span></header>
          {filtered.filter(task=>task.status===key).map(task=><article className="panel board-task" key={task.id} draggable onDragStart={event=>event.dataTransfer.setData("text/plain",task.id)}>
            <a {...nav("tasks",{id:task.id,filter})}><strong>{task.title}</strong></a><small>{task.due_date?dateLabel(task.due_date,data.settings):"No due date"}</small>
            <select aria-label={"Status for "+task.title} value={task.status} onChange={event=>statusUpdate(task,event.target.value)}>{Object.entries(statuses).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
          </article>)}
        </section>)}</div>
        : <div className="panel table-wrap"><table><thead><tr>
          <th><input aria-label="Select all visible tasks" type="checkbox" checked={chosenVisible.length===filtered.length} onChange={event=>setChosen(event.target.checked?filtered.slice(0,200).map(item=>item.id):[])}/></th>
          <th>Task</th><th>Status</th><th>Due date</th><th>Priority</th><th>Owner</th><th><span className="sr-only">Quick complete</span></th></tr></thead>
          <tbody>{filtered.map(task=>{
            const level = priorityFor(task,data.tasks,data.day).level;
            const project = data.projects.find(item=>item.id===task.project_id);
            return <tr key={task.id}>
              <td><input type="checkbox" aria-label={"Select "+task.title} checked={chosen.includes(task.id)} onChange={event=>choose(task.id,event.target.checked)}/></td>
              <td><a className="row-main" {...nav("tasks",{id:task.id,filter})}><strong>{task.title}</strong><span>{project?.name || "No project"} · {durationLabel(task.estimate)}{task.recurrence_id?" · Recurring":""}</span></a></td>
              <td><select className={"inline-status status-"+statusTone[task.status]} aria-label={"Status for "+task.title} value={task.status} onChange={event=>statusUpdate(task,event.target.value)}>
                {Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></td>
              <td className={task.due_date&&task.due_date<data.day&&task.status!=="completed"?"text-danger":""}>{task.due_date?dateLabel(task.due_date,data.settings):"—"}</td>
              <td><Badge tone={taskTone[level]}>{priorities[level]}</Badge></td><td>{task.owner||"—"}</td>
              <td><Button size="icon" variant="ghost" title={task.status==="completed"?"Reopen task":"Complete task"} aria-label={(task.status==="completed"?"Reopen ":"Complete ")+task.title} onClick={()=>statusUpdate(task,task.status==="completed"?"todo":"completed")}><Check size={17}/></Button></td>
            </tr>;
          })}</tbody></table></div>}
  </>;
}
