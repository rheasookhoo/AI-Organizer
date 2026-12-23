"use client";

import { useEffect, useRef } from "react";
import { ArrowUpRight, CalendarCheck, CalendarDays, ChevronLeft, ChevronRight, Clock, ListTodo, Plus } from "lucide-react";
import { DateTime } from "luxon";
import { blocking, dateLabel, isActive, priorityFor, priorityRank } from "@/lib/domain";
import { dailyTodo } from "@/lib/planner";
import { monthKey, PlannerCalendar, supportedDate } from "./planner-calendar.js";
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
  const selected = parseDate(route.date);
  const date = selected?.toISODate() ?? null;
  const month = (parseDate(route.month + "-01") || parseDate(day)).startOf("month");
  const taskQuery = date ? {date} : {month:route.month};
  const projects = new Map(data.projects.map(project => [project.id,project.name]));
  const tasksByDate = new Map();
  for (const task of tasks) {
    if (!task.due_date || task.status === "archived") continue;
    if (!tasksByDate.has(task.due_date)) tasksByDate.set(task.due_date,[]);
    tasksByDate.get(task.due_date).push(task);
  }

  useEffect(() => {
    const changed = previousDate.current !== date;
    previousDate.current = date;
    if (changed && !route.id) heading.current?.focus({preventScroll:true});
  },[date,route.id]);

  function renderSection({ title,items,icon:Icon,tone }) {
    return <section aria-label={title} key={title}>
      <header className="panel-heading"><span className="section-icon" data-tone={tone}><Icon size={18}/></span><h2>{title}</h2><small>{items.length}</small></header>
      <ul className="action-list">{items.map(item => <TaskRow key={item.task.id} {...item} {...action} day={day}
        settings={settings} nav={nav} workspaceOwner={data.attribution?.owner} project={projects.get(item.task.project_id)}
        href={nav("planner",{ ...taskQuery,id:item.task.id },false)}/>)}</ul>
    </section>;
  }

  if (selected) {
    const scheduled = tasksByDate.get(date) || [];
    const open = scheduled.filter(isActive).map(task=>({
      task, rank:priorityFor(task,tasks,day), status:blocking(task,tasks).length ? "blocked" : task.status,
    })).sort((a,b)=>priorityRank[b.rank.level] - priorityRank[a.rank.level] ||
      b.rank.score - a.rank.score || a.task.title.localeCompare(b.task.title));
    const done = scheduled.filter(task=>task.status === "completed").map(task=>({task}));
    const previous = selected.minus({days:1});
    const next = selected.plus({days:1});

    return <>
      <div className="planner-day-controls" role="group" aria-label="Calendar navigation">
        <Button asChild><a {...nav("planner",{month:monthKey(selected)})}><CalendarDays size={17} aria-hidden="true"/> Calendar</a></Button>
        <div className="calendar-controls">
          {supportedDate(previous) ? <Button size="icon" asChild><a {...nav("planner",{date:previous.toISODate()})} aria-label="Previous day">
            <ChevronLeft size={19} aria-hidden="true"/>
          </a></Button> : <Button size="icon" aria-label="Previous day" disabled><ChevronLeft size={19}/></Button>}
          {supportedDate(next) ? <Button size="icon" asChild><a {...nav("planner",{date:next.toISODate()})} aria-label="Next day">
            <ChevronRight size={19} aria-hidden="true"/>
          </a></Button> : <Button size="icon" aria-label="Next day" disabled><ChevronRight size={19}/></Button>}
        </div>
      </div>
      <PageHead title={dateLabel(date,settings,{ day:"numeric",month:"long",year:"numeric" })}
        description={dateLabel(date,settings,{weekday:"long"})} headingRef={heading}>
        <Button variant="primary" onClick={()=>addAction(date)}><Plus size={17}/> Add action</Button>
      </PageHead>
      <div className="panel grouped-panel planner-agenda">
        {open.length > 0 && renderSection({ title:date === day ? "Due today" : "Due on this day",items:open,icon:Clock,tone:"warning" })}
        {done.length > 0 && renderSection({ title:"Completed",items:done,icon:CalendarCheck,tone:"neutral" })}
        {!scheduled.length && <Empty icon={CalendarDays} title="Nothing due on this day"/>}
      </div>
    </>;
  }

  const { overdue,today,next } = dailyTodo(tasks,day);
  const summary = "You have " + today.length + (today.length === 1 ? " task" : " tasks") + " due today and " + overdue.length + " overdue " +
    (overdue.length === 1 ? "task." : "tasks.");

  return <>
    <PageHead title="Daily planner" headingRef={heading}>
      <Button asChild><a {...nav("tasks")} aria-label="All action items">Actions<ArrowUpRight size={16} aria-hidden="true"/></a></Button>
    </PageHead>
    <div className="planner-sections">
      <PlannerCalendar month={month} today={day} settings={settings} tasksByDate={tasksByDate} nav={nav}/>
      <div className="panel grouped-panel">
        <section className="planner-summary" aria-label="Deadline summary">
          <h2 aria-live="polite">{summary}</h2>
        </section>
        {today.length > 0 && renderSection({ title:"Due today",items:today,icon:CalendarCheck,tone:"warning" })}
        {overdue.length > 0 && renderSection({ title:"Overdue",items:overdue,icon:Clock,tone:"danger" })}
        {next.length > 0 && renderSection({ title:"Suggested next",items:next,icon:ListTodo,tone:"accent" })}
      </div>
    </div>
  </>;
}
