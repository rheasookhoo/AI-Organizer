"use client";

import { useEffect, useState } from "react";
import { DateTime } from "luxon";
import { ArrowRight, Bell, BookOpen, CalendarDays, Check, CircleCheck, Clock3, FolderKanban, ListTodo, Plus, Sparkles, TriangleAlert } from "lucide-react";
import { Badge, Button, Empty, Panel } from "./ui.js";
import { useWorkspace } from "./client.js";
import { buildMetrics, clockLabel, dateLabel, durationLabel, isActive, matchesFilter, priorities, priorityFor, projectProgress } from "@/lib/domain";

export const taskTone = { low:"neutral", medium:"blue", high:"amber", urgent:"rose" };
const eventsTone = { focus:"violet", work:"blue", personal:"teal", break:"amber", buffer:"neutral" };

export function Dashboard() {
  const { data, nav, createTask, capture, act } = useWorkspace();
  const { day, tasks, projects, settings } = data;
  const [briefing, setBriefing] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const key = "organiser-briefing-"+day;
    setBriefing(sessionStorage.getItem(key) || "");
    if (settings.automatic_ai && data.ai && !sessionStorage.getItem(key) && !sessionStorage.getItem(key+"-attempt")) {
      sessionStorage.setItem(key+"-attempt","1");
      ask();
    }
  }, [day, settings.automatic_ai, data.ai]); // The stored briefing is keyed by local date.

  async function ask() {
    setBusy(true);
    try {
      const result = await act("briefing",{}, { refresh:false });
      setBriefing(result.text);
      sessionStorage.setItem("organiser-briefing-"+day,result.text);
    } catch { /* The workspace displays the provider error. */ } finally { setBusy(false); }
  }

  async function complete(task) {
    try { await act("bulk",{ids:[task.id],status:"completed"},{ success:"Task completed" }); }
    catch { /* The toast includes the error. */ }
  }

  const count = filter => tasks.filter(task => matchesFilter(task,filter,day,tasks)).length;
  const metrics = buildMetrics(data,day,"weekly",settings);
  const daily = buildMetrics(data,day,"daily",settings);
  const ranked = tasks.filter(task => isActive(task) && task.status !== "waiting")
    .sort((a,b) => Number(b.due_date === day) - Number(a.due_date === day) || priorityFor(b,tasks,day).score-priorityFor(a,tasks,day).score).slice(0,4);
  const deadline = tasks.filter(task => isActive(task) && task.due_date && task.due_date > day).sort((a,b)=>a.due_date.localeCompare(b.due_date)).slice(0,3);
  const pending = data.runs.filter(run => run.state === "pending");
  const waiting = tasks.filter(task => task.status === "waiting");
  const eventDate = DateTime.fromISO(day,{zone:settings.timezone});
  const events = data.events.filter(event => Date.parse(event.start_at) < eventDate.plus({days:1}).toMillis() && Date.parse(event.end_at) > eventDate.toMillis());
  const hour = DateTime.now().setZone(settings.timezone).hour;
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const displayName = settings.display_name.trim().split(" ")[0];
  const tiles = [
    { label:"Active tasks", icon:ListTodo, filter:"active", sub:count("blocked")+" blocked" },
    { label:"Due today", icon:CalendarDays, filter:"today", sub:count("upcoming")+" upcoming" },
    { label:"Overdue", icon:TriangleAlert, filter:"overdue", sub:count("overdue") ? "Needs attention" : "All deadlines on track" },
    { label:"Completed", icon:CircleCheck, filter:"completed", sub:metrics.completed+" completed this week" },
  ];

  return <div className="dashboard">
    <header className="dashboard-heading">
      <div><div className="date-eyebrow"><CalendarDays size={15} />{dateLabel(day,settings,DateTime.DATE_HUGE)}</div>
      <h1>{greeting}, {displayName}.</h1></div>
      <Button onClick={() => createTask()} variant="outline"><Plus size={17} /> New task</Button>
    </header>

    <section className="briefing-banner">
      <div className="briefing-rings" aria-hidden="true"><i/><i/><i/><i/><i/></div>
      <div className="briefing-intro">
        <span className="briefing-icon"><Sparkles size={19} /></span>
        <div>
          <div className="briefing-label">AI BRIEFING</div>
          <h2>Your day at a glance</h2>
          <p>{briefing || (tasks.length
            ? count("today")+" due today, "+count("overdue")+" overdue, and "+count("blocked")+" blocked. "+(pending.length ? pending.length+" pending inbox "+(pending.length===1?"review.":"reviews.") : "Review your top priorities before opening your planner.")
            : "Capture a note or add a task to start planning your day.")}</p>
        </div>
      </div>
      <Button className="briefing-button" title="Send relevant task and schedule information to OpenRouter" onClick={ask} busy={busy}>{briefing ? "Refresh briefing" : "Generate briefing"}<ArrowRight size={15}/></Button>
    </section>

    <div className="metrics-grid">
      {tiles.map(({label,icon:Icon,filter,sub}) => <a className="metric panel" data-filter={filter} key={filter} {...nav("tasks",{filter})}>
        <div className="metric-top"><span className="metric-icon"><Icon size={16}/></span><span className="metric-label">{label}</span><ArrowRight size={14} className="metric-arrow"/></div>
        <div className="metric-value">{count(filter)}</div><p>{sub}</p>
      </a>)}
    </div>

    <div className="dashboard-grid">
      <Panel title="Today’s priorities" icon={ListTodo} action={<a className="plain-link" {...nav("tasks")}>View tasks <ArrowRight size={14}/></a>}>
        {ranked.length ? <div className="dashboard-list">
          {ranked.map(task => {
            const project = projects.find(item => item.id === task.project_id);
            const level = priorityFor(task,tasks,day).level;
            return <div className="dashboard-task" key={task.id}>
              <button className="task-check" title="Mark completed" aria-label={"Complete "+task.title} onClick={() => complete(task)}><Check size={13}/></button>
              <a className="row-main" {...nav("tasks",{id:task.id})}><strong>{task.title}</strong><span>{project?.name || "No project"} {task.due_date && "· "+(task.due_date === day ? "Today" : dateLabel(task.due_date,settings,{day:"numeric",month:"short"}))}</span></a>
              <Badge tone={taskTone[level]}>{priorities[level]}</Badge>
            </div>;
          })}
        </div> : <Empty title="No active tasks" icon={CircleCheck} action={<Button size="sm" onClick={() => createTask()}>Add a task</Button>}>Tasks you add or approve from the inbox will show up here.</Empty>}
        <footer className="panel-footer"><a className="plain-link" {...nav("tasks",{filter:"blocked"})}>{count("blocked")} blocked <ArrowRight size={13}/></a><a className="plain-link" {...nav("tasks",{filter:"upcoming"})}>{count("upcoming")} upcoming <ArrowRight size={13}/></a></footer>
      </Panel>

      <Panel title="Today’s schedule" icon={CalendarDays} action={<a className="plain-link" {...nav("planner")}>Open planner <ArrowRight size={14}/></a>}>
        {events.length ? <div className="schedule-preview">
          {events.slice(0,4).map(event => <a key={event.id} className={"schedule-line schedule-"+eventsTone[event.kind]} {...nav("calendar",{id:event.id})}>
            <time>{clockLabel(event.start_at,settings)}</time><div><strong>{event.title}</strong><span>{clockLabel(event.start_at,settings)} – {clockLabel(event.end_at,settings)}</span></div>
          </a>)}
        </div> : <Empty title="Your calendar is clear" icon={CalendarDays} action={<a className="plain-link" {...nav("planner")}>Review a draft plan <ArrowRight size={14}/></a>}>Use the planner to make time for your active tasks.</Empty>}
        <footer className="panel-footer">
          <span><Clock3 size={14}/> {durationLabel(daily.focus)} focus today</span>
          <span>{durationLabel(events.reduce((sum,item)=>sum + (item.kind === "break" || item.kind === "buffer" ? 0 : Math.round((Date.parse(item.end_at)-Date.parse(item.start_at))/60000)),0))} scheduled</span>
        </footer>
      </Panel>

      <Panel title="Project progress" icon={FolderKanban} action={<a className="plain-link" {...nav("projects")}>All projects <ArrowRight size={14}/></a>}>
        {projects.length ? <div className="project-preview">{projects.filter(item=>item.status!=="archived").slice(0,4).map(project => {
          const result = projectProgress(project,tasks);
          return <a className="project-progress-row" key={project.id} {...nav("projects",{id:project.id})}>
            <div><i style={{background:project.colour}}/><strong>{project.name}</strong><span>{result.done}/{result.total} tasks</span></div>
            <div><progress max="100" value={result.percent} aria-label={project.name+" progress"} /><b>{result.percent}%</b></div>
          </a>;
        })}</div> : <Empty title="No projects yet" icon={FolderKanban}>Create a project to group work and see its progress.</Empty>}
        <footer className="panel-footer"><a className="plain-link" {...nav("reports")}>{metrics.rate}% of tasks created this week are complete <ArrowRight size={13}/></a></footer>
      </Panel>

      <Panel title="Recent captures" icon={BookOpen} action={<a className="plain-link" {...nav("knowledge")}>Knowledge base <ArrowRight size={14}/></a>}>
        {data.notes.length ? <div className="dashboard-list">{data.notes.slice(0,3).map(note => <a className="dashboard-note" key={note.id} {...nav("knowledge",{id:note.id})}>
          <span className="note-icon"><BookOpen size={15}/></span><span className="row-main"><strong>{note.title}</strong><span>{dateLabel(note.created_at,settings)}</span></span>
          <Badge tone={note.state === "processed" ? "teal" : "neutral"}>{note.state === "processed" ? "Processed" : note.state === "review" ? "In review" : "Captured"}</Badge>
        </a>)}</div> : <Empty title="Nothing captured yet" action={<Button size="sm" onClick={capture}>Capture a note</Button>}>Meeting notes, ideas and uploads appear here.</Empty>}
        <footer className="panel-footer"><a className="plain-link" {...nav("inbox")}>{pending.length} pending review{pending.length === 1 ? "" : "s"} <ArrowRight size={13}/></a></footer>
      </Panel>

      <Panel title="Upcoming deadlines" icon={CalendarDays}>
        {deadline.length ? <div className="dashboard-list">{deadline.map(task => <a key={task.id} className="dashboard-note" {...nav("tasks",{id:task.id})}><strong>{task.title}</strong><Badge tone="blue">{dateLabel(task.due_date,settings)}</Badge></a>)}</div> : <Empty title="No upcoming deadlines" icon={CalendarDays}/>}
      </Panel>
      <Panel title="Follow-ups & approvals" icon={Bell}>
        {waiting.length || pending.length ? <div className="dashboard-list">
          {waiting.slice(0,3).map(task => <a className="dashboard-note" key={task.id} {...nav("notifications",{task:task.id})}><strong>{task.title}</strong><Badge tone="amber">Awaiting response</Badge></a>)}
          {pending.slice(0,3).map(run => <a className="dashboard-note" key={run.id} {...nav("inbox",{id:run.note_id})}><strong>{run.title}</strong><Badge tone="violet">Review</Badge></a>)}
        </div> : <Empty title="You’re all caught up" icon={Bell}/>}
      </Panel>
    </div>
  </div>;
}
