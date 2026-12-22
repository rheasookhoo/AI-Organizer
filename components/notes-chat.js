"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, FileText, MessageCircle, Plus, Send } from "lucide-react";
import { api } from "./client.js";
import { Button, Empty, Field, PageHead } from "./ui.js";

const questions = ["What did Sarah say she would send me?", "What decisions were made during the last meeting?"];
const endpoint = "notes-chat";

export function NotesChat({ id, data, nav, navigate }) {
  const [thread,setThread] = useState(null);
  const [question,setQuestion] = useState("");
  const [busy,setBusy] = useState(false);
  const [loadError,setLoadError] = useState("");
  const [sendError,setSendError] = useState("");
  const [retry,setRetry] = useState(0);
  const live = useRef(false);
  const log = useRef(null);
  const composer = useRef(null);
  const noteIds = new Set(data.notes.map(note => note.id));

  useEffect(() => {
    live.current = true;
    api(id ? endpoint + "?id=" + encodeURIComponent(id) : endpoint).then(result => {
      if (live.current) setThread(result);
    }).catch(error => { if (live.current) setLoadError(error.message); });
    return () => { live.current = false; };
  },[id,retry]);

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
      if (!id) navigate("ask",{ id:turn.id },false);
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
    <PageHead title="Ask your notes" description="Ask about your saved documents, transcripts, and notes.">
      {id && <Button asChild><a {...nav("ask")}><Plus size={17}/> New chat</a></Button>}
    </PageHead>
    {loadError ? <div className="panel"><Empty title="Could not open the chat" action={
      <Button onClick={() => { setLoadError(""); setRetry(value => value + 1); }}>Try again</Button>
    }>{loadError}</Empty></div>
    : !thread ? <div className="skeleton" role="status" aria-label="Loading chat"/>
    : <div className="chat-layout">
      <section className="panel chat-panel" aria-label="Notes chat">
        <div className="chat-log" ref={log} role="log" aria-label="Messages">
          {!thread.messages.length && !busy ? <div className="chat-start">
            {data.notes.length ? <>
              <span className="section-icon"><MessageCircle size={21}/></span>
              <h2>What would you like to find?</h2>
              <div className="chat-prompts">{questions.map(prompt => <Button key={prompt} size="sm" onClick={() => {
                setQuestion(prompt);
                composer.current?.focus();
              }}>{prompt}</Button>)}</div>
            </> : <Empty title="Save a note to start" action={<Button asChild><a {...nav("notes")}>Go to Notes<ArrowUpRight size={15}/></a></Button>}/>}
          </div> : null}
          {thread.messages.map(message => <article className={"chat-message chat-" + message.role} key={message.id}>
            <h2>{message.role === "user" ? "You" : "AI Organiser"}</h2>
            <p>{message.body}</p>
            {message.references_json?.length > 0 && <ul className="chat-sources" aria-label="Source notes">
              {message.references_json.map(source => <li key={source.id}>
                {["notes","knowledge"].includes(source.view) && noteIds.has(source.id)
                  ? <a className="plain-link" {...nav("notes",{ id:source.id })}><FileText size={14}/>{source.title}<ArrowUpRight size={13}/></a>
                  : <small>{source.title}</small>}
                {source.excerpt && <blockquote>{source.excerpt}</blockquote>}
              </li>)}
            </ul>}
          </article>)}
          {busy && <>
            <article className="chat-message chat-user"><h2>You</h2><p>{question.trim()}</p></article>
            <p className="muted">Looking through your notes…</p>
          </>}
        </div>
        <form className="chat-form" onSubmit={send}>
          <Field label="Your question"><textarea ref={composer} value={question} onChange={event => setQuestion(event.target.value)}
            placeholder="Ask a question about your notes…" rows={2} maxLength={2000} required disabled={busy || !data.notes.length}/></Field>
          <Button variant="primary" type="submit" busy={busy} disabled={!question.trim() || !data.notes.length}><Send size={16}/> Send</Button>
          <p className="muted">{data.ai ? "OpenRouter processes your question, recent messages, and relevant note excerpts." : "Excerpt search is available. Add an OpenRouter key for AI-generated answers."}</p>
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
