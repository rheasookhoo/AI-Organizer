"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BarChart3, Bell, BookOpen, CalendarDays, CalendarRange, Check, ChevronRight, CircleAlert, ClipboardCheck, Command, FolderKanban,
  Inbox as InboxIcon, LayoutDashboard, Layers3, ListTodo, Menu, Moon, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings2, Sparkles, Sun, Timer, X } from "lucide-react";
import { Button, Empty, Modal } from "./ui.js";
import { api, recordHref, useWorkspace, WorkspaceContext } from "./client.js";
import { Dashboard } from "./dashboard.js";
import { CaptureDialog, Inbox } from "./inbox.js";
import { TaskDialog, Tasks } from "./tasks.js";
import { CalendarPage, Planner } from "./planning.js";
import { Decisions, Projects } from "./records.js";
import { Focus, Notifications, Reports } from "./productivity.js";
import { CommandCentre } from "./command.js";
import { SettingsPage } from "./settings.js";

const groups = [
  { title:"Workspace", links:[
    ["dashboard","Dashboard",LayoutDashboard],["inbox","Smart Inbox",InboxIcon],["tasks","My Tasks",ListTodo],["projects","Projects",FolderKanban],
  ]},
  { title:"Plan & focus", links:[
    ["planner","Daily Planner",CalendarRange],["calendar","Calendar",CalendarDays],["focus","Focus Centre",Timer],
  ]},
  { title:"Knowledge & AI", links:[
    ["knowledge","Knowledge Base",BookOpen],["command","AI Command Centre",Sparkles],["decisions","Decision Tracker",ClipboardCheck],
  ]},
  { title:"Manage", links:[
    ["reports","Reports",BarChart3],["notifications","Notifications",Bell],["settings","Settings",Settings2],
  ]},
];
const all = groups.flatMap(group=>group.links);
const valid = new Set(all.map(([key])=>key));
const emptyRoute = { view:"dashboard" };

function fromLocation() {
  const params=Object.fromEntries(new URLSearchParams(window.location.search));
  return valid.has(params.view)?params:emptyRoute;
}
export default function Workspace() {
  const [data,setData]=useState(null);
  const [error,setError]=useState("");
  const [route,setRoute]=useState(emptyRoute);
  const [collapsed,setCollapsed]=useState(false);
  const [drawer,setDrawer]=useState(false);
  const [search,setSearch]=useState(false);
  const [captureDialog,setCaptureDialog]=useState(null);
  const [taskDialog,setTaskDialog]=useState(null);
  const [theme,setTheme]=useState("light");
  const [toasts,setToasts]=useState([]);
  const refreshSerial=useRef(0);
  const dialogSerial=useRef(0);
  const saveTheme=useRef(false);
  const notify=useCallback((message,tone="success")=>{
    const id=Date.now()+Math.random();
    setToasts(previous=>[...previous.slice(-3),{id,message,tone}]);
    window.setTimeout(()=>setToasts(previous=>previous.filter(item=>item.id!==id)),5000);
  },[]);
  const refresh=useCallback(async()=>{
    const serial=++refreshSerial.current;
    try {
      const result=await api("workspace");
      if(serial===refreshSerial.current) {
        setData(result);setError("");
        if(!saveTheme.current)setTheme(result.settings.theme);
      }
      return result;
    }catch(error){
      if(serial===refreshSerial.current)setError(error.message);
      throw error;
    }
  },[]);
  const act=useCallback(async(action,input,options={})=>{
    try {
      const result=await api(action,input);
      if(options.refresh!==false)await refresh().catch(()=>notify("The change was saved. The workspace could not refresh.","error"));
      if(options.success)notify(options.success);
      return result;
    } catch(error) {
      notify(error.message,"error");
      throw error;
    }
  },[refresh,notify]);
  useEffect(()=>{
    setRoute(fromLocation());
    setCollapsed(localStorage.getItem("organiser-sidebar")==="collapsed");
    const previous=localStorage.getItem("organiser-theme");
    if(previous){saveTheme.current=true;setTheme(previous);}
    refresh().catch(()=>{});
    const history=()=>{setRoute(fromLocation());setDrawer(false);setTaskDialog(null);};
    const keyboard=event=>{
      if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="k"){event.preventDefault();setSearch(value=>!value);}
      if(event.key==="Escape")setDrawer(false);
    };
    const interval=setInterval(()=>refresh().catch(()=>{}),60_000);
    window.addEventListener("popstate",history);
    window.addEventListener("keydown",keyboard);
    return ()=>{clearInterval(interval);window.removeEventListener("popstate",history);window.removeEventListener("keydown",keyboard);};
  },[refresh]);
  useEffect(()=>{
    const preference=window.matchMedia("(prefers-color-scheme: dark)");
    const apply=()=>{document.documentElement.dataset.theme=theme==="system"?(preference.matches?"dark":"light"):theme;};
    apply();preference.addEventListener("change",apply);
    return ()=>preference.removeEventListener("change",apply);
  },[theme]);
  useEffect(()=>{
    if(!data?.settings.browser_notifications||!("Notification" in window)||Notification.permission!=="granted")return;
    const seen=new Set(JSON.parse(localStorage.getItem("organiser-browser-seen")||"[]"));
    const next=data.notifications.filter(item=>!item.read_at&&!seen.has(item.id));
    if(next.length){new Notification("AI Organiser",{body:next.length===1?next[0].title+" · "+next[0].body:next.length+" unread workspace updates"});}
    next.forEach(item=>seen.add(item.id));localStorage.setItem("organiser-browser-seen",JSON.stringify([...seen].slice(-500)));
  },[data?.notifications,data?.settings.browser_notifications]);
  const persistTheme=next=>{saveTheme.current=true;localStorage.setItem("organiser-theme",next);setTheme(next);};
  const navigate=useCallback((view,query={})=>{
    if(!valid.has(view))return;
    const href=recordHref(view,query);
    if(href!==window.location.pathname+window.location.search)window.history.pushState({},"",href);
    const next={view,...query};
    setRoute(previous=>{
      if(previous.view!==next.view||previous.id!==next.id)window.requestAnimationFrame(()=>window.scrollTo({top:0,behavior:"instant"}));
      return next;
    });
    setDrawer(false);setTaskDialog(null);
  },[]);
  const nav=(view,query={})=>({href:recordHref(view,query),onClick:event=>{
    if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.defaultPrevented)return;
    event.preventDefault();navigate(view,query);
  }});
  const createTask=(task=null,options={})=>setTaskDialog({task,options,key:++dialogSerial.current});
  const createCapture=(kind="quick",project=null)=>setCaptureDialog({kind,project});
  const capture=()=>createCapture();
  function closeTask() {
    setTaskDialog(null);
    if(route.view==="tasks"&&route.id)navigate("tasks",{filter:route.filter});
  }
  const toggleSidebar=()=>{
    setCollapsed(previous=>{const next=!previous;localStorage.setItem("organiser-sidebar",next?"collapsed":"expanded");return next;});
  };
  const active=all.find(([key])=>key===route.view)||all[0];
  const unread=data?.notifications.filter(item=>!item.read_at).length||0;
  const pending=data?.notes.filter(note=>note.state!=="processed").length||0;
  const user=data?.settings.display_name||"Local workspace";
  const currentId=route.view==="tasks"?route.id:null;
  const selectedTask=data?.tasks.find(task=>task.id===(taskDialog?.task?.id||currentId));
  const taskOpen=taskDialog||selectedTask;
  const context={data,route,navigate,nav,notify,act,createTask,createCapture,capture,setTheme:persistTheme};

  return <WorkspaceContext.Provider value={context}>
    <div className={"app-shell "+(collapsed?"sidebar-collapsed":"")}>
      <a className="skip-link" href="#workspace-main">Skip to main content</a>
      {drawer&&<button className="drawer-scrim" aria-label="Close navigation" onClick={()=>setDrawer(false)}/>}
      <aside className={"sidebar "+(drawer?"drawer-open":"")}>
        <div className="sidebar-top">
          <a className="brand" {...nav("dashboard")} aria-label="AI Organiser Dashboard"><span className="brand-mark"><Layers3 size={21}/></span><span className="brand-text">AI Organiser<small>Personal workspace</small></span></a>
          <Button className="sidebar-close" variant="ghost" size="icon" aria-label="Close navigation" onClick={()=>setDrawer(false)}><X size={19}/></Button>
        </div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {groups.map(group=><div className="nav-group" key={group.title}><h2>{group.title}</h2>
            {group.links.map(([key,label,Icon])=><a className={"nav-link "+(key===route.view?"nav-current":"")} key={key} {...nav(key)}
              aria-current={key===route.view?"page":undefined} title={collapsed?label:undefined}>
              <Icon size={18}/><span>{label}</span>
              {key==="inbox"&&pending>0&&<b className="nav-count">{pending}</b>}
              {key==="notifications"&&unread>0&&<i className="nav-dot" aria-label={unread+" unread"}/>}
            </a>)}
          </div>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-status"><i/>{data?.database==="supabase"?"Supabase workspace":"Local workspace"}</div>
          <a className="workspace-person" {...nav("settings")}><span className="avatar">{user.trim().slice(0,1).toUpperCase()}</span>
            <span><strong>{user}</strong><small>Workspace settings</small></span><ChevronRight size={14}/></a>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-start">
            <Button className="mobile-menu" size="icon" variant="ghost" aria-label="Open navigation" aria-expanded={drawer} onClick={()=>setDrawer(true)}><Menu size={21}/></Button>
            <Button className="sidebar-toggle" size="icon" variant="ghost" onClick={toggleSidebar} aria-label={collapsed?"Expand sidebar":"Collapse sidebar"}>{collapsed?<PanelLeftOpen size={19}/>:<PanelLeftClose size={19}/>}</Button>
            <div className="breadcrumb"><span>Workspace</span><ChevronRight size={13}/><strong>{active[1]}</strong></div>
          </div>
          <div className="topbar-actions">
            <button className="global-search" onClick={()=>setSearch(true)} aria-label="Global search"><Search size={17}/><span>Search anything…</span><kbd>Ctrl K</kbd></button>
            <Button size="icon" variant="ghost" title="Toggle theme" aria-label="Toggle theme" onClick={()=>persistTheme(document.documentElement.dataset.theme==="dark"?"light":"dark")}>{theme==="dark"?<Sun size={19}/>:<Moon size={19}/>}</Button>
            <Button asChild variant="ghost" size="icon"><a className="header-bell" aria-label={"Notifications"+(unread?", "+unread+" unread":"")} {...nav("notifications")}><Bell size={19}/>{unread>0&&<i/>}</a></Button>
            <Button className="header-capture" variant="primary" onClick={capture} aria-label="Quick capture" disabled={!data}><Plus size={18}/><span>Quick capture</span></Button>
          </div>
        </header>
        <main id="workspace-main" className={"main-content view-"+route.view}>
          {error&&!data?<div className="panel"><Empty title="Workspace connection unavailable" icon={CircleAlert} action={<Button onClick={()=>refresh().catch(()=>{})}>Retry connection</Button>}>{error}</Empty></div>:
            !data?<DashboardSkeleton/>:<><ActiveView view={route.view}/>{currentId&&!selectedTask&&<div className="notice notice-warning">This task is no longer available. <Button size="sm" onClick={()=>navigate("tasks")}>Back to tasks</Button></div>}</>}
        </main>
      </div>
    </div>
    {data&&captureDialog&&<CaptureDialog initialKind={captureDialog.kind} initialProject={captureDialog.project} onClose={()=>setCaptureDialog(null)}/>}
    {data&&taskOpen&&<TaskDialog key={taskDialog?.key||selectedTask.id} task={taskDialog?taskDialog.task&&selectedTask:selectedTask} close={closeTask}
      initial={taskDialog?.options.initial} source={taskDialog?.options.source}/>}
    {search&&<SearchDialog close={()=>setSearch(false)}/>}
    <div className="toast-stack" aria-live="polite">{toasts.map(toast=><div className={"toast toast-"+toast.tone} key={toast.id}>
      {toast.tone==="error"?<CircleAlert size={18}/>:<Check size={18}/>}<span>{toast.message}</span>
      <Button size="icon" variant="ghost" aria-label="Dismiss message" onClick={()=>setToasts(previous=>previous.filter(item=>item.id!==toast.id))}><X size={16}/></Button>
    </div>)}</div>
  </WorkspaceContext.Provider>;
}

function ActiveView({view}) {
  switch(view) {
    case "inbox":return <Inbox key="inbox"/>;
    case "tasks":return <Tasks/>;
    case "projects":return <Projects/>;
    case "planner":return <Planner/>;
    case "calendar":return <CalendarPage/>;
    case "knowledge":return <Inbox knowledge key="knowledge"/>;
    case "command":return <CommandCentre/>;
    case "decisions":return <Decisions/>;
    case "focus":return <Focus/>;
    case "reports":return <Reports/>;
    case "notifications":return <Notifications/>;
    case "settings":return <SettingsPage/>;
    default:return <Dashboard/>;
  }
}

function DashboardSkeleton() {
  return <div className="loading-dashboard" aria-label="Loading workspace" aria-busy="true"><div className="skeleton skeleton-line"/>
    <div className="skeleton skeleton-banner"/><div className="metrics-grid">{[0,1,2,3].map(item=><div key={item} className="skeleton skeleton-tile"/>)}</div>
    <div className="dashboard-grid"><div className="skeleton skeleton-panel"/><div className="skeleton skeleton-panel"/></div>
  </div>;
}

function SearchDialog({ close }) {
  const {navigate}=useWorkspace();
  const [q,setQ]=useState("");
  const [results,setResults]=useState([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [selected,setSelected]=useState(0);
  useEffect(()=>{
    if(!q.trim()){setResults([]);setLoading(false);setError("");return;}
    let active=true;setLoading(true);
    const timer=setTimeout(()=>{
      api("search?q="+encodeURIComponent(q)).then(value=>{if(active){setResults(value);setSelected(0);setError("");}}).catch(error=>{if(active)setError(error.message);}).finally(()=>{if(active)setLoading(false);});
    },220);
    return ()=>{clearTimeout(timer);active=false;};
  },[q]);
  const go=item=>{if(item){navigate(item.view,{id:item.id});close();}};
  return <Modal open onClose={close} title="Search workspace" description="Find tasks, projects, notes, people, tags and conversations.">
    <label className="search-input search-modal-input"><Search size={19}/><input autoFocus value={q} maxLength={200} placeholder="Type to search…" aria-label="Search workspace records"
      onChange={event=>setQ(event.target.value)} onKeyDown={event=>{
        if(event.key==="Enter"&&!loading){event.preventDefault();go(results[selected]);}
        if(event.key==="ArrowDown"){event.preventDefault();setSelected(value=>Math.min(value+1,Math.max(0,results.length-1)));}
        if(event.key==="ArrowUp"){event.preventDefault();setSelected(value=>Math.max(0,value-1));}
      }}/></label>
    {error?<div className="notice notice-warning">{error}</div>:loading?<div className="skeleton skeleton-line"/>:
      q.trim()&&!results.length?<Empty title="No matching records" icon={Search}/>:<div className="search-results">
        {results.map((item,index)=><button key={item.view+item.id} className={"search-result "+(selected===index?"selected-row":"")} onClick={()=>go(item)} onPointerEnter={()=>setSelected(index)}>
          <span className="row-main"><strong>{item.title}</strong><span>{item.detail}</span></span>
          <small>{all.find(([key])=>key===item.view)?.[1]}</small><ChevronRight size={16}/></button>)}
      </div>}
  </Modal>;
}
