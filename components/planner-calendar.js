"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { dateLabel } from "@/lib/domain";
import { Button } from "./ui.js";

const fullDate = { weekday:"long", day:"numeric", month:"long", year:"numeric" };
export const monthKey = date => date.toISODate().slice(0,7);
export const supportedDate = date => date.year >= 1 && date.year <= 9999;

const dateMoves = { ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7 };

export function PlannerCalendar({ month, today, settings, tasksByDate, nav }) {
  const [focused,setFocused] = useState(null);
  const key = monthKey(month);
  const start = month.startOf("week");
  const weekCount = Math.ceil((month.weekday - 1 + month.daysInMonth) / 7);
  const tabDate = focused?.month === key ? focused.date : today.startsWith(key) ? today : month.toISODate();
  const previous = month.minus({months:1});
  const next = month.plus({months:1});

  function moveFocus(event, index) {
    if (!Object.hasOwn(dateMoves,event.key) && !["Home","End"].includes(event.key)) return;
    event.preventDefault();
    const firstColumn = index - index % 7;
    const target = event.key === "Home" ? firstColumn : event.key === "End" ? firstColumn + 6 : index + dateMoves[event.key];
    event.currentTarget.closest("table").querySelector(`[data-day-index="${target}"]`)?.focus();
  }

  return <section className="panel planner-calendar" aria-labelledby="planner-month">
    <header className="calendar-head">
      <h2 id="planner-month" aria-live="polite">{dateLabel(month.toISODate(),settings,{ month:"long",year:"numeric" })}</h2>
      <div className="calendar-controls">
        <Button asChild><a {...nav("planner",{date:today})}>Today</a></Button>
        {supportedDate(previous) ? <Button size="icon" asChild><a {...nav("planner",{month:monthKey(previous)},false)} aria-label="Previous month">
          <ChevronLeft size={19} aria-hidden="true"/>
        </a></Button> : <Button size="icon" aria-label="Previous month" disabled><ChevronLeft size={19}/></Button>}
        {supportedDate(next) ? <Button size="icon" asChild><a {...nav("planner",{month:monthKey(next)},false)} aria-label="Next month">
          <ChevronRight size={19} aria-hidden="true"/>
        </a></Button> : <Button size="icon" aria-label="Next month" disabled><ChevronRight size={19}/></Button>}
      </div>
    </header>
    <table className="calendar-grid" aria-labelledby="planner-month">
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
          const items = tasksByDate.get(iso) || [];
          const done = items.filter(task=>task.status === "completed").length;
          const open = items.length - done;
          const count = items.length ? `${open} open, ${done} completed` : "No action items";
          return <td key={iso}>
            <a {...nav("planner",{date:iso})} className="calendar-day" data-day-index={index}
              data-outside={date.month !== month.month} aria-current={iso === today ? "date" : undefined}
              aria-label={`${dateLabel(iso,settings,fullDate)}. ${count}.`} tabIndex={iso === tabDate ? 0 : -1}
              onFocus={()=>setFocused({month:key,date:iso})} onKeyDown={event=>moveFocus(event,index)}>
              <time dateTime={iso}>{date.day}</time>
              {items.length > 0 && <span className="calendar-count" data-complete={open === 0} aria-hidden="true">
                {items.length > 99 ? "99+" : items.length}
              </span>}
            </a>
          </td>;
        })}
      </tr>)}</tbody>
    </table>
  </section>;
}
