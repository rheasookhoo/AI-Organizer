"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronRight, FileText, ListTodo, Plus, Search, Sparkles } from "lucide-react";
import { api } from "./client.js";
import { ActionFields, cleanTask } from "./tasks.js";
import { Badge, Button, Empty, Field, Modal, PageHead } from "./ui.js";
import { dateLabel } from "@/lib/domain";

const stateLabel = { captured:"Unanalysed", review:"Review ready", processed:"Saved" };

export function Notes({ data, noteId, draft, setDraft, act, navigate, nav, addAction, notify }) {
  return <>
    <PageHead title="Notes" description="Paste a note, get a short summary, and keep track of what needs doing.">
      {noteId && <Button variant="primary" onClick={() => navigate("notes")}><Plus size={17}/> New note</Button>}
    </PageHead>
    <div className="notes-layout">
      <div className="note-main">
        {noteId ? <NoteDetail key={noteId} id={noteId} data={data} act={act} nav={nav} navigate={navigate}
          addAction={addAction} notify={notify}/>
          : <Composer draft={draft} setDraft={setDraft} canAnalyse={data.ai} act={act} navigate={navigate}/>}
      </div>
      <NoteList data={data} noteId={noteId} nav={nav}/>
    </div>
  </>;
}

function Composer({ draft, setDraft, canAnalyse, act, navigate }) {
  const [busy,setBusy] = useState("");
  const change = (field,value) => setDraft(previous => ({ ...previous,[field]:value }));
  async function submit(event) {
    event.preventDefault();
    if (!draft.content.trim() || busy) return;
    const analyse = canAnalyse && event.nativeEvent.submitter?.value !== "save";
    const firstLine = draft.content.trim().split(/\r?\n/,1)[0].replace(/^\s*#+\s*/,"");
    const title = draft.title.trim() || firstLine.slice(0,72) || "Untitled note";
    setBusy(analyse ? "analyse" : "save");
    try {
      const note = await act("note",{ data:{ title,kind:"note",content:draft.content } },analyse ? undefined : "Note saved");
      setDraft({ title:"",content:"" });
      if (analyse) await act("process",{ id:note.id }).catch(() => {});
      navigate("notes",{ id:note.id });
    } catch {} finally { setBusy(""); }
  }

  return <section className="panel composer" aria-labelledby="compose-heading">
    <div className="panel-heading">
      <span className="section-icon"><FileText size={21}/></span>
      <div><h2 id="compose-heading">New note</h2><p>Meeting notes, voice-note transcripts, or messy text.</p></div>
    </div>
    <form className="form-stack panel-body" onSubmit={submit}>
      <Field label="Title (optional)"><input maxLength={180} placeholder="e.g. Monday project check-in" value={draft.title}
        onChange={event => change("title",event.target.value)} disabled={Boolean(busy)}/></Field>
      <Field label="Note text"><textarea required rows={12} maxLength={32000} placeholder="Paste your notes here…" value={draft.content}
        onChange={event => change("content",event.target.value)} disabled={Boolean(busy)}/></Field>
      <div className="compose-end">
        <small>{draft.content.length ? draft.content.length.toLocaleString() + " / 32,000" : "Owners and deadlines come from the note."}</small>
        <div className="form-actions">
          <Button type="submit" value="save" disabled={Boolean(busy) || !draft.content.trim()} busy={busy === "save"}>Save note</Button>
          <Button type="submit" value="analyse" variant="primary" busy={busy === "analyse"}
            disabled={!canAnalyse || Boolean(busy) || !draft.content.trim()}><Sparkles size={16}/>{busy === "analyse" ? "Analysing…" : "Analyse note"}</Button>
        </div>
      </div>
      {!canAnalyse && <p className="notice">AI is unavailable. You can still save notes and add action items.</p>}
    </form>
  </section>;
}

function NoteList({ data, noteId, nav }) {
  const [query,setQuery] = useState("");
  const [result,setResult] = useState(null);
  const term = query.trim();

  useEffect(() => {
    if (!term) return;
    let live = true;
    const timer = setTimeout(() => {
      api("search?scope=notes&q=" + encodeURIComponent(term)).then(items => {
        if (live) setResult({ term,ids:new Set(items.map(item => item.id)) });
      }).catch(error => { if (live) setResult({ term,error:error.message }); });
    },200);
    return () => { live = false; clearTimeout(timer); };
  }, [term,data.notes]);

  const searching = term && result?.term !== term;
  const searchError = term && result?.term === term && result.error;
  const visible = term ? data.notes.filter(note => !searching && result?.ids?.has(note.id)) : data.notes;
  return <aside className="panel note-list" aria-labelledby="notes-heading">
    <div className="panel-heading"><h2 id="notes-heading">Saved notes</h2><small>{data.notes.length}</small></div>
    {data.notes.length > 0 && <label className="search-input"><Search size={16}/><input aria-label="Search notes" placeholder="Search notes…" type="search"
      maxLength={200} value={query} onChange={event => setQuery(event.target.value)}/></label>}
    {searching ? <p className="list-message" role="status">Searching…</p>
      : searchError ? <p className="list-message" role="alert">{searchError}</p>
      : !visible.length ? <p className="list-message">{term ? "No notes match this search." : "Notes you save will appear here."}</p>
      : <ul className="note-links">{visible.map(note => <li key={note.id}><a {...nav("notes",{ id:note.id })}
          aria-current={note.id === noteId ? "true" : undefined}>
          <FileText size={17}/><span><strong>{note.title}</strong>
          <small>{dateLabel(note.created_at,data.settings)} · {stateLabel[note.state]}</small></span><ChevronRight size={16}/>
        </a></li>)}</ul>}
  </aside>;
}

function NoteDetail({ id, data, act, nav, navigate, addAction, notify }) {
  const [detail,setDetail] = useState(null);
  const [error,setError] = useState("");
  const [revision,setRevision] = useState(0);
  const [busy,setBusy] = useState(false);
  const [editing,setEditing] = useState(false);
  const reload = () => setRevision(value => value + 1);

  useEffect(() => {
    let live = true;
    api("note?id=" + encodeURIComponent(id)).then(response => {
      if (live) { setDetail(response); setError(""); }
    }).catch(failure => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [id,revision,data.notes]);

  if (error) return <div className="panel"><Empty title="Could not open this note" action={<Button onClick={reload}>Try again</Button>}>{error}</Empty></div>;
  if (!detail) return <div className="skeleton" role="status" aria-label="Loading note"/>;
  const { note, run, linked } = detail;

  async function analyse() {
    setBusy(true);
    try { setDetail(await act("process",{ id })); }
    catch {} finally { setBusy(false); }
  }

  async function remove() {
    if (!window.confirm("Delete this note? Its action items will remain in your list.")) return;
    setBusy(true);
    try {
      const result = await act("delete",{ table:"notes",id,confirmed:true },"Note deleted");
      if (!result.cleanup) notify("The note was deleted. Its attachment could not be removed.",true);
      navigate("notes");
    } catch {} finally { setBusy(false); }
  }

  return <section className="panel note-detail">
    <header className="panel-heading">
      <div><small>{dateLabel(note.created_at,data.settings)}</small><h2>{note.title}</h2></div>
      <Badge>{stateLabel[note.state]}</Badge>
    </header>
    <div className="panel-body form-stack">
      {note.state === "review" && run?.state === "pending"
        ? <Review key={run.id + ":" + detail.suggestions.map(item => item.state).join(",")} detail={detail} data={data} act={act} reload={reload}/>
        : note.summary && <section className="summary-box"><h3><Sparkles size={16}/> Summary</h3><p>{note.summary}</p></section>}
      {note.state === "captured" && <div className="inline-fields">
        <Button variant="primary" onClick={analyse} disabled={!data.ai} busy={busy}><Sparkles size={16}/>{busy ? "Analysing…" : "Analyse note"}</Button>
        <Button variant="ghost" onClick={() => setEditing(true)} disabled={busy}>Edit text</Button>
      </div>}
      {(linked.length > 0 || note.state !== "review") && <section className="linked-actions">
        <div className="section-heading"><h3><ListTodo size={17}/> Linked action items</h3><Button size="sm" onClick={() => addAction(id)}><Plus size={15}/> Add action</Button></div>
        {linked.length ? <ul>{linked.map(task => <li key={task.id}><a {...nav("tasks",{ id:task.id })}>{task.title}<ArrowRight size={15}/></a></li>)}</ul>
          : <p className="muted">{note.state === "processed" ? "No action items were saved from this note." : "No linked action items yet."}</p>}
      </section>}
      <details className="details" open={note.state === "captured" || undefined}>
        <summary>Original note</summary>
        <div className="details-body"><pre>{note.original}</pre>
          {note.content !== note.original && <><h3>Text used for analysis</h3><pre>{note.content}</pre></>}
          {note.attachment && <a className="plain-link" href={"/api/download?id=" + id}>Download {note.attachment.name}</a>}
        </div>
      </details>
      <div className="detail-footer">
        <Button asChild variant="ghost"><a {...nav("notes")}><ArrowLeft size={16}/> New note</a></Button>
        <Button variant="ghost" onClick={remove} disabled={busy}>Delete note</Button>
      </div>
    </div>
    {editing && <EditNote note={note} act={act} close={() => setEditing(false)} reload={reload}/>}
  </section>;
}

function EditNote({ note, act, close, reload }) {
  const [title,setTitle] = useState(note.title);
  const [content,setContent] = useState(note.content);
  const [busy,setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const { kind,project_id,tags,pinned } = note;
      await act("note",{ id:note.id,data:{ title,content,kind,project_id,tags,pinned } },"Note updated");
      reload();
      close();
    } catch {} finally { setBusy(false); }
  }
  return <Modal open title="Edit note" onClose={close}>
    <form className="form-stack" onSubmit={submit}>
      <Field label="Title"><input value={title} required maxLength={180} onChange={event => setTitle(event.target.value)}/></Field>
      <Field label="Text to analyse"><textarea value={content} required maxLength={32000} rows={11} onChange={event => setContent(event.target.value)}/></Field>
      <div className="form-actions"><Button onClick={close}>Cancel</Button><Button type="submit" variant="primary" busy={busy}
        disabled={!title.trim() || !content.trim() || content.length > 32000}>Save changes</Button></div>
    </form>
  </Modal>;
}

function Review({ detail, data, act, reload }) {
  const { note, run, suggestions } = detail;
  const pending = suggestions.filter(item => item.state === "pending");
  const items = pending.filter(item => item.kind === "task");
  const matches = new Map(data.tasks.map(task => [task.id,task]));
  const [summary,setSummary] = useState(run.result.draft_summary ?? run.summary);
  const [chosen,setChosen] = useState(() => new Set(items.filter(item => !matches.has(item.proposal.duplicate_id)).map(item => item.id)));
  const [edits,setEdits] = useState({});
  const [separate,setSeparate] = useState({});
  const [busy,setBusy] = useState(false);

  const valueOf = ({id,proposal}) => edits[id] ?? cleanTask(proposal.draft?.task ?? {
    ...proposal,owner:proposal.owner_source === "explicit" ? proposal.owner : "",
    project_id:proposal.project_id || note.project_id,
  });

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    const selections = pending.map(item => {
      if (item.kind !== "task" || !chosen.has(item.id)) return { id:item.id,mode:"reject" };
      const match = !separate[item.id] && matches.get(item.proposal.duplicate_id);
      const task = valueOf(item);
      if (!match) return { id:item.id,mode:"create",task };
      return { id:item.id,mode:"merge",existing_id:match.id,expected_at:match.updated_at,
        task:cleanTask({ ...match,owner:match.owner || task.owner,due_date:match.due_date || task.due_date }) };
    });
    try {
      await act("review",{ id:note.id,selections,summary,saveSummary:true },chosen.size ? "Summary and action items saved" : "Summary saved");
      reload();
    } catch {} finally { setBusy(false); }
  }

  return <form className="form-stack review" onSubmit={submit}>
    <section className="summary-box">
      <h3><Sparkles size={17}/> Summary</h3>
      <textarea aria-label="Summary" rows={3} required maxLength={3500} value={summary} onChange={event => setSummary(event.target.value)}/>
    </section>
    <section className="review-actions">
      <div className="section-heading"><h3><ListTodo size={17}/> Suggested action items</h3><small>{chosen.size} selected</small></div>
      {!items.length && <p className="muted">No action items found in this note.</p>}
      {items.map(item => {
        const action = valueOf(item);
        const match = matches.get(item.proposal.duplicate_id);
        return <article className="suggestion" key={item.id}>
          <label className="suggestion-head"><input type="checkbox" aria-label={"Keep " + action.title} checked={chosen.has(item.id)}
            onChange={event => {
              const checked = event.target.checked;
              setChosen(previous => {
                const next = new Set(previous);
                if (checked) next.add(item.id); else next.delete(item.id);
                return next;
              });
            }}/>
            <span><strong>{action.title}</strong><small>{action.owner || "Unassigned"} · {action.due_date ? dateLabel(action.due_date,data.settings) : "No due date"}</small></span>
          </label>
          {match && <p className="match-note">Possible match with “{match.title}”.</p>}
          <details className="details suggestion-details">
            <summary>{match ? "Resolve match and view source" : "Edit details and view source"}</summary>
            <div className="details-body">
              {match && <Field label="If selected"><select value={separate[item.id] ? "new" : "link"} onChange={event => {
                const isNew = event.target.value === "new";
                setSeparate(previous => ({ ...previous,[item.id]:isNew }));
              }}><option value="link">Link to the existing action</option><option value="new">Save as a separate action</option></select></Field>}
              {(!match || separate[item.id]) && <ActionFields value={action} change={value => setEdits(previous => ({ ...previous,[item.id]:value }))}
                projects={data.projects} required={chosen.has(item.id)}/>}
              {item.proposal.excerpt && <blockquote>{item.proposal.excerpt}</blockquote>}
            </div>
          </details>
        </article>;
      })}
    </section>
    <div className="form-actions">
      <Button variant="primary" type="submit" busy={busy} disabled={!summary.trim()}><Check size={17}/>
        {chosen.size ? "Save summary and " + chosen.size + (chosen.size === 1 ? " action item" : " action items") : "Save summary"}</Button>
    </div>
  </form>;
}
