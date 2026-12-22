import { z } from "zod";
import { noteTextLimit, uploadLimit } from "@/lib/capture";
import { AppError, db, find } from "@/lib/server/db";
import { applyReview, analyseNote, noteContext, persistReview, reviewFor, search } from "@/lib/server/workflows";
import { dismissReminder, getOrganiser, preferences, removeRecord, reserveAnonymousAi, saveRecord, saveTask } from "@/lib/server/store";
import { approvalForm, id, noteForm, taskForm, timestamp } from "@/lib/validation";
import { extractDocument, getOriginal, removeOriginal, storeOriginal, validateFile } from "@/lib/server/files";
import { transcribe, verifyAi } from "@/lib/server/ai";
import { exportBackup, restoreBackup } from "@/lib/server/backup";
import { accessResponse, browserWorkspace } from "@/lib/server/access";
import { chatContext, chatThread, respondToQuestion, saveChatTurn } from "@/lib/server/notes-chat";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };
const json = (data, status = 200, cookie) => Response.json(data, { headers:cookie ? { ...headers,"Set-Cookie":cookie } : headers, status });
const notFound = () => json({ error: "Unknown endpoint." }, 404);
const noWorkspace = () => json({ error:"Open the workspace before continuing." },409);
const readActions = new Set(["workspace","search","note","backup","download","notes-chat"]);
const writeActions = new Set(["note","task","delete","process","review","verify-ai","restore","notes-chat","dismiss-reminder"]);
const uploadActions = new Set(["extract","transcribe","upload-note"]);

function fail(error) {
  if (error instanceof AppError) return json({ error: error.message }, error.status);
  if (error instanceof z.ZodError) return json({ error: error.issues[0].message }, 422);
  if (error.code === "23505") return json({ error: "A record already exists with those values." }, 409);
  if (error.code === "23503") return json({ error: "A linked record is missing or still in use." }, 409);
  if (error.code === "23514" || error.code === "22P02") return json({ error: "A value did not satisfy the database constraints." }, 422);
  if (["ECONNREFUSED","ETIMEDOUT","ENOTFOUND","28P01","42P01","42501"].includes(error.code)) {
    return json({ error: "The database is unavailable. Check its configuration, permissions and migrations." }, 503);
  }
  console.error("Organiser operation failed", { type: error.name, code: error.code });
  return json({ error: "The operation could not finish. Please retry." }, 500);
}

async function body(request, max, multipart = false) {
  if (Number(request.headers.get("content-length")) > max || !request.body) throw new AppError("Request is empty or exceeds the allowed size.", 413);
  const contentType = request.headers.get("content-type");
  if (!contentType?.startsWith(multipart ? "multipart/form-data;" : "application/json")) {
    throw new AppError("This request has an unsupported content type.", 415);
  }
  const reader = request.body.getReader();
  const parts = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); throw new AppError("The request exceeds the size limit.", 413); }
    parts.push(value);
  }
  try {
    const buffer = Buffer.concat(parts);
    return multipart ? await new Response(buffer,{ headers:{ "Content-Type":contentType } }).formData() : JSON.parse(buffer.toString("utf8"));
  }
  catch { throw new AppError("The request could not be read."); }
}

export async function GET(request, { params }) {
  const denied = accessResponse(request);
  if (denied) return denied;
  const { action } = await params;
  if (!readActions.has(action)) return notFound();
  const workspace = browserWorkspace(request,action === "workspace");
  if (!workspace) return noWorkspace();
  try {
    const query = new URL(request.url).searchParams;
    const database = await db(workspace.key);
    if (action === "workspace") {
      const data = await database.tx(getOrganiser);
      return json({ ...data, database:database.mode, ai:Boolean(process.env.OPENROUTER_API_KEY?.trim()) },200,workspace.cookie);
    }
    if (action === "search") {
      const term = z.string().trim().max(200).parse(query.get("q") || "");
      const scope = z.enum(["notes","tasks"]).nullable().parse(query.get("scope"));
      return json(await database.tx(tx => search(tx,term,scope)));
    }
    if (action === "note") return json(await database.tx(tx => reviewFor(tx, id.parse(query.get("id")))));
    if (action === "notes-chat") return json(await database.tx(tx => chatThread(tx,id.nullable().parse(query.get("id")))));
    if (action === "backup") return json(await database.tx(exportBackup));
    const noteId = id.parse(query.get("id"));
    const note = await database.tx(tx => find(tx, "notes", noteId));
    if (!note.attachment) throw new AppError("There is no original file for this note.", 404);
    const payload = await getOriginal(note.attachment.key);
    return new Response(payload, { headers: { ...headers, "Content-Type":"application/octet-stream",
      "Content-Disposition":"attachment; filename*=UTF-8''" + encodeURIComponent(note.attachment.name).replace(/'/g,"%27") } });
  } catch (error) { return fail(error); }
}

async function useAnonymousAi(database, workspace) {
  if (workspace && process.env.OPENROUTER_API_KEY?.trim()) {
    await database.tx(tx => reserveAnonymousAi(tx,workspace),true);
  }
}

async function upload(request, action, workspace) {
  const form = await body(request, uploadLimit + 425_000, true);
  if (action === "extract") return extractDocument(await validateFile(form.get("file"),"document"));
  if (action === "transcribe") {
    const file = await validateFile(form.get("file"),"audio");
    const database = await db(workspace);
    await useAnonymousAi(database,workspace);
    const content = await transcribe(file,await database.tx(preferences));
    return { content:content.slice(0,noteTextLimit),truncated:content.length > noteTextLimit };
  }

  let data;
  try { data = JSON.parse(form.get("data")); }
  catch { throw new AppError("The note could not be read."); }
  const fields = noteForm.parse(data);
  const kind = z.enum(["audio","document"]).parse(fields.kind);
  if (fields.content.length > noteTextLimit) throw new AppError("Keep the text to 32,000 characters.", 413);
  const original = z.string().trim().min(1).max(noteTextLimit).parse(form.get("original"));
  const file = await validateFile(form.get("file"),kind);
  const database = await db(workspace);
  const attachment = await storeOriginal(file);
  try {
    return await database.tx(tx => saveRecord(tx,"notes",null,{ ...fields,original,attachment }),true);
  } catch (error) {
    await removeOriginal(attachment.key).catch(() => console.error("Could not clean up a failed attachment upload"));
    throw error;
  }
}

export async function POST(request, { params }) {
  const denied = accessResponse(request);
  if (denied) return denied;
  const { action } = await params;
  const workspace = browserWorkspace(request);
  if (!workspace) return noWorkspace();
  try {
    if (workspace.key && ["restore","verify-ai"].includes(action)) return notFound();
    if (uploadActions.has(action)) return json(await upload(request,action,workspace.key));
    if (!writeActions.has(action)) return notFound();
    const database = await db(workspace.key);
    const write = fn => database.tx(fn, true);
    const limit = action === "restore" ? 20 * 1024 * 1024 : action === "notes-chat" ? 16000 : 500000;
    const raw = await body(request, limit);
    if (action === "dismiss-reminder") {
      const input = z.strictObject({ taskId:id, key:z.string().max(120) }).parse(raw);
      return json(await write(tx => dismissReminder(tx,input.taskId,input.key)));
    }
    if (action === "notes-chat") {
      const input = z.strictObject({ id:id.optional(), question:z.string().trim().min(1).max(2000) }).parse(raw);
      const context = await database.tx(tx => chatContext(tx,input.id,input.question));
      if (context.notes.length) await useAnonymousAi(database,workspace.key);
      const response = await respondToQuestion(context);
      return json(await write(tx => saveChatTurn(tx,context,response)));
    }
    if (action === "note") {
      const input = z.object({ id:id.optional(), data:noteForm }).parse(raw);
      const fields = input.id ? input.data : { ...input.data, original:input.data.content };
      return json(await write(tx => saveRecord(tx,"notes",input.id,fields)));
    }
    if (action === "task") {
      const input = z.object({ id:id.optional(), data:taskForm, expected:timestamp.optional(), source:id.optional() }).parse(raw);
      return json(await write(async tx => {
        const task = await saveTask(tx,input.data,input);
        if (input.source) await tx.query("insert into note_task_links values ($1,$2,'') on conflict do nothing", [task.id,input.source]);
        return task;
      }));
    }
    if (action === "delete") {
      const input = z.object({ id, table:z.enum(["tasks","notes"]), confirmed:z.literal(true) }).parse(raw);
      const record = await write(tx => removeRecord(tx,input.table,input.id));
      const cleanup = record.attachment ? await removeOriginal(record.attachment.key).then(() => true, () => false) : true;
      return json({ id:record.id, cleanup });
    }
    if (action === "process") {
      const { id:noteId } = z.object({ id }).parse(raw);
      const context = await database.tx(tx => noteContext(tx,noteId));
      if (context.note.state !== "captured") return json(await database.tx(tx => reviewFor(tx,noteId)));
      await useAnonymousAi(database,workspace.key);
      const output = await analyseNote(context);
      return json(await write(async tx => { await persistReview(tx,context,output); return reviewFor(tx,noteId); }));
    }
    if (action === "review") {
      const input = z.object({ id, selections:z.array(approvalForm).max(40), saveSummary:z.boolean().optional(),
        summary:z.string().max(3500).optional(), discard:z.boolean().optional() }).parse(raw);
      return json(await write(tx => applyReview(tx,input.id,input.selections,input)));
    }
    if (action === "verify-ai") return json(await verifyAi(await database.tx(preferences)));

    const input = z.object({ confirmed:z.literal(true), backup:z.unknown() }).parse(raw);
    if (!input.backup) throw new AppError("Choose a backup to restore.");
    const originals = await write(tx => restoreBackup(tx,input.backup));
    const results = await Promise.allSettled(originals.map(removeOriginal));
    return json({ restored:true, cleanup:results.every(result=>result.status==="fulfilled") });
  } catch (error) { return fail(error); }
}
