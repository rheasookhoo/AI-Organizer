"use client";

import { useEffect, useRef, useState } from "react";
import { BookOpen, Check, ChevronRight, FileText, Lightbulb, Mic, Pause, Pin, Play, Plus, Search, Sparkles, Square, Upload, X } from "lucide-react";
import { Badge, Button, Empty, Field, Modal, PageHead, Panel } from "./ui.js";
import { api, download, listString, splitList, useWorkspace } from "./client.js";
import { cleanTask, TaskFields } from "./tasks.js";
import { dateLabel } from "@/lib/domain";

const names = { note:"Pasted note", brainstorm:"Brain dump", quick:"Quick capture", document:"Document", audio:"Voice" };
const stateLabels = { captured:"Captured", review:"In review", processed:"Processed" };

export function CaptureDialog({ initialKind = "quick", initialProject, onClose }) {
  const { act, navigate, data, notify } = useWorkspace();
  const [kind,setKind] = useState(initialKind);
  const [title,setTitle] = useState("");
  const [content,setContent] = useState("");
  const [original,setOriginal] = useState("");
  const [project,setProject] = useState(initialProject || "");
  const [file,setFile] = useState(null);
  const [audioUrl,setAudioUrl] = useState("");
  const [busy,setBusy] = useState("");
  const [recording,setRecording] = useState("idle");
  const media = useRef(null);
  const stream = useRef(null);
  const alive = useRef(false);
  const parts = useRef([]);
  useEffect(()=>{alive.current=true;return ()=>{
    alive.current=false;
    if(media.current&&media.current.state!=="inactive")media.current.stop();
    stream.current?.getTracks().forEach(track=>track.stop());
  };},[]);
  useEffect(()=>{
    if (kind!=="audio"||!file) { setAudioUrl("");return; }
    const url = URL.createObjectURL(file);setAudioUrl(url);
    return ()=>URL.revokeObjectURL(url);
  },[kind,file]);

  function switchKind(next) {
    if (recording !== "idle") return;
    setKind(next);setFile(null);setOriginal("");
  }

  async function microphone() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      notify("Microphone recording is unavailable here. Upload audio or paste a transcript.","error");return;
    }
    setRecording("permission");
    try {
      const capture = await navigator.mediaDevices.getUserMedia({audio:true});
      if (!alive.current) {capture.getTracks().forEach(track=>track.stop());return;}
      stream.current = capture;
      const mime = ["audio/webm;codecs=opus","audio/ogg;codecs=opus","audio/mp4"].find(type=>MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(capture,mime?{mimeType:mime}:undefined);
      parts.current=[];
      recorder.ondataavailable = event => {
        if (event.data.size) parts.current.push(event.data);
        const bytes = parts.current.reduce((sum,part)=>sum+part.size,0);
        if (bytes>8*1024*1024 && recorder.state!=="inactive") recorder.stop();
      };
      recorder.onstop = ()=>{
        const type = recorder.mimeType || "audio/webm";
        const extension = type.includes("ogg")?"ogg":type.includes("mp4")?"m4a":"webm";
        const recordingFile = new File(parts.current,"voice-note."+extension,{type});
        capture.getTracks().forEach(track=>track.stop());
        if (!alive.current) return;
        if (recordingFile.size<=8*1024*1024 && recordingFile.size) {
          setFile(recordingFile);setOriginal("");setTitle(value=>value||"Voice note");
        } else notify("The recording was empty or exceeded 8 MiB. Try a shorter recording.","error");
        setRecording("idle");
      };
      media.current=recorder;recorder.start(700);setRecording("recording");
    } catch (error) {
      stream.current?.getTracks().forEach(track=>track.stop());setRecording("idle");
      notify(error.name==="NotAllowedError"?"Microphone access was denied. Allow it in your browser or upload audio.":"The microphone is unavailable. Upload audio or paste a transcript.","error");
    }
  }

  async function preview(action) {
    if(!file)return;
    const payload = new FormData();payload.set("file",file);
    setBusy(action);
    try {
      const result = await act(action,payload,{refresh:false});
      setContent(result.content);setOriginal(result.content);
      if(result.truncated)notify("Extraction reached a preview limit. The original file remains available after saving.");
    } catch {} finally {setBusy("");}
  }

  async function save(event) {
    event.preventDefault();setBusy("save");
    try {
      const note = { title:title.trim() || content.trim().split(/\n/)[0]?.slice(0,100) || "Captured note", kind, content, project_id:project||null };
      let saved;
      if(file && ["document","audio"].includes(kind)) {
        const payload = new FormData();payload.set("file",file);payload.set("data",JSON.stringify(note));payload.set("original",original||content);
        saved = await act("upload-note",payload,{success:"Saved to Smart Inbox"});
      } else saved = await act("note",{data:note},{success:"Saved to Smart Inbox"});
      onClose();
      navigate("inbox",{id:saved.id});
    } catch {} finally {setBusy("");}
  }

  return <Modal open onClose={onClose} title={initialKind==="quick"?"Quick capture":"Capture information"} description="Save to your inbox and process when you’re ready." wide>
    <form className="form-stack" onSubmit={save}>
      <div className="segmented wrap">{Object.entries(names).map(([key,name])=><button type="button" key={key} aria-pressed={kind===key} onClick={()=>switchKind(key)} disabled={recording!=="idle"}>{name}</button>)}</div>
      <div className="form-grid">
        <Field label="Title"><input placeholder="Optional" value={title} maxLength={180} onChange={event=>setTitle(event.target.value)}/></Field>
        <Field label="Project"><select value={project} onChange={event=>setProject(event.target.value)}><option value="">No project</option>{data.projects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
      </div>
      {["document","audio"].includes(kind) && <div className="panel upload-well">
        <Upload size={22}/><Field label={kind==="audio"?"Upload an audio file":"Choose a document"}>
          <input type="file" accept={kind==="audio"?".wav,.mp3,.m4a,.webm,.ogg,.aac,.flac":".pdf,.docx,.xlsx,.csv,.txt,.md,.markdown"} disabled={recording!=="idle"}
            onChange={event=>{const picked=event.target.files[0];setFile(picked||null);setOriginal("");if(picked)setTitle(value=>value||picked.name.replace(/\.[^.]+$/,""));}}/>
        </Field><small>Maximum 8 MiB {kind==="document"?"· PDF, Word, Excel, CSV, text and Markdown":""}</small>
        {kind==="audio" && <>
          <div className="inline-fields">
            {recording==="idle"||recording==="permission"?<Button onClick={microphone} busy={recording==="permission"}><Mic size={16}/> Record</Button>:
              <><Button onClick={()=>{if(recording==="paused"){media.current.resume();setRecording("recording");}else{media.current.pause();setRecording("paused");}}}>
                {recording==="paused"?<Play size={16}/>:<Pause size={16}/>} {recording==="paused"?"Resume":"Pause"}</Button>
                <Button onClick={()=>{if(media.current?.state!=="inactive")media.current.stop();}}><Square size={15}/> Stop</Button></>}
          </div>
          {audioUrl && <audio controls src={audioUrl}/>}
        </>}
        {file && <Button onClick={()=>preview(kind==="document"?"extract":"transcribe")} busy={["extract","transcribe"].includes(busy)}>
          {kind==="document"?<FileText size={16}/>:<Sparkles size={16}/>} {kind==="document"?"Extract preview":"Transcribe with OpenRouter"}</Button>}
        {kind==="audio" && <small>Transcription sends audio to OpenRouter. You can paste a transcript below.</small>}
      </div>}
      <Field label={kind==="document"?"Extraction preview":kind==="audio"?"Transcript":"Content"} wide>
        <textarea rows={8} maxLength={100000} required value={content} onChange={event=>setContent(event.target.value)}
          placeholder={kind==="brainstorm"?"Put tasks, ideas, reminders and open questions here…":kind==="audio"?"Paste or edit the transcript…":kind==="document"?"Extract text to review it before processing…":"Paste meeting notes, a message or anything worth saving…"}/>
      </Field>
      <div className="form-actions"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={recording!=="idle"||!content.trim()||Boolean(busy&&busy!=="save")} busy={busy==="save"}>Save to inbox</Button></div>
    </form>
  </Modal>;
}

export function Inbox({ knowledge = false }) {
  const { data, route, nav, createCapture } = useWorkspace();
  const [q,setQ] = useState("");
  const [filter,setFilter] = useState("all");
  const [project,setProject] = useState("");
  const [tag,setTag] = useState("");
  const tags = [...new Set(data.notes.flatMap(note=>note.tags))].sort();
  const visible = data.notes.filter(note=>(filter==="all"||note.state===filter) && (!project||note.project_id===project) && (!tag||note.tags.includes(tag)) &&
    (!q||[note.title,note.preview,note.summary,...note.tags].join(" ").toLowerCase().includes(q.toLowerCase())))
    .sort((a,b)=>Number(b.pinned)-Number(a.pinned)||Date.parse(b.created_at)-Date.parse(a.created_at));
  const view = knowledge?"knowledge":"inbox";
  return <>
    <PageHead title={knowledge?"Knowledge Base":"Smart Inbox"} description={knowledge?"Search original sources, decisions and project knowledge.":"Capture notes, documents and voice. Review proposed actions before saving them."}>
      <Button variant="primary" onClick={()=>createCapture("note")}><Plus size={17}/> New capture</Button></PageHead>
    <div className="toolbar panel">
      <label className="search-input"><Search size={16}/><input value={q} onChange={event=>setQ(event.target.value)} aria-label="Filter notes" placeholder="Filter notes…"/></label>
      <div className="toolbar-filters">
        <select aria-label="Capture state" value={filter} onChange={event=>setFilter(event.target.value)}><option value="all">All captures</option>{Object.entries(stateLabels).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select>
        <select aria-label="Capture project" value={project} onChange={event=>setProject(event.target.value)}><option value="">All projects</option>{data.projects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select>
        <select aria-label="Capture tag" value={tag} onChange={event=>setTag(event.target.value)}><option value="">All tags</option>{tags.map(item=><option key={item}>{item}</option>)}</select>
      </div>
    </div>
    {route.id && <NoteDetail key={route.id+view} id={route.id} knowledge={knowledge}/>}
    <div className="tile-grid">{visible.map(note=><a className="panel note-tile" key={note.id} {...nav(view,{id:note.id})}>
      <div className="simple-row"><span className="note-icon"><FileText size={17}/></span><Badge tone={note.state==="review"?"violet":note.state==="processed"?"teal":"neutral"}>{stateLabels[note.state]}</Badge></div>
      <h2>{note.pinned && <Pin size={14}/>} {note.title}</h2><p>{note.summary || note.preview}</p>
      <div className="simple-row tile-footer"><small>{names[note.kind]} · {dateLabel(note.created_at,data.settings)}</small><ChevronRight size={16}/></div>
    </a>)}</div>
    {!visible.length && !route.id && <div className="panel"><Empty title="No captures match" action={<Button onClick={()=>createCapture("quick")}>Quick capture</Button>}>Save a thought or try another filter.</Empty></div>}
  </>;
}

function NoteDetail({ id, knowledge }) {
  const { data, act, navigate, nav, createTask, notify } = useWorkspace();
  const [detail,setDetail] = useState(null);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [edit,setEdit] = useState(false);
  const [revision,setRevision] = useState(0);
  useEffect(()=>{
    let live=true;
    api("note?id="+encodeURIComponent(id)).then(result=>{if(live){setDetail(result);setError("");}}).catch(error=>{if(live)setError(error.message);});
    return ()=>{live=false;};
  },[id,revision,data.notes]);
  if(error)return <div className="notice notice-warning">{error}</div>;
  if(!detail)return <div className="skeleton skeleton-panel"/>;
  const { note, run, linked }=detail;
  const view=knowledge?"knowledge":"inbox";
  async function process() {
    setBusy(true);
    try {
      const result=await act("process",{id},{success:"Suggestions ready for review"});
      setDetail(result);
      if(knowledge)navigate("inbox",{id});
    }catch{}finally{setBusy(false);}
  }
  async function remove() {
    if(!window.confirm("Permanently delete this note and its source links?"))return;
    try {
      const result=await act("delete",{table:"notes",id,confirmed:true},{success:"Note deleted"});
      if(!result.cleanup)notify("The note was deleted. The original attachment could not be removed.");
      navigate(view);
    }catch{}
  }
  return <section className="panel note-detail">
    <header className="panel-heading">
      <div><div className="chips"><Badge tone="blue">{names[note.kind]}</Badge><Badge tone="violet">{stateLabels[note.state]}</Badge></div><h2>{note.title}</h2></div>
      <Button size="icon" variant="ghost" aria-label="Close note" onClick={()=>navigate(view)}><X size={18}/></Button>
    </header>
    <div className="note-detail-content">
      {note.summary && <div className="notice"><Sparkles size={18}/><div><strong>Approved summary</strong><p>{note.summary}</p></div></div>}
      <details className="details" open={!run||knowledge||run.state==="pending"||undefined}><summary><FileText size={16}/> Original source</summary>
        <div className="details-body"><pre className="source-text">{note.original}</pre>
          {note.content!==note.original && <><h3>Edited working text</h3><pre className="source-text">{note.content}</pre></>}
          {note.attachment && <a className="plain-link" href={"/api/download?id="+id}>Download {note.attachment.name}</a>}</div></details>
      <div className="page-actions">
        {note.state!=="review" && <Button variant="primary" busy={busy} onClick={process}><Sparkles size={16}/> {run?"Process again":"Process with AI"}</Button>}
        {knowledge && note.state==="review" && <Button variant="primary" onClick={()=>navigate("inbox",{id})}>Open AI review</Button>}
        <Button onClick={()=>createTask(null,{source:id,initial:{project_id:note.project_id}})}><Plus size={16}/> Add linked task</Button>
        <Button onClick={()=>setEdit(true)}>Edit note</Button>
        <Button onClick={()=>download(note.title+".txt",note.original+(note.summary?"\n\nApproved summary\n"+note.summary:""))}>Export text</Button>
        <Button variant="danger" onClick={remove}>Delete</Button>
      </div>
      {note.state!=="review"&&<small>AI processing sends this note’s working text and relevant workspace context to OpenRouter.</small>}
      {linked.length>0 && <div className="chips"><strong>Linked tasks</strong>{linked.map(task=><a className="plain-link" key={task.id} {...nav("tasks",{id:task.id})}>{task.title}</a>)}</div>}
      {!knowledge && run?.state==="pending" && <Review key={run.id+":"+detail.suggestions.map(item=>item.state).join(",")} detail={detail} reload={()=>setRevision(value=>value+1)}/>}
      {run?.state==="closed" && note.state==="processed" && run.result.items.length>0 && <div className="capture-classification">
        <h3>Classified information</h3>{run.result.items.map((item,index)=><div className="simple-row" key={index}><Badge tone="blue">{item.kind}</Badge><span>{item.content}</span></div>)}
      </div>}
    </div>
    {edit && <EditNote key={note.id} note={note} close={()=>{setEdit(false);setRevision(value=>value+1);}}/>}
  </section>;
}

function EditNote({ note, close }) {
  const { data, act } = useWorkspace();
  const [form,setForm] = useState({title:note.title,kind:note.kind,content:note.content,project_id:note.project_id,tags:note.tags,pinned:note.pinned});
  const [busy,setBusy] = useState(false);
  const set=(key,value)=>setForm({...form,[key]:value});
  return <Modal open onClose={close} title="Edit note" description="The original capture is kept with this note." wide>
    <form className="form-stack" onSubmit={async event=>{event.preventDefault();setBusy(true);try{await act("note",{id:note.id,data:form},{success:"Note updated"});close();}catch{}finally{setBusy(false);}}}>
      <div className="form-grid"><Field label="Title" wide><input required value={form.title} onChange={event=>set("title",event.target.value)}/></Field>
      <Field label="Project"><select value={form.project_id||""} onChange={event=>set("project_id",event.target.value||null)}><option value="">No project</option>{data.projects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
      <Field label="Tags"><input defaultValue={listString(form.tags)} onBlur={event=>set("tags",splitList(event.target.value))}/></Field>
      <Field label="Working text" wide><textarea rows={9} required value={form.content} onChange={event=>set("content",event.target.value)}/></Field>
      <label className="check-label"><input type="checkbox" checked={form.pinned} onChange={event=>set("pinned",event.target.checked)}/> Pin note</label></div>
      <div className="form-actions"><Button onClick={close}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Save note</Button></div>
    </form>
  </Modal>;
}

function initialProposal(suggestion, pending, data, note) {
  const proposal=suggestion.proposal;
  if(proposal.draft)return proposal.draft;
  if(suggestion.kind==="task")return {
    id:suggestion.id, mode:"create", same_run:pending.filter(other=>other.id!==suggestion.id && proposal.prerequisite_titles.some(name=>name.toLowerCase()===other.proposal.title.toLowerCase())).map(other=>other.id),
    task:cleanTask({...proposal,dependencies:proposal.dependency_ids,project_id:proposal.project_id||note.project_id}),
  };
  return { id:suggestion.id,mode:"create",same_run:[],decision:{
    title:proposal.title,description:proposal.description,decision_on:proposal.decision_on,project_id:proposal.project_id||note.project_id,
    people:proposal.people,status:proposal.certainty==="explicit"?"confirmed":"proposed",note_id:note.id,task_id:null,
  }};
}

function Review({ detail, reload }) {
  const { data, act } = useWorkspace();
  const {run,note,suggestions}=detail;
  const pending=suggestions.filter(item=>item.state==="pending");
  const [draft,setDraft]=useState(()=>Object.fromEntries(pending.map(item=>[item.id,initialProposal(item,pending,data,note)])));
  const [chosen,setChosen]=useState(()=>pending.filter(item=>!item.proposal.duplicate_id&&!item.proposal.conflict_id).map(item=>item.id));
  const [summary,setSummary]=useState(run.result.draft_summary??run.summary);
  const [summaryApproved,setSummaryApproved]=useState(true);
  const [busy,setBusy]=useState("");
  const [expanded,setExpanded]=useState(null);
  const set=(id,value)=>setDraft(previous=>({...previous,[id]:value}));
  async function apply(ids,{reject=false,discard=false}={}) {
    setBusy(discard?"discard":"apply");
    try {
      await act("review",{id:note.id,selections:ids.map(id=>reject?{id,mode:"reject"}:draft[id]),summary,saveSummary:summaryApproved&&!reject&&!discard,discard},
        {success:discard?"Draft discarded":reject?"Suggestion rejected":"Review saved"});
      reload();
    }catch{}finally{setBusy("");}
  }
  async function save() {
    setBusy("draft");
    try{await act("draft",{id:note.id,selections:Object.values(draft),summary},{success:"Pending draft saved"});reload();}
    catch{}finally{setBusy("");}
  }
  return <section className="review-section">
    <div className="simple-row"><h3><Sparkles size={18}/> AI review</h3><Badge tone="violet">{pending.length} pending</Badge></div>
    <Field label="Proposed summary"><textarea rows={3} maxLength={3500} value={summary} onChange={event=>setSummary(event.target.value)}/></Field>
    <label className="check-label"><input type="checkbox" checked={summaryApproved} onChange={event=>setSummaryApproved(event.target.checked)}/> Save this summary with approval</label>
    {run.result.items.length>0 && <div className="capture-classification">{run.result.items.map((item,index)=><div key={index} className="simple-row"><Badge tone="blue">{item.kind}</Badge><span>{item.content}</span></div>)}</div>}
    {suggestions.map(item=>{
      const proposal=item.proposal,value=draft[item.id];
      const task=item.kind==="task";
      const candidates=task?data.tasks:data.decisions;
      const match=candidates.find(record=>record.id===(value?.existing_id||proposal.duplicate_id||proposal.conflict_id));
      return <article key={item.id} className="suggestion-card">
        <header>
          {item.state==="pending" && <input type="checkbox" aria-label={"Select "+proposal.title} checked={chosen.includes(item.id)} onChange={event=>setChosen(event.target.checked?[...chosen,item.id]:chosen.filter(id=>id!==item.id))}/>}
          <button className="suggestion-title" type="button" aria-expanded={expanded===item.id} onClick={()=>setExpanded(expanded===item.id?null:item.id)}><strong>{value?.task?.title||value?.decision?.title||proposal.title}</strong><ChevronRight size={16}/></button>
          <Badge tone={item.state==="approved"?"teal":match?"amber":"violet"}>{item.state==="pending"?(match?(task?"Possible match":"Decision conflict"):item.kind):item.state}</Badge>
        </header>
        {item.state==="pending" && <div className="suggestion-body">
          {task && <small>{proposal.owner_source==="explicit"?"Explicit owner: "+proposal.owner:proposal.owner?"Suggested owner: "+proposal.owner:"Owner missing"} · {proposal.deadline_question||"Explicit deadline: "+proposal.due_date}</small>}
          {!task && <small>{proposal.certainty==="explicit"?"Source states a decision":"Inferred decision. Confirm the interpretation."}</small>}
          {match && <div className="reconcile"><div><strong>Previous</strong><p>{match.title}</p><small>{task?[match.owner||"Unassigned",match.due_date||"No deadline",data.projects.find(item=>item.id===match.project_id)?.name||"No project",match.status].join(" · "):match.description}</small></div>
            <div><strong>Proposed</strong><p>{value.task?.title||value.decision?.title}</p><small>{task?[value.task.owner||"Unassigned",value.task.due_date||"No deadline",data.projects.find(item=>item.id===value.task.project_id)?.name||value.new_project||"No project",value.task.status].join(" · "):value.decision.description}</small></div></div>}
          {proposal.reason && <small>{proposal.reason}</small>}
          {proposal.excerpt && <blockquote>{proposal.excerpt}</blockquote>}
          {(expanded===item.id||match) && <div className="form-grid">
            <Field label="Resolution"><select value={value.mode} onChange={event=>{
              const mode=event.target.value;
              const existing=mode!=="create"?match:null;
              const next={...value,mode,existing_id:existing?.id,expected_at:existing?.updated_at};
              if(task&&existing)next.task={...value.task,status:existing.status,actual:existing.actual,
                priority:existing.priority||value.task.priority,owner:proposal.owner_source==="explicit"?value.task.owner:existing.owner||value.task.owner,
                due_date:value.task.due_date||existing.due_date,project_id:value.task.project_id||existing.project_id,
                dependencies:[...new Set([...existing.dependencies,...value.task.dependencies])],subtasks:existing.subtasks,checklist:existing.checklist};
              set(item.id,next);
            }}><option value="create">Create separate {item.kind}</option><option value="update">{task?"Update existing task":"Supersede existing decision"}</option>{task&&<option value="merge">Merge with existing task</option>}</select></Field>
            {value.mode!=="create"&&<Field label="Existing record"><select value={value.existing_id||""} onChange={event=>{
              const record=candidates.find(item=>item.id===event.target.value);set(item.id,{...value,existing_id:record?.id,expected_at:record?.updated_at});
            }}><option value="">Choose a record</option>{candidates.map(record=><option key={record.id} value={record.id}>{record.title}</option>)}</select></Field>}
          </div>}
          {expanded===item.id && <>
            {task?<TaskFields value={value.task} taskId={value.existing_id||item.id} change={task=>set(item.id,{...value,task})} projects={data.projects} tasks={data.tasks} suggestion/>:
              <DecisionFields value={value.decision} change={decision=>set(item.id,{...value,decision})} projects={data.projects} tasks={data.tasks}/>}
            <Field label="Create project with approval" hint={proposal.new_project?"AI suggestion: "+proposal.new_project:null}><input maxLength={180} placeholder={proposal.new_project||"Optional project name"} value={value.new_project||""} onChange={event=>set(item.id,{...value,new_project:event.target.value||undefined})}/></Field>
            {task&&suggestions.filter(other=>other.kind==="task"&&other.id!==item.id&&other.state!=="rejected").length>0&&
              <div className="field"><span>Other suggestions required first</span><div className="check-options">{suggestions.filter(other=>other.kind==="task"&&other.id!==item.id&&other.state!=="rejected").map(other=>
                <label key={other.id}><input type="checkbox" checked={value.same_run.includes(other.id)} onChange={event=>set(item.id,{...value,same_run:event.target.checked?[...value.same_run,other.id]:value.same_run.filter(id=>id!==other.id)})}/>{other.proposal.title}</label>)}</div></div>}
          </>}
          <div className="inline-fields"><Button size="sm" onClick={()=>setExpanded(expanded===item.id?null:item.id)}>{expanded===item.id?"Hide fields":"Edit suggestion"}</Button>
            <Button size="sm" variant="soft" disabled={Boolean(busy)} onClick={()=>apply([item.id])}><Check size={15}/> Approve</Button>
            <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={()=>apply([item.id],{reject:true})}>Reject</Button></div>
        </div>}
      </article>;
    })}
    <div className="form-actions">
      <Button variant="danger" busy={busy==="discard"} onClick={()=>{if(window.confirm("Discard this AI review and all pending suggestions?"))apply([],{discard:true});}}>Discard review</Button>
      <Button busy={busy==="draft"} onClick={save}>Save draft</Button>
      <Button variant="primary" busy={busy==="apply"} disabled={pending.length>0&&!chosen.length} onClick={()=>apply(chosen)}>{pending.length?"Approve selected ("+chosen.length+")":"Finish review"}</Button>
    </div>
  </section>;
}

export function DecisionFields({ value, change, projects, tasks }) {
  const set=(key,next)=>change({...value,[key]:next});
  return <div className="form-grid">
    <Field label="Title" wide><input required value={value.title} onChange={event=>set("title",event.target.value)}/></Field>
    <Field label="Decision" wide><textarea rows={3} value={value.description} onChange={event=>set("description",event.target.value)}/></Field>
    <Field label="Decision date"><input type="date" value={value.decision_on||""} onChange={event=>set("decision_on",event.target.value||null)}/></Field>
    <Field label="People"><input defaultValue={listString(value.people)} onBlur={event=>set("people",splitList(event.target.value))}/></Field>
    <Field label="Project"><select value={value.project_id||""} onChange={event=>set("project_id",event.target.value||null)}><option value="">No project</option>{projects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    <Field label="Related task"><select value={value.task_id||""} onChange={event=>set("task_id",event.target.value||null)}><option value="">No task</option>{tasks.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></Field>
    <Field label="Status"><select value={value.status} onChange={event=>set("status",event.target.value)}>
      {["proposed","confirmed","superseded","rejected"].map(item=><option key={item}>{item}</option>)}</select></Field>
  </div>;
}
