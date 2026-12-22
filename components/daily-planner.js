"use client";

import { ArrowUpRight, CalendarDays, CalendarCheck, Clock, ListTodo } from "lucide-react";
import { dateLabel } from "@/lib/domain";
import { dailyTodo } from "@/lib/planner";
import { TaskRow, useTaskCompletion } from "./tasks.js";
import { Button, Empty, PageHead } from "./ui.js";

export function DailyPlanner({ data, act, nav }) {
  const { settings,tasks,day } = data;
  const action = useTaskCompletion(act);

  const { overdue,today,next } = dailyTodo(tasks,day);
  const projects = new Map(data.projects.map(project => [project.id,project.name]));
  const summary = "You have " + today.length + (today.length === 1 ? " task" : " tasks") + " due today and " + overdue.length + " overdue " +
    (overdue.length === 1 ? "task." : "tasks.");
  const sections = [
    { title:"Overdue", items:overdue, icon:Clock, tone:"danger" },
    { title:"Due today", items:today, icon:CalendarCheck, tone:"warning" },
    { title:"Suggested next", items:next, icon:ListTodo, tone:"accent" },
  ].filter(section => section.items.length);

  return <>
    <PageHead title="Daily planner" description={dateLabel(day,settings,{ weekday:"long", day:"numeric", month:"long", year:"numeric" })}>
      <Button asChild><a {...nav("tasks")}>All action items<ArrowUpRight size={16}/></a></Button>
    </PageHead>
    <section className="panel planner-summary" aria-label="Deadline summary">
      <span className="section-icon"><CalendarDays size={21}/></span>
      <h2 aria-live="polite">{summary}</h2>
    </section>
    {sections.length ? <div className="planner-sections">
      {sections.map(({ title,items,icon:Icon,tone }) => <section className="panel" aria-label={title} key={title}>
        <header className="panel-heading"><span className="section-icon" data-tone={tone}><Icon size={18}/></span><h2>{title}</h2><small>{items.length}</small></header>
        <ul className="action-list">{items.map(item => <TaskRow key={item.task.id} {...item} {...action} day={day}
          settings={settings} nav={nav} workspaceOwner={data.attribution?.owner} project={projects.get(item.task.project_id)}
          href={nav("planner",{ id:item.task.id },false)}/>)}</ul>
      </section>)}
    </div> : <div className="panel"><Empty icon={CalendarCheck} title="Your plan is clear" action={
      <Button asChild><a {...nav("tasks")}>View action items</a></Button>
    }>Ready tasks will appear here as you add them.</Empty></div>}
  </>;
}
