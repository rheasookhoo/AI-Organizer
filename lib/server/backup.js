import { z } from "zod";
import { AppError, insert, rows, tables } from "./db.js";
import { actionResult, approvalForm, decisionForm, eventForm, id, modelDecision, modelTask, noteClassification, noteForm, projectForm, repeatForm, settingsForm, taskForm, timestamp } from "../validation.js";
import { reaches, SETTINGS_ID } from "../domain.js";

const bases = Object.keys(tables);
const linkTables = ["task_dependencies","note_task_links"];
const record = z.object({ id, created_at: timestamp, updated_at: timestamp }).passthrough();
const links = {
  task_dependencies: z.strictObject({ task_id: id, prerequisite_id: id }),
  note_task_links: z.strictObject({ task_id: id, note_id: id, excerpt: z.string().max(100000) }),
};
const backupSchema = z.strictObject({
  version: z.literal(1), exported_at: timestamp, originals_included: z.literal(false),
  data: z.strictObject(Object.fromEntries([...bases, ...linkTables].map(name => [name, z.array(links[name] || record).max(50000)]))),
});

const fieldsFor = (schema, row) => Object.fromEntries(Object.keys(schema.shape).filter(key => key in row).map(key => [key,row[key]]));
const forms = { projects: projectForm, notes: noteForm, tasks: taskForm, decisions: decisionForm, calendar_events: eventForm };
const planForm = z.strictObject({
  items:z.array(eventForm).max(2000),
  unscheduled:z.array(z.object({id,reason:z.string().max(3000)})).max(50000),
  warnings:z.array(z.string().max(12000)).max(50),
  insight:z.string().max(800),
});
const metricsForm = z.object({
  created:z.int().nonnegative(),completed:z.int().nonnegative(),active:z.int().nonnegative(),overdue:z.int().nonnegative(),
  blocked:z.int().nonnegative(),rate:z.int().min(0).max(100),upcoming:z.int().nonnegative(),
  estimated:z.int().nonnegative(),actual:z.int().nonnegative(),focus:z.int().nonnegative(),
  activity:z.array(z.object({day:z.string().max(20),created:z.int().nonnegative(),completed:z.int().nonnegative()})).max(7),
  workload:z.array(z.object({name:z.string().max(180),minutes:z.int().nonnegative(),total:z.int().nonnegative(),
    done:z.int().nonnegative(),percent:z.int().min(0).max(100)})).max(50000),
});
const referenceForm=z.array(z.strictObject({
  id:id.optional(),view:z.enum(["tasks","projects","knowledge","decisions","notes","planner","reports","reminders"]),
  title:z.string().max(180),excerpt:z.string().max(500).optional(),
})).max(15);
const actionBackupForm=z.array(z.object({expected:timestamp,previous:z.object({id,title:z.string(),start_at:timestamp,end_at:timestamp,task_id:id}).nullable()})
  .passthrough().superRefine(({expected,previous,...fields},context)=>{
    if(!actionResult.safeParse(fields).success)context.addIssue({code:"custom",message:"Invalid command action"});
  })).max(8);

export async function exportBackup(tx) {
  const data = {};
  for (const name of [...bases, ...linkTables]) data[name] = await rows(tx, "select * from " + name);
  data.notes = data.notes.map(note => ({ ...note, attachment: null }));
  for (const entry of data.activity_logs) {
    if (entry.record_type === "notes") {
      for (const key of ["before_value", "after_value"]) if (entry[key]) entry[key].attachment = null;
    }
  }
  return { version: 1, exported_at: new Date().toISOString(), originals_included: false, data };
}

export async function restoreBackup(tx, input) {
  const backup = backupSchema.parse(input);
  const { data } = backup;
  for (const table of bases) {
    for (const row of data[table]) {
      if (Object.keys(row).some(key => !["id","created_at","updated_at",...tables[table].keys].includes(key))) throw new AppError("Backup contains an unexpected field in " + table + ".");
      if (forms[table]) forms[table].parse(fieldsFor(forms[table], row));
    }
  }
  for (const settings of data.settings) {
    if (settings.id !== SETTINGS_ID) throw new AppError("Backup contains an invalid settings identifier.");
    settingsForm.parse(settings.preferences);
  }
  for (const rule of data.recurrence) { repeatForm.parse(rule.pattern); taskForm.parse(rule.template); }
  for (const note of data.notes) z.string().max(100000).parse(note.original);
  for (const run of data.ai_processing_runs) noteClassification.extend({draft_summary:z.string().max(3500).optional()}).parse(run.result);
  for (const suggestion of data.ai_suggestions) {
    const form = suggestion.kind === "task" ? modelTask : modelDecision;
    form.extend({draft:approvalForm.optional()}).parse(suggestion.proposal);
  }
  for (const plan of data.daily_plans) planForm.parse(plan.proposal);
  for (const report of data.reports) metricsForm.parse(report.metrics);
  for (const message of data.ai_messages) {
    referenceForm.parse(message.references_json);
    if (message.action !== null) actionBackupForm.parse(message.action);
  }
  for (const notice of data.notifications) {
    if (typeof notice.destination !== "string" || !/^\/\?view=(tasks|projects|inbox|knowledge|calendar|planner|decisions|reports|focus|command)(?:&id=[a-f0-9-]{36})?$/.test(notice.destination)) {
      throw new AppError("Backup contains an invalid notification destination.");
    }
  }
  const graph = new Map();
  for (const link of data.task_dependencies) {
    if (reaches(graph, link.prerequisite_id, link.task_id)) throw new AppError("Backup contains a circular dependency.");
    graph.set(link.task_id, [...(graph.get(link.task_id) || []), link.prerequisite_id]);
  }
  const attachments = await rows(tx, "select attachment from notes where attachment is not null");
  for (const table of linkTables) await tx.query("delete from " + table);
  for (const table of [...bases].reverse()) await tx.query("delete from " + table);
  for (const table of bases) {
    for (const row of data[table]) {
      await insert(tx, table, table === "notes" ? { ...row, attachment:null } : table === "decisions" ? { ...row, supersedes_id:null } : row, true);
    }
  }
  for (const row of data.decisions) {
    if (row.supersedes_id) await tx.query("update decisions set supersedes_id=$1 where id=$2", [id.parse(row.supersedes_id),row.id]);
  }
  for (const row of data.task_dependencies) await tx.query("insert into task_dependencies values ($1,$2)", [row.task_id,row.prerequisite_id]);
  for (const row of data.note_task_links) await tx.query("insert into note_task_links values ($1,$2,$3)", [row.task_id,row.note_id,row.excerpt]);
  return attachments.map(item => item.attachment.key);
}
