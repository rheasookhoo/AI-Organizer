"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Bell, CalendarDays, ChartNoAxesColumn, FileText, ListTodo, MessageCircle, Plus, Send } from "lucide-react";
import { api } from "./client.js";
import { Button, Empty, Field, PageHead } from "./ui.js";

const questions = ["What should I work on today?", "What did we finish this week?", "What did we decide in the last meeting?"];
const endpoint = "notes-chat";
const sourceIcons = { notes:FileText,tasks:ListTodo,planner:CalendarDays,reports:ChartNoAxesColumn,reminders:Bell };

function SourceLink({ source, data, nav }) {
  const view = source.view === "knowledge" ? "notes" : source.view === "projects" ? "tasks" : source.view;
  const Icon = sourceIcons[view];
  const records = { notes:data.notes,tasks:data.tasks,projects:data.projects }[source.view === "knowledge" ? "notes" : source.view];
  if (!Icon || (source.id && !records?.some(record=>record.id===source.id))) return <small>{source.title}</small>;
  const id = source.view === "projects" ? undefined : source.id;
  return <a className="plain-link" {...nav(view,{id})}><Icon size={14}/>{source.title}<ArrowUpRight size={13}/></a>;
}

export function NotesChat({ id, data, nav, initialThread, startChat }) {
  const [thread,setThread] = useState(initialThread);
  const [question,setQuestion] = useState("");
  const [busy,setBusy] = useState(false);
  const [loadError,setLoadError] = useState("");
  const [sendError,setSendError] = useState("");
  const [retry,setRetry] = useState(0);
  const live = useRef(false);
  const log = useRef(null);
  const composer = useRef(null);
  const hasData = Boolean(data.notes.length || data.tasks.length || data.projects.length);

  useEffect(() => {
    live.current = true;
    let current = true;
    if (!initialThread) {
      api(id ? endpoint + "?id=" + encodeURIComponent(id) : endpoint).then(result => {
        if (current) setThread(result);
      }).catch(error => { if (current) setLoadError(error.message); });
    }
    return () => { current = false; live.current = false; };
  },[id,retry,initialThread]);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  },[thread,busy]);

  async function send(event) {
    event.preventDefault();
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true);
    setSendError("");
    try {
      const turn = await api(endpoint,{ id:id || undefined,question:text });
      if (!live.current) return;
      if (!id) startChat(turn,thread.conversations);
      else {
        setThread(previous => ({ ...previous,messages:[...previous.messages,...turn.messages] }));
        setQuestion("");
      }
    } catch (error) {
      if (live.current) setSendError(error.message);
    } finally {
      if (live.current) setBusy(false);
    }
  }

  return <>
    <PageHead title="Ask your workspace" description="Ask about notes, action items, deadlines, projects, and progress.">
      {id && <Button asChild><a {...nav("ask")}><Plus size={17}/> New chat</a></Button>}
    </PageHead>
    {loadError ? <div className="panel"><Empty title="Could not open the chat" action={
      <Button onClick={() => { setLoadError(""); setRetry(value => value + 1); }}>Try again</Button>
    }>{loadError}</Empty></div>
    : !thread ? <div className="skeleton" role="status" aria-label="Loading chat"/>
    : <div className="chat-layout">
      <section className="panel chat-panel" aria-label="Workspace chat">
        <div className="chat-log" ref={log} role="log" aria-label="Messages">
          {!thread.messages.length && !busy ? <div className="chat-start">
            {hasData ? <>
              <h2>Suggested questions</h2>
              <div className="chat-prompts">{questions.map(prompt => <button type="button" key={prompt} onClick={() => {
                setQuestion(prompt);
                composer.current?.focus();
              }}>{prompt}<ArrowUpRight size={15}/></button>)}</div>
            </> : <Empty title="Add a note or action item to start" action={<Button asChild><a {...nav("notes")}>Go to Notes<ArrowUpRight size={15}/></a></Button>}/>}
          </div> : null}
          {thread.messages.map(message => <article className={"chat-message chat-" + message.role} key={message.id}>
            <h2>{message.role === "user" ? "You" : "Answer"}</h2>
            <p>{message.body}</p>
            {message.references_json?.length > 0 && <ul className="chat-sources" aria-label="Sources">
              {message.references_json.map(source => <li key={source.view+":"+(source.id || source.title)}>
                <SourceLink source={source} data={data} nav={nav}/>
                {source.excerpt && <blockquote>{source.excerpt}</blockquote>}
              </li>)}
            </ul>}
          </article>)}
          {busy && <>
            <article className="chat-message chat-user"><h2>You</h2><p>{question.trim()}</p></article>
            <p className="muted">Checking your workspace…</p>
          </>}
        </div>
        <form className="chat-form" onSubmit={send}>
          <Field label="Your question"><textarea ref={composer} value={question} onChange={event => setQuestion(event.target.value)}
            placeholder="Ask a question about your workspace…" rows={2} maxLength={2000} required disabled={busy || !hasData}/></Field>
          <Button variant="primary" type="submit" busy={busy} disabled={!question.trim() || !hasData}><Send size={16}/> Send</Button>
          <p className="muted">{data.ai ? "Questions and relevant workspace records are processed with OpenRouter." : "Workspace summaries and excerpts are available."}</p>
          {sendError && <p className="notice" role="alert">{sendError}</p>}
        </form>
      </section>
      {thread.conversations.length > 0 && <aside className="panel chat-history" aria-label="Recent chats">
        <div className="panel-heading"><h2>Recent chats</h2></div>
        <ul className="note-links">{thread.conversations.map(chat => <li key={chat.id}>
          <a {...nav("ask",{ id:chat.id },false)} aria-current={chat.id === id ? "true" : undefined}>
            <MessageCircle size={16}/><span><strong>{chat.title}</strong></span>
          </a>
        </li>)}</ul>
      </aside>}
    </div>}
  </>;
}
