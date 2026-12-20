import { z } from "zod";
import { DateTime } from "luxon";
import { AppError, db, find, one, rows, update } from "@/lib/server/db";
import { applyCommand, applyReview, analyseNote, command, makePlan, noteContext, persistReview, reviewFor, saveDraft, search } from "@/lib/server/workflows";
import { approvePlan, getWorkspace, openWorkspace, preferences, removeRecord, saveFocus, saveRecord, saveReport, saveSettings, saveTask, taskFrom, undo } from "@/lib/server/store";
import { approvalForm, day, decisionForm, eventForm, focusForm, id, noteForm, projectForm, repeatForm, settingsForm, statuses, taskForm, timestamp } from "@/lib/validation";
import { extractDocument, fileLimit, getOriginal, removeOriginal, storeOriginal, validateFile } from "@/lib/server/files";
import { generate, transcribe, verifyAi } from "@/lib/server/ai";
import { exportBackup, restoreBackup } from "@/lib/server/backup";
import { accessResponse } from "@/lib/server/access";
import { buildMetrics, isActive, localDate } from "@/lib/domain";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };
const json = (data, status = 200) => Response.json(data, { headers, status });
const identifier = z.object({ id });
const recordKinds = z.enum(["tasks","projects","notes","decisions","calendar_events","ai_conversations"]);
const periodOption = z.enum(["daily","weekly"]);
const selected = z.array(approvalForm).max(40);

function fail(error) {
  if (error instanceof AppError) return json({ error: error.message }, error.status);
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    return json({ error: (issue.path.length ? issue.path.join(".") + " — " : "") + issue.message }, 422);
  }
  if (error.code === "23505") return json({ error: "A record already exists with those values." }, 409);
  if (error.code === "23503") return json({ error: "A linked record is missing or still in use." }, 409);
  if (error.code === "23514" || error.code === "22P02") return json({ error: "A value did not satisfy the database constraints." }, 422);
  if (["ECONNREFUSED","ETIMEDOUT","ENOTFOUND","28P01","42P01","42501"].includes(error.code)) {
    return json({ error: "The database is unavailable. Check its configuration, permissions and migrations." }, 503);
  }
  console.error("Organiser operation failed", { type: error.name, code: error.code });
  return json({ error: "The operation could not finish. Please retry." }, 500);
}

async function body(request, max, form = false) {
  if (Number(request.headers.get("content-length")) > max || !request.body) throw new AppError("Request is empty or exceeds the allowed size.", 413);
  const type = request.headers.get("content-type") || "";
  if (!(form ? type.startsWith("multipart/form-data;") : type.startsWith("application/json"))) {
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
    return form ? await new Response(buffer, { headers: { "Content-Type": type } }).formData() : JSON.parse(buffer.toString("utf8"));
  } catch { throw new AppError("The request could not be read."); }
}

export async function GET(request, { params }) {
  const denied = accessResponse(request);
  if (denied) return denied;
  const { action } = await params;
  try {
    const query = new URL(request.url).searchParams;
    const database = await db();
    if (action === "workspace") {
      const data = await database.tx(openWorkspace, true);
      let plan = await makePlan(database, data.day, false, false);
      if (!plan) plan = null;
      return json({ ...data, plan, database: database.mode, ai: Boolean(process.env.OPENROUTER_API_KEY?.trim()) });
    }
    if (action === "search") return json(await database.tx(tx => search(tx, z.string().trim().max(200).parse(query.get("q") || ""))));
    if (action === "note") return json(await database.tx(tx => reviewFor(tx, id.parse(query.get("id")))));
    if (action === "plan") return json(await database.tx(tx => one(tx, "select * from daily_plans where day=$1", [day.parse(query.get("day"))])));
    if (action === "thread") {
      const thread = id.parse(query.get("id"));
      return json(await database.tx(tx => rows(tx, "select * from ai_messages where conversation_id=$1 order by created_at,id", [thread])));
    }
    if (action === "history") {
      const table = recordKinds.parse(query.get("table"));
      const recordId = id.parse(query.get("id"));
      return json(await database.tx(tx => rows(tx, "select * from activity_logs where record_type=$1 and record_id=$2 order by created_at desc limit 100", [table,recordId])));
    }
    if (action === "backup") return json(await database.tx(exportBackup));
    if (action === "download") {
      const noteId = id.parse(query.get("id"));
      const note = await database.tx(tx => find(tx, "notes", noteId));
      if (!note.attachment) throw new AppError("There is no original file for this note.", 404);
      const payload = await getOriginal(note.attachment.key);
      return new Response(payload, { headers: { ...headers, "Content-Type": "application/octet-stream",
        "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(note.attachment.name).replace(/'/g,"%27") } });
    }
    return json({ error: "Unknown endpoint." }, 404);
  } catch (error) { return fail(error); }
}

async function uploaded(action, request, database) {
  const form = await body(request, fileLimit + 450000, true);
  const file = form.get("file");
  if (action === "extract") return extractDocument(file);
  if (action === "transcribe") {
    await validateFile(file, "audio");
    const settings = await database.tx(preferences);
    return { content: await transcribe(file, settings) };
  }
  let fields, raw;
  try { raw = JSON.parse(form.get("data")); } catch { throw new AppError("The capture details could not be read."); }
  fields = noteForm.parse(raw);
  const original = z.string().max(100000).parse(form.get("original") || fields.content);
  if (!["document","audio"].includes(fields.kind)) throw new AppError("Choose Document or Voice for file captures.");
  const attachment = await storeOriginal(await validateFile(file, fields.kind));
  try {
    return await database.tx(tx => saveRecord(tx, "notes", null, { ...fields, original, attachment }), true);
  } catch (error) {
    await removeOriginal(attachment.key).catch(() => {});
    throw error;
  }
}

export async function POST(request, { params }) {
  const denied = accessResponse(request);
  if (denied) return denied;
  const { action } = await params;
  try {
    const database = await db();
    const write = fn => database.tx(fn, true);
    if (["extract","transcribe","upload-note"].includes(action)) return json(await uploaded(action, request, database));
    const raw = await body(request, action === "restore" ? 20 * 1024 * 1024 : 500000);
    if (action === "task") {
      const input = z.object({ id:id.optional(), data:taskForm, override:z.boolean().optional(), expected:timestamp.optional(),
        series:z.boolean().optional(), repeat:repeatForm.nullable().optional(), source:id.optional() }).parse(raw);
      return json(await write(async tx => {
        const task = await saveTask(tx,input.data,input);
        if (input.source) await tx.query("insert into note_task_links values ($1,$2,'') on conflict do nothing", [task.id,input.source]);
        return task;
      }));
    }
    if (action === "bulk") {
      const input = z.object({ ids:z.array(id).min(1).max(200), status:statuses }).parse(raw);
      return json(await write(async tx => {
        for (const taskId of new Set(input.ids)) {
          const task = await taskFrom(tx, taskId);
          if (!task) throw new AppError("A selected task has been removed.", 409);
          const fields = Object.fromEntries(Object.keys(taskForm.shape).map(key => [key, task[key]]));
          await saveTask(tx,taskForm.parse({ ...fields, status:input.status }),{id:taskId});
        }
        return { updated:input.ids.length };
      }));
    }
    const forms = { project:["projects",projectForm], note:["notes",noteForm], decision:["decisions",decisionForm], event:["calendar_events",eventForm] };
    if (Object.hasOwn(forms, action)) {
      const [table, schema] = forms[action];
      const input = z.object({ id:id.optional(), data:schema }).parse(raw);
      const fields = action === "note" && !input.id ? { ...input.data, original:input.data.content } : input.data;
      return json(await write(tx => saveRecord(tx,table,input.id,fields)));
    }
    if (action === "delete") {
      const input = z.object({ id, table:recordKinds, confirmed:z.literal(true) }).parse(raw);
      const record = await write(tx => removeRecord(tx,input.table,input.id));
      const removed = record.attachment ? await removeOriginal(record.attachment.key).then(() => true, () => false) : true;
      return json({ id:record.id, cleanup:removed });
    }
    if (action === "process") {
      const { id } = identifier.parse(raw);
      const context = await database.tx(tx => noteContext(tx,id));
      if (context.note.state === "review") return json(await database.tx(tx => reviewFor(tx,id)));
      const output = await analyseNote(context);
      return json(await write(async tx => { await persistReview(tx,context,output); return reviewFor(tx,id); }));
    }
    if (action === "draft") {
      const input = z.object({ id, selections:selected, summary:z.string().max(3500).optional() }).parse(raw);
      return json(await write(tx => saveDraft(tx,input.id,input.selections,input.summary)));
    }
    if (action === "review") {
      const input = z.object({ id, selections:selected, saveSummary:z.boolean().optional(), summary:z.string().max(3500).optional(), discard:z.boolean().optional() }).parse(raw);
      return json(await write(tx => applyReview(tx,input.id,input.selections,input)));
    }
    if (action === "plan") {
      const input = z.object({ day, ai:z.boolean().default(false) }).parse(raw);
      return json(await makePlan(database,input.day,input.ai,true));
    }
    if (action === "approve-plan") {
      const input = z.object({ day, indices:z.array(z.int().min(0).max(2000)).min(1) }).parse(raw);
      return json(await write(tx => approvePlan(tx,input.day,[...new Set(input.indices)])));
    }
    if (action === "dismiss-plan") {
      const { day } = z.object({ day }).parse(raw);
      return json(await write(async tx => {
        const plan = await one(tx,"select id from daily_plans where day=$1 and state='pending'",[day]);
        if (!plan) throw new AppError("There is no pending plan for this day.",409);
        return update(tx,"daily_plans",plan.id,{state:"dismissed"});
      }));
    }
    if (action === "focus") return json(await write(tx => saveFocus(tx,focusForm.parse(raw))));
    if (action === "settings") return json(await write(tx => saveSettings(tx,settingsForm.parse(raw))));
    if (action === "verify-ai") return json(await verifyAi(await database.tx(preferences)));
    if (action === "chat") {
      const input = z.object({ id: id.nullable(), message:z.string().trim().min(1).max(6000) }).parse(raw);
      return json(await command(database,input.id,input.message));
    }
    if (action === "approve-command") {
      const input = z.object({ id, approve:z.boolean() }).parse(raw);
      return json(await write(tx => applyCommand(tx,input.id,input.approve)));
    }
    if (action === "undo") return json(await write(tx => undo(tx,identifier.parse(raw).id)));
    if (action === "notifications") {
      const input = z.object({ ids:z.array(id).max(100) }).parse(raw);
      return json(await write(tx => rows(tx,"update notifications set read_at=coalesce(read_at,now()) where id=any($1::uuid[]) returning id",[input.ids])));
    }
    if (action === "report") {
      const input = z.object({ day, period:periodOption, ai:z.boolean().default(false) }).parse(raw);
      const data = await database.tx(async tx => getWorkspace(tx,await preferences(tx)));
      const observation = input.ai ? (await generate("report", { day:input.day, period:input.period,
        metrics:buildMetrics(data,input.day,input.period,data.settings) }, data.settings)).result.text : "";
      return json(await write(tx => saveReport(tx,data,input.day,input.period,observation)));
    }
    if (action === "briefing") {
      const data = await database.tx(async tx => getWorkspace(tx,await preferences(tx)));
      const today = localDate(data.settings.timezone);
      const tasks = data.tasks.filter(task => isActive(task) && (task.due_date <= today && task.due_date || ["blocked","waiting"].includes(task.status)));
      const focus = DateTime.fromISO(today, { zone:data.settings.timezone });
      const output = await generate("briefing", { date:today,
        tasks:tasks.slice(0,30).map(({title,owner,due_date,status,priority}) => ({title,owner,due_date,status,priority})),
        schedule:data.events.filter(event => Date.parse(event.start_at) >= focus.toMillis() && Date.parse(event.start_at) < focus.plus({days:1}).toMillis()).slice(0,15).map(({title,start_at,end_at})=>({title,start_at,end_at})),
        pending_reviews:data.runs.filter(run=>run.state==="pending").length },data.settings);
      return json(output.result);
    }
    if (action === "followup") {
      const input = identifier.parse(raw);
      const context = await database.tx(async tx => ({ task:await find(tx,"tasks",input.id), settings:await preferences(tx) }));
      const {title,description,owner,due_date} = context.task;
      return json((await generate("followup",{title,description:description.slice(0,1500),owner,due_date},context.settings)).result);
    }
    if (action === "restore" || action === "clear") {
      const input = z.object({ confirmed:z.literal(true), backup:z.unknown().optional() }).parse(raw);
      const originals = await write(async tx => {
        const backup = action === "restore" ? input.backup : await exportBackup(tx);
        if (action === "clear") for (const key of Object.keys(backup.data)) backup.data[key] = [];
        return restoreBackup(tx,backup);
      });
      const results = await Promise.allSettled(originals.map(removeOriginal));
      return json({ restored:action === "restore", cleanup:results.every(result=>result.status==="fulfilled") });
    }
    return json({ error: "Unknown endpoint." }, 404);
  } catch (error) { return fail(error); }
}
