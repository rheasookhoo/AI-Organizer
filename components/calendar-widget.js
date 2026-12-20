"use client";

import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import luxonPlugin from "@fullcalendar/luxon3";

const colours = {
  work:"var(--accent)",focus:"var(--primary)",personal:"var(--calendar-secondary)",
  break:"var(--calendar-secondary)",buffer:"var(--calendar-secondary)",
};

export default function CalendarWidget({ tasks=[], events=[], focus=[], zone, day, locale="en-ZA", onTask, onEvent, onSelect, onMove }) {
  const items = [
    ...tasks.filter(task=>task.due_date&&task.status!=="archived").map(task=>({
      id:"deadline-"+task.id,title:task.title,start:task.due_date,allDay:true,editable:false,
      color:task.status==="completed"?"var(--calendar-secondary)":"var(--primary)",extendedProps:{record:task,deadline:true},
    })),
    ...events.map(event=>({id:event.id,title:event.title,start:event.start_at,end:event.end_at,color:colours[event.kind],
      editable:Boolean(onMove),extendedProps:{record:event}})),
    ...focus.filter(item=>item.mode!=="break").map(item=>({id:"focus-"+item.id,
      title:"Focus · "+(tasks.find(task=>task.id===item.task_id)?.title||"Session"),start:item.started_at,end:item.ended_at,
      color:colours.focus,editable:false,extendedProps:{history:true}})),
  ];
  const narrow = typeof window!=="undefined" && window.innerWidth<640;
  return <FullCalendar plugins={[dayGridPlugin,timeGridPlugin,interactionPlugin,luxonPlugin]}
    timeZone={zone} locale={locale} initialView="dayGridMonth" initialDate={day} height="auto" firstDay={1}
    dayMaxEvents={3} nowIndicator editable={Boolean(onMove)} selectable={Boolean(onSelect)}
    selectMirror headerToolbar={narrow?{start:"prev,next",center:"title",end:"dayGridMonth,timeGridWeek,timeGridDay"}:
      {start:"prev,next today",center:"title",end:"dayGridMonth,timeGridWeek,timeGridDay"}}
    buttonText={{today:"Today",month:"Month",week:"Week",day:"Day"}} allDayText="Deadlines"
    select={info=>onSelect?.(info)} events={items} eventTextColor="var(--on-primary)"
    eventClick={({event})=>{
      if(event.extendedProps.deadline)onTask?.(event.extendedProps.record);
      else if(!event.extendedProps.history)onEvent?.(event.extendedProps.record);
    }}
    eventDrop={info=>onMove?.(info)} eventResize={info=>onMove?.(info)}/>;
}
