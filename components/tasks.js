"use client";

import { useId, useState } from "react";
import { ArrowUpRight, CalendarDays, Check, Circle, FileText, ListTodo, Plus, Search, UserRound } from "lucide-react";
import { Badge, Button, Empty, Field, Modal, PageHead, RecordAttribution } from "./ui.js";
import { dateLabel, daysBetween, isActive, priorities, priorityFor, priorityRank, statuses, taskCategories } from "@/lib/domain";

const taskDefaults = {
  title:"",description:"",project_id:null,category:"",owner:"",priority:null,impact:50,urgency:0,status:"todo",due_date:null,
  estimate:30,actual:0,tags:[],subtasks:[],checklist:[],dependencies:[],
};
export const cleanTask = task => Object.fromEntries(Object.keys(taskDefaults).map(key => [key, task?.[key] ?? taskDefaults[key]]));
const tabs = { open:"Open", due:"Due soon", completed:"Done", all:"All" };

export function ActionFields({ value, change, projects, required = true, showStatus = false }) {
  const categoryOptions = useId();
  const set = (key,item) => change({ ...value,[key]:item });
  return <div className="form-grid">
    <Field label="Action" wide><input required={required} maxLength={180} value={value.title} onChange={event => set("title",event.target.value)}/></Field>
    <Field label="Assignee"><input maxLength={100} placeholder="Optional" value={value.owner} onChange={event => set("owner",event.target.value)}/></Field>
    <Field label="Due date"><input type="date" value={value.due_date || ""} onChange={event => set("due_date",event.target.value || null)}/></Field>
    <Field label="Priority"><select value={value.priority || ""} onChange={event => set("priority",event.target.value || null)}>
      <option value="">Automatic</option>{Object.entries(priorities).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
    </select></Field>
    {showStatus && <Field label="Status"><select value={value.status} onChange={event => set("status",event.target.value)}>
      {Object.entries(statuses).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
    </select></Field>}
    <Field label="Category"><input list={categoryOptions} maxLength={80} placeholder="Uncategorised" value={value.category}
      onChange={event => set("category",event.target.value)}/>
      <datalist id={categoryOptions}>{taskCategories.map(category => <option key={category} value={category}/>)}</datalist>
    </Field>
    {projects.length > 0 && <Field label="Project"><select value={value.project_id || ""} onChange={event => set("project_id",event.target.value || null)}>
      <option value="">No project</option>{projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
    </select></Field>}
    <Field label="Details" wide><textarea rows={3} maxLength={12000} value={value.description} onChange={event => set("description",event.target.value)}/></Field>
  </div>;
}

function dueSoon(task, day) {
  return isActive(task) && task.due_date && daysBetween(day,task.due_date) <= 7;
}

export function Tasks({ data, route, act, navigate, nav, addAction }) {
  const [search,setSearch] = useState("");
  const [grouped,setGrouped] = useState(true);
  const action = useTaskCompletion(act);
  const filter = Object.hasOwn(tabs,route.filter) ? route.filter : "open";
  const { tasks,day,settings } = data;
  const projects = new Map(data.projects.map(project => [project.id,project.name]));
  const filtered = {
    open:tasks.filter(isActive),
    due:tasks.filter(task => dueSoon(task,day)),
    completed:tasks.filter(task => task.status === "completed"),
    all:tasks,
  };
  const query = search.trim().toLowerCase();
  const visible = filtered[filter].filter(task => !query || [
    task.title,task.owner,task.description,task.category,projects.get(task.project_id),...task.sources.map(source => source.title),
  ].some(value => value?.toLowerCase().includes(query))).map(task => ({ task,rank:priorityFor(task,tasks,day) }));
  visible.sort((a,b) => {
    const active = Number(isActive(b.task)) - Number(isActive(a.task));
    if (active) return active;
    if (!isActive(a.task)) return (b.task.completed_at || b.task.updated_at).localeCompare(a.task.completed_at || a.task.updated_at);
    const date = (a.task.due_date || "9999").localeCompare(b.task.due_date || "9999");
    const priority = priorityRank[b.rank.level] - priorityRank[a.rank.level];
    return filter === "due" ? date || priority || b.rank.score - a.rank.score : priority || date || b.rank.score - a.rank.score;
  });

  const groups = new Map();
  for (const item of visible) {
    const { task } = item;
    const name = projects.get(task.project_id) || task.category.trim() || "Uncategorised";
    const key = name.toLowerCase();
    if (!groups.has(key)) groups.set(key,{ name,items:[] });
    groups.get(key).items.push(item);
  }
  const renderRow = item => <TaskRow key={item.task.id} {...item} {...action} day={day} settings={settings} nav={nav}
    workspaceOwner={data.attribution?.owner} project={projects.get(item.task.project_id)} href={nav("tasks",{ id:item.task.id,filter },false)}/>;

  return <>
    <PageHead title="Action items">
      <Button variant="primary" onClick={addAction}><Plus size={17}/> Add action</Button>
    </PageHead>
    <section className="panel action-board" aria-label="Action items">
      <div className="action-toolbar">
        <div className="filter-tabs" aria-label="Filter action items">
          {Object.entries(tabs).map(([key,label]) => <button type="button" aria-pressed={filter === key} key={key}
            onClick={() => navigate("tasks",{ filter:key },false)}>{label}<span>{filtered[key].length}</span></button>)}
        </div>
        {tasks.length > 0 && <div className="action-tools">
          <label className="search-input"><Search size={17}/>
            <input type="search" aria-label="Search action items" placeholder="Search action items…" value={search} onChange={event => setSearch(event.target.value)}/>
          </label>
          <label className="group-control">
            <input className="sr-only" type="checkbox" checked={grouped} onChange={event => setGrouped(event.target.checked)}/>
            <span className="switch-track" aria-hidden="true"/> Group by project or category
          </label>
        </div>}
      </div>
      {filter === "due" && <p className="sort-note">Overdue items and deadlines in the next 7 days</p>}
      {!visible.length ? <Empty icon={ListTodo} title={query ? "No matching action items" : ({
        open:"No open action items",due:"Nothing due soon",completed:"No completed action items",all:"No action items yet",
      })[filter]} action={!tasks.length && <Button asChild variant="primary"><a {...nav("notes")}>Analyse a note<ArrowUpRight size={16}/></a></Button>}>
        {!query && !tasks.length ? "Actions you save from notes will appear here." : null}
      </Empty> : grouped ? [...groups.values()].map(({name,items}) => <section className="action-group" key={name} aria-label={name}>
        <h2>{name} <small>{items.length}</small></h2>
        <ul className="action-list">{items.map(renderRow)}</ul>
      </section>) : <ul className="action-list">{visible.map(renderRow)}</ul>}
    </section>
  </>;
}

export function useTaskCompletion(act) {
  const [working,setWorking] = useState(new Set());
  async function toggle(task) {
    const completed = task.status === "completed";
    setWorking(previous => new Set([...previous,task.id]));
    try {
      await act("task",{ id:task.id,expected:task.updated_at,data:cleanTask({ ...task,status:completed ? "todo" : "completed" }) },
        completed ? "Action reopened" : "Action marked done");
    } catch {} finally {
      setWorking(previous => new Set([...previous].filter(id => id !== task.id)));
    }
  }
  return { working,toggle };
}

export function TaskRow({ task, rank, status, working, toggle, day, settings, href, nav, project, workspaceOwner }) {
  const done = task.status === "completed";
  const late = isActive(task) && task.due_date && task.due_date < day;
  const due = task.due_date === day && isActive(task) ? "Due today" : task.due_date ? dateLabel(task.due_date,settings) : "No due date";
  return <li className={"action-row" + (done ? " action-done" : "")}>
    {task.status === "archived" ? <span className="action-check check-placeholder"/> :
      <button className="action-check" type="button" aria-label={done ? "Reopen " + task.title : "Mark " + task.title + " done"}
        disabled={working.has(task.id)} onClick={() => toggle(task)}>{done ? <Check size={17}/> : <Circle size={20}/>}</button>}
    <div className="action-content">
      <a className="action-title" {...href}>{task.title}</a>
      <div className="action-meta">
        {workspaceOwner && <span><UserRound size={14}/>Owner · {workspaceOwner}</span>}
        {task.owner && <span>Assigned to {task.owner}</span>}
        <span className={late ? "late" : ""}><CalendarDays size={14}/>{late ? "Overdue · " : ""}{due}</span>
        {project && <span>{project}</span>}
        {task.category && task.category !== project && <span>{task.category}</span>}
        {["blocked","waiting"].includes(status) && <span>{statuses[status]}</span>}
      </div>
    </div>
    <div className="action-side">
      {isActive(task) ? <Badge tone={rank.level}>{priorities[rank.level]}</Badge> : <Badge>{done ? "Done" : "Archived"}</Badge>}
      {task.sources[0] && <a className="source-link" title={task.sources[0].title} aria-label={"Source note: " + task.sources[0].title}
        {...nav("notes",{ id:task.sources[0].note_id })}><FileText size={15}/><span>Source</span></a>}
    </div>
  </li>;
}

export function TaskDialog({ task, source, dueDate, data, act, nav, close }) {
  const formId = useId();
  const [form,setForm] = useState(() => cleanTask(task || {
    project_id:data.notes.find(note => note.id === source)?.project_id, due_date:dueDate,
  }));
  const [busy,setBusy] = useState(false);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await act("task",{ id:task?.id,expected:task?.updated_at,data:form,source },task ? "Action updated" : "Action added");
      close();
    } catch {} finally { setBusy(false); }
  }

  async function remove() {
    if (!window.confirm("Delete this action item? The original note will remain.")) return;
    setBusy(true);
    try { await act("delete",{ table:"tasks",id:task.id,confirmed:true },"Action deleted"); close(); }
    catch {} finally { setBusy(false); }
  }

  return <Modal open title={task ? "Action details" : "Add an action item"} onClose={close} footer={<>
    {task && <Button variant="ghost" onClick={remove} disabled={busy}>Delete action</Button>}
    <Button form={formId} variant="primary" type="submit" busy={busy} disabled={!form.title.trim()}>Save action</Button>
  </>}>
    <form id={formId} className="form-stack" onSubmit={save}>
      <RecordAttribution attribution={data.attribution}/>
      <ActionFields value={form} change={setForm} projects={data.projects} showStatus/>
      {task?.sources.length > 0 && <div className="source-list">
        <h3>Source notes</h3>
        {task.sources.map(item => <div key={item.note_id}>
          <a className="plain-link" {...nav("notes",{ id:item.note_id })}>{item.title}<ArrowUpRight size={14}/></a>
          {item.excerpt && <blockquote>{item.excerpt}</blockquote>}
        </div>)}
      </div>}
    </form>
  </Modal>;
}
