"use client";

import { useState } from "react";
import { Database, Download, History, Settings2, Sparkles, Upload } from "lucide-react";
import { Badge, Button, Empty, Field, PageHead, Panel } from "./ui.js";
import { api, download, useWorkspace } from "./client.js";
import { dateLabel, weekdays } from "@/lib/domain";

export function SettingsPage() {
  const {data,act,notify,setTheme,navigate}=useWorkspace();
  const [form,setForm]=useState(data.settings);
  const [checking,setChecking]=useState(false);
  const [ai,setAi]=useState(null);
  const [busy,setBusy]=useState("");
  const [file,setFile]=useState(null);
  const [confirm,setConfirm]=useState("");
  const set=(key,value)=>setForm(previous=>({...previous,[key]:value}));
  const modelCheck=async()=>{
    setChecking(true);
    try{setAi(await act("verify-ai",{},{refresh:false,success:"OpenRouter connection verified"}));}
    catch{setAi(null);}finally{setChecking(false);}
  };
  const numeric=(key,label,min,max)=><Field label={label}><input type="number" required min={min} max={max} value={form[key]} onChange={event=>set(key,Number(event.target.value))}/></Field>;
  const clock=(key,label)=><Field label={label}><input type="time" required value={form[key]} onChange={event=>set(key,event.target.value)}/></Field>;
  async function save(event) {
    event.preventDefault();setBusy("save");
    try {
      if(form.browser_notifications && "Notification" in window && Notification.permission==="default"){
        const permission=await Notification.requestPermission();
        if(permission!=="granted"){set("browser_notifications",false);await act("settings",{...form,browser_notifications:false},{success:"Preferences saved"});return;}
      }
      if(form.browser_notifications&&(!("Notification" in window)||Notification.permission!=="granted")){
        notify("Browser notification permission is unavailable. In-app notifications are available.","error");
        set("browser_notifications",false);await act("settings",{...form,browser_notifications:false},{success:"Preferences saved"});return;
      }
      await act("settings",form,{success:"Preferences saved"});setTheme(form.theme);
    }catch{}finally{setBusy("");}
  }
  async function backup() {
    setBusy("backup");
    try{const value=await api("backup");download("ai-organiser-"+data.day+".json",JSON.stringify(value,null,2),"application/json");notify("Backup exported");}
    catch(error){notify(error.message,"error");}finally{setBusy("");}
  }
  async function restore() {
    if(!file||!window.confirm("Replace the workspace with this backup? Existing attachments will be removed."))return;
    if(file.size>19*1024*1024){notify("The backup exceeds 19 MiB.","error");return;}
    setBusy("restore");
    try{const value=await act("restore",{confirmed:true,backup:JSON.parse(await file.text())},{success:"Backup restored"});
      if(!value.cleanup)notify("Data restored. Some prior attachment files still need cleanup.");
      setFile(null);
    }catch(error){if(error instanceof SyntaxError)notify("The selected backup is not valid JSON.","error");}finally{setBusy("");}
  }
  async function clear() {
    if(confirm!=="DELETE"||!window.confirm("Permanently delete all Organiser records and their originals?"))return;
    setBusy("clear");
    try {const value=await act("clear",{confirmed:true},{success:"Workspace data deleted"});if(!value.cleanup)notify("Some original files still need cleanup.");setConfirm("");}
    catch{}finally{setBusy("");}
  }
  return <>
    <PageHead title="Settings" description="Manage your preferences, connections and workspace data."/>
    <form onSubmit={save} className="settings-grid">
      <Panel title="Profile & appearance" icon={Settings2}>
        <div className="form-grid record-body">
          <Field label="Display name"><input value={form.display_name} required maxLength={40} onChange={event=>set("display_name",event.target.value)}/></Field>
          <Field label="Theme"><select value={form.theme} onChange={event=>{set("theme",event.target.value);setTheme(event.target.value);}}><option value="light">Light</option><option value="dark">Dark</option><option value="system">System</option></select></Field>
          <Field label="Timezone" hint="Use an IANA timezone name."><input required list="timezones" value={form.timezone} onChange={event=>set("timezone",event.target.value)}/>
            <datalist id="timezones">{["Africa/Johannesburg","UTC","Europe/London","Europe/Paris","America/New_York","America/Los_Angeles","Asia/Dubai","Asia/Kolkata","Australia/Sydney"].map(zone=><option key={zone} value={zone}/>)}</datalist></Field>
          <Field label="Date formatting"><select value={form.locale} onChange={event=>set("locale",event.target.value)}><option value="en-ZA">South Africa</option><option value="en-GB">United Kingdom</option><option value="en-US">United States</option></select></Field>
          <label className="check-label field-wide"><input type="checkbox" checked={form.browser_notifications} onChange={event=>set("browser_notifications",event.target.checked)}/> Browser notifications while the app is open</label>
        </div>
      </Panel>
      <Panel title="Working hours & focus" icon={Settings2}>
        <div className="form-grid record-body">
          <div className="field field-wide"><span>Working days</span><div className="chips">{weekdays.map((name,index)=>
            <label className="check-label" key={name}><input type="checkbox" checked={form.workdays.includes(index+1)} onChange={event=>set("workdays",event.target.checked?[...form.workdays,index+1]:form.workdays.filter(day=>day!==index+1))}/>{name}</label>)}</div></div>
          {clock("work_start","Working day starts")}{clock("work_end","Working day ends")}{clock("lunch_at","Lunch time")}
          {numeric("lunch_minutes","Lunch length (minutes)",0,120)}{numeric("buffer_minutes","Buffer (minutes)",0,60)}
          {numeric("capacity","Daily workload (minutes)",15,1440)}{clock("focus_period","Preferred focus start")}
          <Field label="Planning preference"><select value={form.planning_method} onChange={event=>set("planning_method",event.target.value)}><option value="priority">Prioritise important tasks</option><option value="shortest">Fit shorter tasks first</option></select></Field>
          {numeric("focus_minutes","Focus timer (minutes)",1,180)}{numeric("break_minutes","Break timer (minutes)",1,120)}
        </div>
      </Panel>
      <Panel title="Database & AI connections" icon={Database}>
        <div className="record-body form-stack">
          <div className="simple-row"><span>Database</span><Badge tone="teal">{data.database==="supabase"?"Supabase connected":"Local PostgreSQL connected"}</Badge></div>
          <div className="simple-row"><span>OpenRouter</span><Badge tone={ai?"teal":data.ai?"blue":"amber"}>{ai?"Verified":data.ai?"Key configured":"No key configured"}</Badge></div>
          <div className="form-grid">
            <Field label="Text model" hint="Optional model ID. The server can select a free model when left blank."><input value={form.text_model} placeholder="Use server default or a listed free model" onChange={event=>set("text_model",event.target.value)}/></Field>
            <Field label="Transcription model" hint="Choose an OpenRouter speech-to-text model."><input value={form.audio_model} placeholder="Use server default if configured" onChange={event=>set("audio_model",event.target.value)}/></Field>
          </div>
          <label className="check-label"><input type="checkbox" checked={form.automatic_ai} onChange={event=>set("automatic_ai",event.target.checked)}/> Request an AI briefing automatically when opening the dashboard each day</label>
          <p className="muted">AI requests send selected notes, audio or workspace context to OpenRouter. The API key is loaded from the server’s .env.local file.</p>
          {ai&&<div className="notice"><Sparkles size={17}/><div>{ai.text_model} · {ai.structured?"Structured output supported":"Validated JSON"}
            {ai.fallback_model&&<div>Fallback · {ai.fallback_model}</div>}{ai.audio_model&&<div>Transcription · {ai.audio_model}</div>}</div></div>}
          <Button onClick={modelCheck} busy={checking}>Verify saved connection</Button>
        </div>
      </Panel>
      <div className="settings-save"><Button type="submit" variant="primary" busy={busy==="save"}>Save preferences</Button></div>
    </form>
    <div className="dashboard-grid">
      <Panel title="Backup & restore" icon={Database}>
        <div className="record-body form-stack"><p>Export records and captured text in a versioned JSON backup. Original uploaded files and audio recordings are excluded.</p>
          <div className="page-actions"><Button onClick={backup} busy={busy==="backup"}><Download size={16}/> Export backup</Button>
            <Button onClick={()=>navigate("command")}><History size={16}/> Manage conversations</Button></div>
          <Field label="Restore a backup"><input type="file" accept=".json,application/json" onChange={event=>setFile(event.target.files[0]||null)}/></Field>
          <Button onClick={restore} busy={busy==="restore"} disabled={!file}><Upload size={16}/> Replace from backup</Button>
          <details className="details"><summary>Delete all workspace data</summary><div className="details-body form-stack">
            <Field label="Type DELETE to confirm"><input value={confirm} onChange={event=>setConfirm(event.target.value)}/></Field>
            <Button variant="danger" disabled={confirm!=="DELETE"} busy={busy==="clear"} onClick={clear}>Delete workspace records</Button>
          </div></details>
        </div>
      </Panel>
      <Panel title="Recent activity" icon={History}>
        {data.activity.length?<div className="dashboard-list">{data.activity.slice(0,12).map(item=><div className="dashboard-note" key={item.id}>
          <span className="row-main"><strong>{item.after_value?.title||item.before_value?.title||item.after_value?.name||item.record_type}</strong><span>{item.action.replaceAll("_"," ")} · {dateLabel(item.created_at,data.settings)}</span></span>
          {item.initiator==="ai"&&!item.undone_at&&["tasks","decisions","calendar_events"].includes(item.record_type)&&<Button size="sm"
            onClick={()=>{if(window.confirm("Undo this approved change?"))act("undo",{id:item.id},{success:"Change reversed"}).catch(()=>{});}}>Undo</Button>}
        </div>)}</div>:<Empty title="No activity recorded yet" icon={History}/>}
      </Panel>
    </div>
  </>;
}
