import { z } from "zod";
import { defaults, taskCategories } from "./domain.js";

export const id = z.uuid();
export const day = z.iso.date();
export const timestamp = z.iso.datetime({ offset: true });
export const title = z.string().trim().min(1).max(180);
export const text = z.string().max(100_000);
export const statuses = z.enum(["todo","in_progress","waiting","blocked","completed","archived"]);
export const priority = z.enum(["low","medium","high","urgent"]);
const shorts = z.array(z.string().trim().min(1).max(60)).max(20);
const bits = z.array(z.object({ title, done: z.boolean() })).max(50);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const zone = z.string().max(80).refine(value => {
  try { new Intl.DateTimeFormat("en-ZA", { timeZone: value }); return true; } catch { return false; }
}, "Choose a valid IANA timezone");

export const settingsForm = z.strictObject({
  display_name: z.string().trim().min(1).max(40), timezone: zone, locale: z.enum(["en-ZA","en-GB","en-US"]),
  theme: z.enum(["light","dark","system"]), workdays: z.array(z.int().min(1).max(7)).min(1).max(7),
  work_start: clock, work_end: clock, lunch_at: clock,
  lunch_minutes: z.int().min(0).max(120), buffer_minutes: z.int().min(0).max(60),
  capacity: z.int().min(15).max(1440), focus_minutes: z.int().min(1).max(180), break_minutes: z.int().min(1).max(120),
  focus_period: clock, planning_method: z.enum(["priority","shortest"]),
  browser_notifications: z.boolean(), automatic_ai: z.boolean(),
  text_model: z.string().max(140).regex(/^[\w./:-]*$/), audio_model: z.string().max(140).regex(/^[\w./:-]*$/),
}).refine(value => value.work_start < value.work_end, { path: ["work_end"], message: "Work end must follow work start" });

export const repeatForm = z.strictObject({
  kind: z.enum(["daily","weekly","monthly","custom","weekdays"]),
  interval: z.int().min(1).max(365),
  weekdays: z.array(z.int().min(1).max(7)).max(7),
}).refine(rule => rule.kind !== "weekdays" || rule.weekdays.length > 0, "Select at least one weekday");

export const taskForm = z.strictObject({
  title, description: z.string().max(12000).default(""), project_id: id.nullable().default(null),
  // The existing owner field stores the assignee named in a note or entered manually.
  category: z.string().max(80).default(""), owner: z.string().max(100).default(""),
  priority: priority.nullable().default(null), impact: z.int().min(0).max(100).default(50),
  urgency: z.int().min(0).max(100).default(0), status: statuses.default("todo"),
  due_date: day.nullable().default(null), estimate: z.int().min(1).max(1440).default(30),
  actual: z.int().min(0).max(1000000).default(0), tags: shorts.default([]),
  subtasks: bits.default([]), checklist: bits.default([]), dependencies: z.array(id).max(50).default([]),
});
export const projectForm = z.strictObject({
  name: title, description: z.string().max(12000).default(""), category: z.string().max(80).default(""),
  colour: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#5548df"),
  status: z.enum(["active","paused","completed","archived"]).default("active"),
  start_date: day.nullable().default(null), target_date: day.nullable().default(null),
}).refine(value => !value.start_date || !value.target_date || value.start_date <= value.target_date,
  { path: ["target_date"], message: "Target date must follow the start date" });
export const noteForm = z.strictObject({
  title, kind: z.enum(["note","brainstorm","quick","document","audio"]),
  content: text.refine(value => value.trim().length > 0, "Enter some text"),
  project_id: id.nullable().default(null), tags: shorts.default([]), pinned: z.boolean().default(false),
});
export const decisionForm = z.strictObject({
  title, description: z.string().max(12000).default(""), decision_on: day.nullable().default(null),
  project_id: id.nullable().default(null), people: shorts.default([]), note_id: id.nullable().default(null),
  task_id: id.nullable().default(null), status: z.enum(["proposed","confirmed","superseded","rejected"]).default("confirmed"),
});
export const eventForm = z.strictObject({
  title, start_at: timestamp, end_at: timestamp, kind: z.enum(["personal","work","focus","break","buffer"]),
  task_id: id.nullable().default(null),
}).refine(value => Date.parse(value.start_at) < Date.parse(value.end_at), { path: ["end_at"], message: "End time must follow start time" });
export const focusForm = z.strictObject({
  id, task_id: id.nullable(), started_at: timestamp, ended_at: timestamp,
  seconds: z.int().min(1).max(86400), mode: z.enum(["pomodoro","custom","stopwatch","break"]),
}).refine(value => Date.parse(value.ended_at) - Date.parse(value.started_at) + 1000 >= value.seconds * 1000,
  "Focus duration exceeds the elapsed time");

export const modelTask = z.strictObject({
  title, description: z.string().max(4000), owner: z.string().max(100), owner_source: z.enum(["explicit","suggested","missing"]),
  due_date: day.nullable(), deadline_source: z.enum(["explicit","missing"]), deadline_question: z.string().max(280),
  project_id: id.nullable(), new_project: z.string().max(180), priority:priority.nullable(),
  category: z.enum(taskCategories).nullable().optional(),
  impact: z.int().min(0).max(100), urgency: z.int().min(0).max(100), estimate: z.int().min(1).max(1440),
  tags: shorts, excerpt: z.string().max(2500), dependency_ids: z.array(id).max(20),
  prerequisite_titles: z.array(title).max(20), duplicate_id: id.nullable(),
  match: z.enum(["new","duplicate","update","conflict","completed"]), reason: z.string().max(500),
});
export const modelDecision = z.strictObject({
  title, description: z.string().max(4000), decision_on: day.nullable(), project_id: id.nullable(),
  people: shorts, excerpt: z.string().max(2500), conflict_id: id.nullable(), certainty: z.enum(["explicit","inferred"]),
});
export const noteClassification = z.strictObject({
  tags: shorts, items: z.array(z.strictObject({
    kind: z.enum(["idea","reminder","question","reference","project"]),
    content: z.string().min(1).max(500), excerpt: z.string().max(1200),
  })).max(25),
});
export const noteResult = noteClassification.extend({
  summary: z.string().max(3500), tasks: z.array(modelTask).max(25), decisions: z.array(modelDecision).max(15),
});
export const noteExtraction = z.strictObject({
  summary: z.string().trim().min(1).max(1200),
  tasks: z.array(z.strictObject({
    title, description: z.string().max(1600), owner: z.string().trim().max(100).nullable(),
    due_date: day.nullable(), deadline_excerpt: z.string().trim().max(300).nullable(),
    priority: priority.nullable(), category: z.enum(taskCategories).nullable(), excerpt: z.string().trim().min(1).max(1600),
  })).max(25),
});
export const commentaryResult = z.strictObject({ text: z.string().min(1).max(3500) });
export const rankingResult = z.strictObject({ ranked: z.array(id).max(70), reason: z.string().max(800) });
export const actionResult = z.strictObject({
  kind: z.enum(["complete_task","schedule_task"]), task_id: id, title,
  start_at: timestamp.nullable(), end_at: timestamp.nullable(),
}).refine(action => action.kind === "complete_task" || (
  action.start_at && action.end_at && Date.parse(action.start_at) < Date.parse(action.end_at)
), "Supply a valid schedule window");
export const chatResult = z.strictObject({
  answer: z.string().min(1).max(8000), references: z.array(id).max(15),
  actions: z.array(actionResult).max(8),
});
export const workspaceAnswer = z.strictObject({
  status:z.enum(["grounded","outside_workspace","insufficient_context"]),
  answer: z.string().trim().min(1).max(5000).nullable(),
  references: z.array(z.strictObject({ source_key:z.string().min(1).max(64),excerpt:z.string().trim().min(1).max(500).nullable() })).max(6),
});

export const approvalForm = z.strictObject({
  id, mode: z.enum(["create","update","merge","reject"]),
  task: taskForm.optional(), decision: decisionForm.optional(), new_project: title.optional(),
  existing_id: id.optional(), expected_at: timestamp.optional(), same_run: z.array(id).max(20).default([]),
});

export function getDefaults() {
  const zoneCheck = zone.safeParse(process.env.APP_TIMEZONE);
  return { ...defaults, ...(zoneCheck.success ? { timezone: zoneCheck.data } : {}) };
}
