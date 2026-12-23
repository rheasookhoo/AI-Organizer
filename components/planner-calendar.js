"use client";

import { useState } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { dateLabel } from "@/lib/domain";
import { Button } from "./ui.js";
import styles from "./planner-calendar.module.css";

const fullDate = { weekday:"long",day:"numeric",month:"long",year:"numeric" };
const modes = { month:"Month",week:"Week",day:"Day" };
const units = { month:"months",week:"weeks",day:"days" };
export const supportedDate = date => date.year >= 1 && date.year <= 9999;
const dateMoves = { ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7 };
const tasksOn = (tasksByDate,date) => tasksByDate.get(date.toISODate()) || [];
const dayQuery = date => ({ mode:"day",date:date.toISODate() });

function CalendarTask({ task, selection, nav, compact }) {
  const done = task.status === "completed";
  return <a {...nav("planner",{...selection,id:task.id},false)} title={task.title}
    className={styles.task} data-complete={done} data-compact={compact || undefined}>
    {done && <Check size={12} aria-hidden="true"/>}
    <span>{task.title}</span>
    {done && <span className="sr-only"> (completed)</span>}
  </a>;
}

function DayLink({ date, today, items, settings, nav, ...props }) {
  const iso = date.toISODate();
  const done = items.filter(task=>task.status === "completed").length;
  const count = items.length ? `${items.length - done} open, ${done} completed` : "No action items";
  return <a {...nav("planner",dayQuery(date))} {...props} aria-current={iso === today ? "date" : undefined}
    aria-label={`${dateLabel(iso,settings,fullDate)}. ${count}.`}>
    <time dateTime={iso}>{date.day}</time>
  </a>;
}

function MonthGrid({ date, today, settings, tasksByDate, nav, selection }) {
  const [focused,setFocused] = useState(null);
  const month = date.startOf("month");
  const key = month.toISODate();
  const start = month.startOf("week");
  const weekCount = Math.ceil((month.weekday - 1 + month.daysInMonth) / 7);
  const tabDate = focused?.month === key ? focused.date : date.toISODate();

  function moveFocus(event, index) {
    if (!Object.hasOwn(dateMoves,event.key) && !["Home","End"].includes(event.key)) return;
    event.preventDefault();
    const firstColumn = index - index % 7;
    const target = event.key === "Home" ? firstColumn : event.key === "End" ? firstColumn + 6 : index + dateMoves[event.key];
    event.currentTarget.closest("table").querySelector(`[data-day-index="${target}"]`)?.focus();
  }

  return <table className={styles.month} aria-labelledby="planner-period">
      <thead><tr>{Array.from({length:7},(_,index)=>{
        const date = start.plus({days:index}).toISODate();
        return <th key={index} scope="col" aria-label={dateLabel(date,settings,{weekday:"long"})}>{dateLabel(date,settings,{weekday:"short"})}</th>;
      })}</tr></thead>
      <tbody>{Array.from({length:weekCount},(_,week)=><tr key={week}>
        {Array.from({length:7},(_,column)=>{
          const index = week * 7 + column;
          const date = start.plus({days:index});
          if (!supportedDate(date)) return <td key={index}/>;
          const iso = date.toISODate();
          const items = tasksOn(tasksByDate,date);
          const dateName = dateLabel(iso,settings,fullDate);
          return <td key={iso} data-outside={date.month !== month.month}>
            <DayLink date={date} today={today} items={items} settings={settings} nav={nav} className={styles.dayNumber}
              data-day-index={index} tabIndex={iso === tabDate ? 0 : -1}
              onFocus={()=>setFocused({month:key,date:iso})} onKeyDown={event=>moveFocus(event,index)}/>
            <div className={styles.cellTasks}>
              {items.slice(0,3).map((task,index)=><CalendarTask key={task.id} task={task}
                selection={selection} nav={nav} compact={index>0}/>)}
              {items.length>3 && <a {...nav("planner",dayQuery(date))} className={styles.more}
                aria-label={`Show ${items.length-3} more on ${dateName}`}>+{items.length-3} more</a>}
              {items.length>1 && <a {...nav("planner",dayQuery(date))} className={styles.moreCompact}
                aria-label={`Show ${items.length-1} more on ${dateName}`}>+{items.length-1}</a>}
            </div>
          </td>;
        })}
      </tr>)}</tbody>
    </table>;
}

function WeekGrid({ date, today, settings, tasksByDate, nav, selection }) {
  const start = date.startOf("week");
  const dates = Array.from({length:7},(_,index)=>start.plus({days:index})).filter(supportedDate);
  return <>
    <div className={styles.weekStrip} role="group" aria-label="Days this week">
      {dates.map(date=><div key={date.toISODate()}>
        <small>{dateLabel(date.toISODate(),settings,{weekday:"short"})}</small>
        <DayLink date={date} today={today} items={tasksOn(tasksByDate,date)} settings={settings} nav={nav} className={styles.dayNumber}/>
      </div>)}
    </div>
    <div className={styles.weekBoard} role="group" aria-label="Weekly deadlines">
      {dates.map(date=>{
        const iso = date.toISODate();
        const items = tasksOn(tasksByDate,date);
        return <section key={iso} data-empty={!items.length} aria-label={dateLabel(iso,settings,fullDate)}>
          <header className={styles.weekDay}>
            <small>{dateLabel(iso,settings,{weekday:"short"})}</small>
            <DayLink date={date} today={today} items={items} settings={settings} nav={nav} className={styles.dayNumber}/>
          </header>
          <h3 className={styles.weekListDate}>{dateLabel(iso,settings,{weekday:"short",day:"numeric",month:"short"})}</h3>
          <div className={styles.weekTasks}>{items.map(task=><CalendarTask key={task.id} task={task} selection={selection} nav={nav}/>)}</div>
        </section>;
      })}
    </div>
    {dates.every(date=>!tasksOn(tasksByDate,date).length) && <p className={styles.emptyWeek}>Nothing is due this week.</p>}
  </>;
}

export function PlannerCalendar({ mode, date, today, settings, tasksByDate, nav, headingRef, children }) {
  const iso = date.toISODate();
  const selection = { mode,date:iso };
  const shift = units[mode];
  const previous = date.minus({[shift]:1});
  const next = date.plus({[shift]:1});
  const weekStart = date.startOf("week");
  const weekEnd = date.endOf("week");
  const period = mode==="month" ? dateLabel(iso,settings,{month:"long",year:"numeric"})
    : mode==="day" ? dateLabel(iso,settings,fullDate)
      : dateLabel(weekStart.toISODate(),settings,{ day:"numeric",month:"short" }) + " – " +
        dateLabel(weekEnd.toISODate(),settings,{ day:"numeric",month:"short",year:"numeric" });

  return <section className={"panel "+styles.calendar} aria-labelledby="planner-period">
    <header className={styles.toolbar}>
      <h2 id="planner-period" aria-live="polite" ref={headingRef} tabIndex={-1}>{period}</h2>
      <div className={styles.controls}>
        <Button asChild><a {...nav("planner",{mode,date:today},false)}>Today</a></Button>
        {[{ target:previous, label:"Previous", icon:ChevronLeft },{ target:next, label:"Next", icon:ChevronRight }]
          .map(({target,label,icon:Icon})=>supportedDate(target)
            ? <Button key={label} size="icon" asChild><a {...nav("planner",{mode,date:target.toISODate()},false)}
              aria-label={label+" "+mode}><Icon size={18} aria-hidden="true"/></a></Button>
            : <Button key={label} size="icon" disabled aria-label={label+" "+mode}><Icon size={18} aria-hidden="true"/></Button>)}
      </div>
      <nav className={styles.modes} aria-label="Calendar views">
        {Object.entries(modes).map(([key,label])=><a key={key} {...nav("planner",{mode:key,date:iso},false)}
          aria-current={mode === key ? "page" : undefined}>{label}</a>)}
      </nav>
    </header>
    {mode === "month" && <MonthGrid date={date} today={today} settings={settings} tasksByDate={tasksByDate} nav={nav} selection={selection}/>}
    {mode === "week" && <WeekGrid date={date} today={today} settings={settings} tasksByDate={tasksByDate} nav={nav} selection={selection}/>}
    {mode === "day" && children}
  </section>;
}
