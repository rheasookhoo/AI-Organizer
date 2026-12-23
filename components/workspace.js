"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, CalendarDays, ChartNoAxesColumn, Check, ChevronRight, CircleAlert, Ellipsis, ListTodo, MessageCircle, NotebookPen, UserRound, X } from "lucide-react";
import { dateLabel, localDate } from "@/lib/domain";
import { api, recordHref } from "./client.js";
import { DailyPlanner } from "./daily-planner.js";
import { Notes } from "./inbox.js";
import { NotesChat } from "./notes-chat.js";
import { Reminders, WeeklyRecap } from "./productivity.js";
import { TaskDialog, Tasks } from "./tasks.js";
import { Button, Empty, Modal } from "./ui.js";

const navigation = [
  { label:"Workspace", links:[
    { key:"notes", label:"Notes", short:"Notes", icon:NotebookPen },
    { key:"tasks", label:"Action items", short:"Actions", icon:ListTodo },
    { key:"ask", label:"Ask your workspace", short:"Ask", icon:MessageCircle },
  ] },
  { label:"Planning", links:[
    { key:"planner", label:"Daily planner", short:"Planner", icon:CalendarDays },
    { key:"reports", label:"Weekly recap", icon:ChartNoAxesColumn },
    { key:"reminders", label:"Reminders", icon:Bell },
  ] },
];
const destinations = navigation.flatMap(group => group.links);
const views = new Set(destinations.map(link => link.key));
const tabs = destinations.filter(link=>link.short);
const extraViews = destinations.filter(link=>!link.short);

function MobileNavigation({ view, nav, reminderCount }) {
  const [open,setOpen] = useState(false);
  const extraActive = extraViews.some(link => link.key === view);
  const close = () => setOpen(false);

  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 760px)");
    const closeOnResize = event => { if (!event.matches) setOpen(false); };
    const closeOnHistory = () => setOpen(false);
    narrow.addEventListener("change",closeOnResize);
    window.addEventListener("popstate",closeOnHistory);
    return () => {
      narrow.removeEventListener("change",closeOnResize);
      window.removeEventListener("popstate",closeOnHistory);
    };
  },[]);

  return <nav className="mobile-tabs" aria-label="Main navigation">
    {tabs.map(({key,label,short,icon:Icon}) => <a key={key} className="mobile-tab" {...nav(key)}
      aria-label={label} aria-current={view === key ? "page" : undefined}>
      <span className="mobile-tab-icon"><Icon size={20} aria-hidden="true"/></span><span>{short}</span>
    </a>)}
    <Modal open={open} onClose={close} onOpen={()=>setOpen(true)} title="More" trigger={
      <button type="button" className="mobile-tab" aria-current={extraActive ? "page" : undefined}>
        <span className="mobile-tab-icon"><Ellipsis size={22} aria-hidden="true"/>
          {reminderCount > 0 && <span className="mobile-tab-dot" aria-hidden="true"/>}
        </span><span>More</span>
      </button>
    }>
      <ul className="more-links" aria-label="More destinations">
        {extraViews.map(({key,label,icon:Icon}) => {
          const link = nav(key);
          return <li key={key}><a href={link.href} aria-current={view === key ? "page" : undefined} onClick={event=>{
            link.onClick(event);
            if (event.defaultPrevented) close();
          }}><Icon size={21} aria-hidden="true"/><span>{label}</span>
            {key === "reminders" && reminderCount > 0 && <small aria-label={reminderCount+" active reminders"}>{reminderCount}</small>}
            <ChevronRight size={16} aria-hidden="true"/>
          </a></li>;
        })}
      </ul>
    </Modal>
  </nav>;
}

function getRoute() {
  const query = new URLSearchParams(window.location.search);
  const view = query.get("view");
  return {
    view:views.has(view) ? view : "notes",
    id:views.has(view) || ["inbox","knowledge"].includes(view) ? query.get("id") : null,
    filter:query.get("filter"),
    date:view === "planner" ? query.get("date") : null,
    month:view === "planner" ? query.get("month") : null,
    mode:view === "planner" ? query.get("mode") : null,
  };
}

export default function Workspace() {
  const [route,setRoute] = useState({ view:"notes" });
  const [data,setData] = useState(null);
  const [error,setError] = useState("");
  const [message,setMessage] = useState(null);
  const [newTask,setNewTask] = useState(null);
  const [newChat,setNewChat] = useState(null);
  const [draft,setDraft] = useState({ mode:"note" });
  const main = useRef(null);
  const latestRead = useRef(0);
  const dismissTimer = useRef(null);

  const notify = useCallback((text, error = false) => {
    clearTimeout(dismissTimer.current);
    setMessage({ text, error });
    dismissTimer.current = setTimeout(() => setMessage(null), error ? 8500 : 4000);
  }, []);

  const refresh = useCallback(async () => {
    const read = ++latestRead.current;
    try {
      const result = await api("workspace");
      if (read === latestRead.current) { setData(result); setError(""); }
    } catch (failure) {
      if (read === latestRead.current) setError(failure.message);
      throw failure;
    }
  }, []);

  const act = useCallback(async (action, input, success) => {
    try {
      const result = await api(action,input);
      await refresh().then(() => {
        if (success) notify(success);
      }, () => notify("Saved. Refresh the page to see the change.",true));
      return result;
    } catch (failure) {
      notify(failure.message,true);
      throw failure;
    }
  }, [notify,refresh]);

  useEffect(() => {
    const syncRoute = () => { setRoute(getRoute()); setNewTask(null); setNewChat(null); };
    syncRoute();
    refresh().catch(() => {});
    const onVisible = () => { if (document.visibilityState === "visible") refresh().catch(() => {}); };
    window.addEventListener("popstate",syncRoute);
    document.addEventListener("visibilitychange",onVisible);
    return () => {
      window.removeEventListener("popstate",syncRoute);
      document.removeEventListener("visibilitychange",onVisible);
      clearTimeout(dismissTimer.current);
    };
  }, [refresh]);

  const day = data?.day;
  const timezone = data?.settings.timezone;
  useEffect(() => {
    if (!day) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && localDate(timezone) !== day) refresh().catch(() => {});
    },30000);
    return () => clearInterval(timer);
  },[day,timezone,refresh]);

  function navigate(view, query = {}, scroll = true) {
    const href = recordHref(view,query);
    if (href !== window.location.pathname + window.location.search) window.history.pushState({}, "", href);
    setRoute({view,...query});
    setNewTask(null);
    setNewChat(null);
    if (scroll) {
      const position = { top:0, left:0, behavior:"instant" };
      main.current?.scrollTo(position);
      window.scrollTo(position);
    }
  }

  function startChat(turn, conversations) {
    navigate("ask",{ id:turn.id },false);
    setNewChat({ messages:turn.messages,conversations:[{ id:turn.id,title:turn.title },...conversations].slice(0,40) });
  }

  const nav = (view, query, scroll) => ({
    href:recordHref(view,query),
    onClick:event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
      event.preventDefault();
      navigate(view,query,scroll);
    },
  });

  const taskView = ["tasks","planner","reports","reminders"].includes(route.view);
  const selected = taskView && route.id ? data?.tasks.find(task => task.id === route.id) : null;
  const query = { filter:route.filter, date:route.date, month:route.month, mode:route.mode };
  const reminderCount = data?.reminders?.length || 0;
  const title = destinations.find(link=>link.key === route.view)?.label || "Organiser";

  return <div className="workspace-shell">
    <a className="skip-link" href="#main">Skip to main content</a>
    <header className="workspace-sidebar">
      <div className="workspace-identity">
        <a className="brand" aria-label="AI Organiser" {...nav("notes")}><span className="brand-mark" aria-hidden="true"/>Organiser</a>
        {data?.shared ? <p className="workspace-owner">Shared workspace · Anyone can edit</p>
          : data?.attribution && <div className="workspace-owner"><UserRound size={14}/><span>{data.attribution.owner} · Workspace owner</span></div>}
      </div>
      <nav className="primary-nav" aria-label="Main navigation">
        {navigation.map(group => <div className="nav-group" key={group.label}>
          <h2>{group.label}</h2>
          {group.links.map(({key,label,icon:Icon}) => <a key={key} {...nav(key)} aria-current={route.view === key ? "page" : undefined}>
            <Icon size={18}/><span>{label}</span>
            {key === "reminders" && reminderCount > 0 && <span className="reminder-count">{reminderCount}</span>}
          </a>)}
        </div>)}
      </nav>
      {day && <div className="sidebar-date">
        <CalendarDays size={17}/><time dateTime={day}>{dateLabel(day,data.settings,{ weekday:"long", day:"numeric", month:"short" })}</time>
      </div>}
    </header>
    <main id="main" className="main-content" aria-labelledby="workspace-view-title" tabIndex={-1} ref={main}>
      <h1 id="workspace-view-title" className="sr-only">{title}</h1>
      <div className="view-content" key={route.view}>
        {data && route.view === "notes" && <Notes data={data} noteId={route.id} draft={draft} setDraft={setDraft}
          act={act} navigate={navigate} nav={nav} addAction={source => setNewTask({ source })} notify={notify}/>}
        {data && route.view === "tasks" && <Tasks data={data} route={route} act={act} navigate={navigate} nav={nav} addAction={() => setNewTask({})}/>}
        {data && route.view === "planner" && <DailyPlanner data={data} route={route} act={act} nav={nav}
          addAction={dueDate=>setNewTask({dueDate})}/>}
        {data && route.view === "ask" && <NotesChat key={route.id || "new"} id={route.id} data={data} nav={nav}
          initialThread={newChat} startChat={startChat}/>}
        {data && route.view === "reports" && <WeeklyRecap data={data} nav={nav}/>}
        {data && route.view === "reminders" && <Reminders data={data} act={act} nav={nav}/>}
        {!data && (error ? <div className="panel"><Empty title="Could not load your workspace" icon={CircleAlert}
              action={<Button onClick={() => refresh().catch(() => {})}>Try again</Button>}>{error}</Empty></div>
            : <div className="skeleton" role="status" aria-label="Loading workspace"/>)}
        {taskView && route.id && data && !selected &&
          <div className="notice">This action item is no longer available. <a {...nav(route.view,query)}>Close</a></div>}
      </div>
    </main>
    <MobileNavigation view={route.view} nav={nav} reminderCount={reminderCount}/>
    {data && (selected || newTask) && <TaskDialog key={selected?.id || "new"} task={selected} source={newTask?.source} dueDate={newTask?.dueDate} data={data}
      act={act} nav={nav} close={() => { if (selected) navigate(route.view,query,false); else setNewTask(null); }}/>}
    {message && <div className="toast" data-error={message.error} role={message.error ? "alert" : "status"}>
      {message.error ? <CircleAlert size={18}/> : <Check size={18}/>}<span>{message.text}</span>
      <Button variant="ghost" size="icon" aria-label="Dismiss message" onClick={() => setMessage(null)}><X size={17}/></Button>
    </div>}
  </div>;
}
