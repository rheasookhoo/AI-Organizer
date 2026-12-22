"use client";

import { useState } from "react";
import { ArrowUpRight, Bell, CalendarDays, Check, Clock, ListTodo, X } from "lucide-react";
import { dateLabel, weeklyRecap } from "@/lib/domain";
import { reminderTitles } from "@/lib/reminders";
import { Button, Empty, PageHead } from "./ui.js";

export function WeeklyRecap({ data, nav }) {
  const { tasks, day, settings } = data;
  const recap = weeklyRecap(tasks,day,settings.timezone);
  const sections = [
    { key:"completed", title:"Completed this week", icon:Check, items:recap.completed, empty:"No tasks completed this week." },
    { key:"overdue", title:"Overdue", icon:Clock, items:recap.overdue, empty:"No overdue tasks." },
    { key:"upcoming", title:"Upcoming deadlines", icon:CalendarDays, items:recap.upcoming, empty:"No deadlines in the next seven days." },
  ];
  const dateRange = dateLabel(recap.start,settings) + " – " + dateLabel(recap.end,settings);

  return <>
    <PageHead title="Weekly productivity recap" description={dateRange}/>
    <div className="recap-overview" aria-label="Weekly totals">
      <a className="panel recap-total" href="#recap-completed"><span className="section-icon"><Check size={18}/></span><strong>{recap.completed.length}</strong><span>Completed this week</span></a>
      <a className="panel recap-total" {...nav("tasks")}><span className="section-icon" data-tone="neutral"><ListTodo size={18}/></span><strong>{recap.outstanding}</strong><span>Outstanding now</span></a>
      <a className="panel recap-total" href="#recap-overdue"><span className="section-icon" data-tone="danger"><Clock size={18}/></span><strong>{recap.overdue.length}</strong><span>Overdue</span></a>
      <a className="panel recap-total" href="#recap-upcoming"><span className="section-icon" data-tone="warning"><CalendarDays size={18}/></span><strong>{recap.upcoming.length}</strong><span>Due in the next 7 days</span></a>
    </div>
    <div className="recap-details">
      {sections.map(({ key,title,icon:Icon,items,empty }) => <section className="panel recap-section" key={key} id={"recap-" + key} aria-label={title}>
        <header className="panel-heading"><Icon size={17}/><h2>{title}</h2></header>
        {items.length ? <ul className="productivity-list">{items.map(task => <li key={task.id}>
          <a className="action-title" {...nav("reports",{ id:task.id },false)}>{task.title}</a>
          <small>{key === "completed" ? dateLabel(task.completed_at,settings) : task.due_date === day ? "Due today" : dateLabel(task.due_date,settings)}</small>
        </li>)}</ul> : <p className="panel-body muted">{empty}</p>}
      </section>)}
    </div>
  </>;
}

function reminderDetail(reminder, settings) {
  const { kind, day, days } = reminder;
  if (kind === "today") return dateLabel(day,settings);
  if (kind === "stale") return "Open for " + days + " days";
  const count = days + (days === 1 ? " day" : " days");
  return (kind === "overdue" ? count + " overdue" : "Due in " + count) + " · " + dateLabel(day,settings);
}

export function Reminders({ data, act, nav }) {
  const [working,setWorking] = useState(new Set());
  const { reminders,settings } = data;
  const groups = new Map();
  for (const reminder of reminders) {
    if (!groups.has(reminder.kind)) groups.set(reminder.kind,[]);
    groups.get(reminder.kind).push(reminder);
  }

  async function dismiss(reminder) {
    setWorking(previous => new Set(previous).add(reminder.key));
    try {
      await act("dismiss-reminder",{ taskId:reminder.taskId,key:reminder.key },"Reminder dismissed");
    } catch {} finally {
      setWorking(previous => new Set([...previous].filter(key => key !== reminder.key)));
    }
  }

  return <>
    <PageHead title="Smart reminders">
      <Button asChild><a {...nav("tasks")}>View action items<ArrowUpRight size={16}/></a></Button>
    </PageHead>
    <section className="reminders-groups" aria-label="Current reminders">
      {groups.size ? [...groups].map(([kind,items]) => <section className="panel reminder-group" key={kind} aria-label={reminderTitles[kind]}>
        <header className="panel-heading">
          <span className="section-icon" data-tone={kind === "overdue" ? "danger" : kind === "stale" ? "neutral" : "warning"}>
            {kind === "stale" || kind === "overdue" ? <Clock size={18}/> : <CalendarDays size={18}/>}
          </span>
          <h2>{reminderTitles[kind]}</h2><small>{items.length}</small>
        </header>
        <ul className="productivity-list reminders-list">{items.map(reminder => <li key={reminder.key}>
          <div>
            <a className="action-title" {...nav("reminders",{ id:reminder.taskId },false)}>{reminder.title}</a>
            <small>{reminderDetail(reminder,settings)}</small>
          </div>
          <Button variant="ghost" size="icon" title="Dismiss reminder" aria-label={"Dismiss reminder for " + reminder.title}
            disabled={working.has(reminder.key)} onClick={() => dismiss(reminder)}><X size={18}/></Button>
        </li>)}</ul>
      </section>) : <div className="panel"><Empty title="No current reminders" icon={Bell}>
        Overdue tasks, deadlines within three days, and tasks open for at least a week will appear here.
      </Empty></div>}
    </section>
  </>;
}
