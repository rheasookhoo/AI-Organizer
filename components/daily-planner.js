"use client";

import { useEffect, useRef } from "react";
import { ArrowUpRight, CalendarCheck, CalendarDays, Clock, ListTodo, Plus } from "lucide-react";
import { DateTime } from "luxon";
import { blocking, dateLabel, isActive, priorityFor, priorityRank } from "@/lib/domain";
import { dailyTodo } from "@/lib/planner";
import { PlannerCalendar, supportedDate } from "./planner-calendar.js";
import styles from "./planner-calendar.module.css";
import { TaskRow, useTaskCompletion } from "./tasks.js";
import { Button, Empty, PageHead } from "./ui.js";

function parseDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) return null;
  const date = DateTime.fromISO(value,{zone:"UTC"});
  return supportedDate(date) ? date : null;
}

export function DailyPlanner({ data, route, act, nav, addAction }) {
  const { settings,tasks,day } = data;
  const action = useTaskCompletion(act);
  const heading = useRef(null);
  const previousDate = useRef(null);
  const requested = parseDate(route.date);
  const date = requested || parseDate(route.month + "-01") || parseDate(day);
  const mode = ["month","week","day"].includes(route.mode) ? route.mode : requested ? "day" : "month";
  const iso = date.toISODate();
  const taskQuery = { mode,date:iso };
  const projects = new Map(data.projects.map(project => [project.id,project.name]));
  const tasksByDate = new Map();
  for (const task of tasks) {
    if (!task.due_date || task.status === "archived") continue;
    if (!tasksByDate.has(task.due_date)) tasksByDate.set(task.due_date,[]);
    tasksByDate.get(task.due_date).push(task);
  }

  useEffect(() => {
    const selectedDay = mode === "day" ? iso : null;
    const changed = previousDate.current !== selectedDay;
    previousDate.current = selectedDay;
    if (changed && !route.id) heading.current?.focus({preventScroll:true});
  },[iso,mode,route.id]);

  function renderSection({ title,items,icon:Icon,tone }) {
    return <section aria-label={title} key={title}>
      <header className="panel-heading"><span className="section-icon" data-tone={tone}><Icon size={18}/></span><h2>{title}</h2><small>{items.length}</small></header>
      <ul className="action-list">{items.map(item => <TaskRow key={item.task.id} {...item} {...action} day={day}
        settings={settings} nav={nav} workspaceOwner={data.attribution?.owner} project={projects.get(item.task.project_id)}
        href={nav("planner",{ ...taskQuery,id:item.task.id },false)}/>)}</ul>
    </section>;
  }

  function renderDay() {
    const scheduled = tasksByDate.get(iso) || [];
    const open = scheduled.filter(isActive).map(task=>({
      task, rank:priorityFor(task,tasks,day), status:blocking(task,tasks).length ? "blocked" : task.status,
    })).sort((a,b)=>priorityRank[b.rank.level] - priorityRank[a.rank.level] ||
      b.rank.score - a.rank.score || a.task.title.localeCompare(b.task.title));
    const done = scheduled.filter(task=>task.status === "completed").map(task=>({task}));
    return <>
      <div className={styles.dayTools}>
        <span>All-day deadlines</span>
        <Button variant="primary" onClick={()=>addAction(iso)}><Plus size={17}/> Add action</Button>
      </div>
      <div className={"grouped-panel "+styles.dayAgenda}>
        {open.length > 0 && renderSection({ title:iso === day ? "Due today" : "Due on this day",items:open,icon:Clock,tone:"warning" })}
        {done.length > 0 && renderSection({ title:"Completed",items:done,icon:CalendarCheck,tone:"neutral" })}
        {!scheduled.length && <Empty icon={CalendarDays} title="Nothing due on this day"/>}
      </div>
    </>;
  }

  function renderOverview() {
    const { overdue,today,next } = dailyTodo(tasks,day);
    const summary = "You have " + today.length + (today.length === 1 ? " task" : " tasks") + " due today and " + overdue.length + " overdue " +
      (overdue.length === 1 ? "task." : "tasks.");
    return <div className="planner-sections">
      <div className="panel grouped-panel">
        <section className="planner-summary" aria-label="Deadline summary">
          <h2 aria-live="polite">{summary}</h2>
        </section>
        {today.length > 0 && renderSection({ title:"Due today",items:today,icon:CalendarCheck,tone:"warning" })}
        {overdue.length > 0 && renderSection({ title:"Overdue",items:overdue,icon:Clock,tone:"danger" })}
        {!today.length && !overdue.length && !next.length && <Empty icon={CalendarCheck} title="Your plan is clear" action={
          <Button asChild><a {...nav("tasks")}>View action items</a></Button>
        }>Ready tasks will appear here as you add them.</Empty>}
      </div>
      {next.length > 0 && <div className="panel grouped-panel">
        {renderSection({ title:"Suggested next",items:next,icon:ListTodo,tone:"accent" })}
      </div>}
    </div>;
  }

  return <>
    <div className={styles.plannerHeading}>
      <PageHead title="Daily planner" description={dateLabel(day,settings,{ weekday:"long",day:"numeric",month:"long",year:"numeric" })}>
        <Button asChild><a {...nav("tasks")}>All action items<ArrowUpRight size={16}/></a></Button>
      </PageHead>
    </div>
    <PlannerCalendar mode={mode} date={date} today={day} settings={settings} tasksByDate={tasksByDate} nav={nav} headingRef={heading}>
      {mode === "day" && renderDay()}
    </PlannerCalendar>
    {mode === "month" && renderOverview()}
  </>;
}
