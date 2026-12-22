"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, AudioLines, FileText, Mic, Sparkles, Square, Type, Upload, X } from "lucide-react";
import { audioExtensions, documentExtensions, noteTextLimit, uploadLimit } from "@/lib/capture";
import { api } from "./client.js";
import { Button, Field } from "./ui.js";

const modes = [
  { id:"note",label:"Paste text",icon:Type },
  { id:"document",label:"Upload file",icon:Upload },
  { id:"audio",label:"Voice note",icon:Mic },
];
const blank = { title:"",content:"" };
const recordingSeconds = 300;
const recorderTypes = [
  ["audio/webm;codecs=opus","webm"],
  ["audio/mp4","m4a"],
  ["audio/ogg;codecs=opus","ogg"],
];

function fileForm(file) {
  const form = new FormData();
  form.set("file",file);
  return form;
}

export function Composer({ draft, setDraft, canAnalyse, act, navigate }) {
  const mode = draft.mode;
  const capture = draft[mode] || blank;
  const { title,content,file,original,truncated } = capture;
  const [busy,setBusy] = useState("");
  const [recording,setRecording] = useState(false);
  const [error,setError] = useState("");
  const audio = mode === "audio";
  const isFile = mode !== "note";
  const ready = !isFile || Boolean(original);
  const disabled = Boolean(busy) || recording;

  function update(fields) {
    setDraft(previous => ({ ...previous,[mode]:{ ...previous[mode],...fields } }));
  }

  function selectMode(value) {
    setError("");
    setDraft(previous => ({ ...previous,mode:value }));
  }

  function selectFile(next) {
    if (!next) return;
    const extension = next.name.toLowerCase().split(".").pop();
    const supported = audio ? audioExtensions : documentExtensions;
    if (!supported.includes(extension)) { setError("Choose a supported " + (audio ? "audio file." : "document.")); return; }
    if (!next.size || next.size > uploadLimit) { setError("Choose a non-empty file up to 4 MB."); return; }
    setError("");
    update({ file:next,content:"",original:"",truncated:false });
  }

  async function preview() {
    if (!file || disabled) return;
    setBusy("preview");
    setError("");
    try {
      const result = await api(audio ? "transcribe" : "extract",fileForm(file));
      setDraft(previous => previous[mode]?.file === file ? {
        ...previous,[mode]:{ ...previous[mode],content:result.content,original:result.content,truncated:result.truncated },
      } : previous);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(""); }
  }

  async function submit(event) {
    event.preventDefault();
    if (!ready || !content?.trim() || disabled) return;
    const analyse = canAnalyse && event.nativeEvent.submitter?.value !== "save";
    const firstLine = content.trim().split(/\r?\n/,1)[0].replace(/^\s*#+\s*/,"");
    const fileTitle = file?.name.replace(/\.[^.]+$/,"").slice(0,120);
    const noteTitle = title?.trim() || fileTitle || firstLine.slice(0,72) || "Untitled note";
    const fields = { title:noteTitle,kind:mode,content };
    const input = file ? fileForm(file) : { data:fields };
    if (file) {
      input.set("data",JSON.stringify(fields));
      input.set("original",original);
    }
    setBusy(analyse ? "analyse" : "save");
    setError("");
    try {
      const note = await act(file ? "upload-note" : "note",input,analyse ? undefined : "Note saved");
      setDraft(previous => ({ ...previous,[mode]:blank }));
      if (analyse) await act("process",{ id:note.id }).catch(() => {});
      navigate("notes",{ id:note.id });
    } catch {} finally { setBusy(""); }
  }

  return <section className="panel composer" aria-labelledby="compose-heading">
    <div className="panel-heading">
      <span className="section-icon"><FileText size={21}/></span><h2 id="compose-heading">New note</h2>
      <a className="mobile-notes-link" href="#saved-notes">Saved notes<ArrowDown size={14}/></a>
    </div>
    <div className="capture-tabs" role="group" aria-label="Note input method">
      {modes.map(({id,label,icon:Icon}) => <button key={id} type="button" aria-pressed={id === mode} disabled={disabled}
        onClick={() => selectMode(id)}><Icon size={17}/><span>{label}</span></button>)}
    </div>
    <form className="form-stack panel-body" onSubmit={submit}>
      <Field label="Title (optional)"><input maxLength={180} placeholder={file?.name || "e.g. Monday project check-in"} value={title || ""}
        onChange={event => update({ title:event.target.value })} disabled={disabled}/></Field>
      {audio && <VoiceRecorder onFile={selectFile} onError={setError} onRecording={setRecording} disabled={Boolean(busy)}/>}
      {isFile && <FilePicker audio={audio} file={file} disabled={disabled} choose={selectFile}
        remove={() => { setError(""); update({ file:null,content:"",original:"",truncated:false }); }}/>}
      {audio && file && <AudioPreview file={file}/>}
      {isFile && file && !ready && <div className="capture-preview-action">
        <small>{audio ? "Audio is sent to OpenRouter for transcription." : "Review the extracted text before analysing."}</small>
        <Button onClick={preview} variant="outline" busy={busy === "preview"} disabled={disabled || audio && !canAnalyse}>
          {audio ? <AudioLines size={16}/> : <FileText size={16}/>}
          {busy === "preview" ? (audio ? "Transcribing…" : "Reading…") : (audio ? "Transcribe audio" : "Extract text")}
        </Button>
      </div>}
      {error && <p className="notice" role="alert">{error}</p>}
      {ready && <>
        <Field label={audio ? "Transcript" : isFile ? "Extracted text" : "Note text"}>
          <textarea required rows={isFile ? 8 : 10} maxLength={noteTextLimit} placeholder="Paste your notes here…" value={content || ""}
            onChange={event => update({ content:event.target.value })} disabled={disabled}/>
        </Field>
        {truncated && <p className="notice">Only part of the text fits in this preview. The original file is kept with the saved note.</p>}
        <div className="compose-end">
          <small>{content?.length ? content.length.toLocaleString() + " / 32,000" : "Assignees and deadlines come from the note."}</small>
          <div className="form-actions">
            <Button type="submit" value="save" disabled={disabled || !content?.trim()} busy={busy === "save"}>Save note</Button>
            <Button type="submit" value="analyse" variant="primary" busy={busy === "analyse"}
              disabled={!canAnalyse || disabled || !content?.trim()}><Sparkles size={16}/>{busy === "analyse" ? "Analysing…" : "Analyse note"}</Button>
          </div>
        </div>
      </>}
      {!canAnalyse && <p className="notice">AI is unavailable. You can still paste or extract text and save it as a note.</p>}
    </form>
  </section>;
}

function FilePicker({ audio, file, disabled, choose, remove }) {
  const extensions = audio ? audioExtensions : documentExtensions;
  const label = audio ? "Upload audio" : "Choose a document";
  const [dragging,setDragging] = useState(false);

  return <div className={"file-picker" + (dragging ? " file-dragging" : "")}
    onDragOver={event => { event.preventDefault(); if (!disabled) setDragging(true); }}
    onDragLeave={() => setDragging(false)}
    onDrop={event => { event.preventDefault(); setDragging(false); if (!disabled) choose(event.dataTransfer.files[0]); }}>
    <span className="section-icon">{audio ? <AudioLines size={20}/> : <Upload size={20}/>}</span>
    <div className="file-picker-text">
      <strong>{file ? file.name : audio ? "Upload a voice memo" : "Drop a document here"}</strong>
      <small>{file ? Math.ceil(file.size / 1024).toLocaleString() + " KB" :
        audio ? "MP3, WAV, M4A, WebM, OGG, FLAC or AAC · Up to 4 MB" :
          "PDF, Word, Excel, CSV, Markdown or plain text · Up to 4 MB"}</small>
    </div>
    {file ? <Button size="icon" variant="ghost" aria-label="Remove file" onClick={remove} disabled={disabled}><X size={17}/></Button>
      : <label className={"button button-outline file-input" + (disabled ? " file-input-disabled" : "")}>
        {label}<input className="sr-only" type="file" aria-label={label} disabled={disabled} accept={extensions.map(item => "." + item).join(",")}
          onChange={event => { choose(event.target.files[0]); event.target.value = ""; }}/>
      </label>}
  </div>;
}

function AudioPreview({ file }) {
  const [url,setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return <audio className="audio-preview" preload="metadata" controls src={url || undefined} aria-label="Audio preview"/>;
}

function release(session) {
  clearInterval(session.timer);
  session.stream?.getTracks().forEach(track => track.stop());
}

function VoiceRecorder({ onFile, onError, onRecording, disabled }) {
  const active = useRef(null);
  const [status,setStatus] = useState("idle");
  const [seconds,setSeconds] = useState(0);
  const clock = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2,"0");

  useEffect(() => () => {
    const session = active.current;
    if (!session) return;
    active.current = null;
    if (session.recorder?.state === "recording") session.recorder.stop();
    release(session);
  }, []);

  function finish(session) {
    if (active.current !== session) return false;
    active.current = null;
    release(session);
    setStatus("idle");
    onRecording(false);
    return true;
  }

  function stop() {
    const session = active.current;
    if (session?.recorder?.state !== "recording") return;
    clearInterval(session.timer);
    setStatus("finishing");
    session.recorder.stop();
  }

  async function start() {
    if (active.current) return;
    const type = recorderTypes.find(([mime]) => globalThis.MediaRecorder?.isTypeSupported?.(mime));
    if (!navigator.mediaDevices?.getUserMedia || !type) {
      onError("Recording is unavailable in this browser. You can upload an audio file instead.");
      return;
    }
    const [mime,extension] = type;
    const session = {};
    active.current = session;
    onError("");
    setSeconds(0);
    setStatus("requesting");
    onRecording(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio:{ channelCount:1 } });
      session.stream = stream;
      if (active.current !== session) { release(session); return; }
      const recorder = new MediaRecorder(stream,{ mimeType:mime,audioBitsPerSecond:48000 });
      session.recorder = recorder;
      const chunks = [];
      let size = 0;
      recorder.ondataavailable = event => {
        if (active.current !== session || !event.data.size) return;
        chunks.push(event.data);
        size += event.data.size;
        if (size >= uploadLimit - 200_000) stop();
      };
      recorder.onerror = () => { if (finish(session)) onError("The recording stopped unexpectedly. Try again or upload audio."); };
      recorder.onstop = () => {
        if (!finish(session)) return;
        const clip = new File(chunks, "Voice note." + extension, { type:recorder.mimeType.split(";")[0] });
        if (!clip.size) { onError("No audio was recorded. Try recording again."); return; }
        onFile(clip);
      };
      recorder.start(1000);
      setStatus("recording");
      const started = Date.now();
      session.timer = setInterval(() => {
        const elapsed = Math.floor((Date.now() - started) / 1000);
        setSeconds(Math.min(elapsed, recordingSeconds));
        if (elapsed >= recordingSeconds) stop();
      },250);
    } catch (failure) {
      if (!finish(session)) return;
      onError(failure.name === "NotAllowedError" ? "Microphone access was denied. Allow it in your browser or upload audio." :
        "The microphone could not start. Check your input device or upload an audio file.");
    }
  }

  return <div className="recorder">
    <span className={"section-icon" + (status === "recording" ? " recording-icon" : "")}><Mic size={20}/></span>
    <div className="file-picker-text">
      <strong>{status === "recording" ? "Recording" : "Record a voice note"}</strong>
      <small>{status === "recording" ? clock + " / 5:00" : "Use your microphone · Up to 5 minutes"}</small>
    </div>
    {(status === "recording" || status === "finishing") ?
      <Button onClick={stop} busy={status === "finishing"}><Square size={14}/> Stop</Button> :
      <Button onClick={start} variant="primary" busy={status === "requesting"} disabled={disabled}><Mic size={15}/> Record</Button>}
  </div>;
}
