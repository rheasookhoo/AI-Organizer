"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CircleAlert, Layers3, ListTodo, NotebookPen, X } from "lucide-react";
import { api, recordHref } from "./client.js";
import { Notes } from "./inbox.js";
import { TaskDialog, Tasks } from "./tasks.js";
import { Button, Empty } from "./ui.js";

const tabs = [
  { key:"notes", label:"Notes", icon:NotebookPen },
  { key:"tasks", label:"Action items", icon:ListTodo },
];

function getRoute() {
  const query = new URLSearchParams(window.location.search);
  const view = query.get("view");
  return {
    view:view === "tasks" ? "tasks" : "notes",
    id:["tasks","notes","inbox","knowledge"].includes(view) ? query.get("id") : null,
    filter:query.get("filter"),
  };
}

export default function Workspace() {
  const [route,setRoute] = useState({ view:"notes" });
  const [data,setData] = useState(null);
  const [error,setError] = useState("");
  const [message,setMessage] = useState(null);
  const [newTask,setNewTask] = useState(null);
  const [draft,setDraft] = useState({ title:"", content:"" });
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
    const syncRoute = () => { setRoute(getRoute()); setNewTask(null); };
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

  function navigate(view, query = {}, scroll = true) {
    const href = recordHref(view,query);
    if (href !== window.location.pathname + window.location.search) window.history.pushState({}, "", href);
    setRoute({view,...query});
    setNewTask(null);
    if (scroll) window.scrollTo(0,0);
  }

  const nav = (view, query, scroll) => ({
    href:recordHref(view,query),
    onClick:event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
      event.preventDefault();
      navigate(view,query,scroll);
    },
  });

  const selected = route.view === "tasks" && route.id ? data?.tasks.find(task => task.id === route.id) : null;

  return <>
    <a className="skip-link" href="#main">Skip to main content</a>
    <header className="topbar">
      <div className="topbar-inner">
        <a className="brand" {...nav("notes")}><span className="brand-mark"><Layers3 size={20}/></span>AI Organiser</a>
        <nav className="primary-nav" aria-label="Main navigation">
          {tabs.map(({key,label,icon:Icon}) => <a key={key} {...nav(key)} aria-current={route.view === key ? "page" : undefined}><Icon size={16}/>{label}</a>)}
        </nav>
      </div>
    </header>
    <main id="main" className="main-content">
      {data ? route.view === "notes"
        ? <Notes data={data} noteId={route.id} draft={draft} setDraft={setDraft} act={act} navigate={navigate} nav={nav}
            addAction={source => setNewTask({ source })} notify={notify}/>
        : <Tasks data={data} route={route} act={act} navigate={navigate} nav={nav} addAction={() => setNewTask({})}/>
        : error ? <div className="panel"><Empty title="Could not load your workspace" icon={CircleAlert}
            action={<Button onClick={() => refresh().catch(() => {})}>Try again</Button>}>{error}</Empty></div>
          : <div className="skeleton" role="status" aria-label="Loading workspace"/>}
      {route.view === "tasks" && route.id && data && !selected &&
        <div className="notice">This action item is no longer available. <a {...nav("tasks")}>Back to action items</a></div>}
    </main>
    {data && (selected || newTask) && <TaskDialog key={selected?.id || "new"} task={selected} source={newTask?.source} data={data}
      act={act} nav={nav} close={() => { if (selected) navigate("tasks",{ filter:route.filter },false); else setNewTask(null); }}/>}
    {message && <div className="toast" role={message.error ? "alert" : "status"}>
      {message.error ? <CircleAlert size={18}/> : <Check size={18}/>}<span>{message.text}</span>
      <Button variant="ghost" size="icon" aria-label="Dismiss message" onClick={() => setMessage(null)}><X size={17}/></Button>
    </div>}
  </>;
}
