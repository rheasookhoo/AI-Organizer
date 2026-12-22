import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import { AppError, asJson, find, insert, one, rows, update } from "./db.js";
import { SETTINGS_ID, blocking, buildMetrics, isActive, localDate, nextOccurrence, periodBounds, reaches } from "../domain.js";
import { eventForm, getDefaults, taskForm } from "../validation.js";
import { overlaps } from "../planner.js";
import { reminderTitles, taskReminder } from "../reminders.js";

const taskQuery = `select t.*,
  array(select prerequisite_id from task_dependencies where task_id=t.id order by prerequisite_id) as dependencies,
  coalesce((select jsonb_agg(jsonb_build_object('note_id', l.note_id, 'excerpt', l.excerpt, 'title', n.title))
    from note_task_links l join notes n on n.id=l.note_id where l.task_id=t.id), '[]'::jsonb) as sources
  from tasks t`;
export const tasksFrom = tx => rows(tx, taskQuery + " order by t.created_at desc");
export const taskFrom = (tx, id) => one(tx, taskQuery + " where t.id=$1", [id]);
const notesFrom = tx => rows(tx, "select id,title,kind,left(content,300) as preview,summary,project_id,tags,pinned,state,attachment,created_at,updated_at from notes order by created_at desc");

export async function preferences(tx) {
  return { ...getDefaults(), ...(await one(tx, "select preferences from settings where id=$1", [SETTINGS_ID]))?.preferences };
}

export async function audit(tx, table, id, action, before, after, initiator = "manual") {
  return insert(tx, "activity_logs", {
    record_type: table, record_id: id, action, before_value: before, after_value: after, initiator,
  });
}

export async function saveSettings(tx, data) {
  const before = await one(tx, "select * from settings where id=$1", [SETTINGS_ID]);
  const saved = before ? await update(tx, "settings", SETTINGS_ID, { preferences: data })
    : await insert(tx, "settings", { id: SETTINGS_ID, preferences: data });
  await audit(tx, "settings", SETTINGS_ID, "save", before, saved);
  return data;
}

export async function saveTask(tx, data, options = {}) {
  const { id, override = false, initiator = "manual", series = false, repeat, expected } = options;
  const before = id ? await taskFrom(tx, id) : null;
  if (id && !before) throw new AppError("The task no longer exists.", 404);
  if (expected && +new Date(before.updated_at) !== +new Date(expected)) throw new AppError("The task changed. Review its current values first.", 409);
  const taskId = id || randomUUID();
  const { dependencies, ...fields } = data;
  const tasks = await tasksFrom(tx);
  const existing = new Map(tasks.map(task => [task.id, task.dependencies]));
  const prerequisites = [...new Set(dependencies)];
  for (const prerequisite of prerequisites) {
    if (!existing.has(prerequisite)) throw new AppError("A prerequisite no longer exists.", 409);
    if (reaches(existing, prerequisite, taskId)) throw new AppError("This prerequisite would create a circular dependency.");
  }
  if (fields.status === "in_progress" && before?.status !== "in_progress" && !override) {
    const blockers = blocking({ dependencies: prerequisites }, tasks);
    if (blockers.length) throw new AppError("Complete these prerequisites or explicitly override: " + blockers.map(item => item.title).join(", "), 409);
  }
  if (fields.status === "completed") fields.completed_at = before?.completed_at || new Date().toISOString();
  else if (fields.status === "archived") fields.completed_at = before?.completed_at || null;
  else fields.completed_at = null;
  const ruleId = before?.recurrence_id;
  if (repeat && (!before || !ruleId || series)) {
    if (!fields.due_date) throw new AppError("Set a due date for the first recurring occurrence.");
    const template = { ...data, status: "todo", actual: 0 };
    const rule = {
      template, pattern: repeat, anchor: fields.due_date,
      next_on: nextOccurrence(repeat, fields.due_date, fields.due_date), active: true,
    };
    if (ruleId) {
      const previousRule = await find(tx, "recurrence", ruleId);
      if (previousRule.next_on > rule.next_on) rule.next_on = previousRule.next_on;
    }
    const savedRule = ruleId ? await update(tx, "recurrence", ruleId, rule) : await insert(tx, "recurrence", rule);
    fields.recurrence_id = savedRule.id;
    fields.occurrence_on = before?.occurrence_on || fields.due_date;
  } else if (series && ruleId) {
    await update(tx, "recurrence", ruleId, { active: false });
  }
  if (before) await update(tx, "tasks", taskId, fields);
  else await insert(tx, "tasks", { id: taskId, ...fields });
  await tx.query("delete from task_dependencies where task_id=$1", [taskId]);
  for (const prerequisite of prerequisites) await tx.query("insert into task_dependencies values ($1,$2)", [taskId, prerequisite]);
  const after = await taskFrom(tx, taskId);
  await audit(tx, "tasks", taskId, before ? "update" : "create", before, after, initiator);
  return after;
}

export async function recur(tx, day) {
  const rules = await rows(tx, "select * from recurrence where active and next_on <= $1", [day]);
  const tasks = await tasksFrom(tx);
  const ids = new Set(tasks.map(task => task.id));
  for (const rule of rules) {
    let date = rule.next_on;
    for (let count = 0; date <= day && count < 90; count++) {
      const occupied = await one(tx, "select id from tasks where recurrence_id=$1 and occurrence_on=$2", [rule.id, date]);
      if (!occupied) {
        const { dependencies, ...fields } = taskForm.parse(rule.template);
        const instance = await insert(tx, "tasks", { ...fields, due_date: date, recurrence_id: rule.id, occurrence_on: date });
        for (const prerequisite of new Set(dependencies.filter(id => ids.has(id)))) {
          await tx.query("insert into task_dependencies values($1,$2)", [instance.id, prerequisite]);
        }
      }
      date = nextOccurrence(rule.pattern, date, rule.anchor);
    }
    await update(tx, "recurrence", rule.id, { next_on: date });
  }
}

export async function saveRecord(tx, table, id, fields, initiator = "manual") {
  const before = id ? await find(tx, table, id) : null;
  if (table === "notes" && before && before.content !== fields.content && before.state === "review") {
    throw new AppError("Finish or discard the pending review before editing its source text.", 409);
  }
  if (table === "calendar_events") await assertFree(tx, fields, id);
  const after = id ? await update(tx, table, id, fields) : await insert(tx, table, fields);
  await audit(tx, table, after.id, before ? "update" : "create", before, after, initiator);
  return after;
}

export async function removeRecord(tx, table, id) {
  const before = await find(tx, table, id);
  await tx.query("delete from " + table + " where id=$1", [id]);
  await audit(tx, table, id, "delete", before, null);
  return before;
}

export async function assertFree(tx, item, ignoreId = null) {
  const conflict = await one(tx, `select title from calendar_events
      where start_at < $2 and end_at > $1 and id is distinct from $3::uuid limit 1`, [item.start_at, item.end_at, ignoreId]);
  if (conflict) throw new AppError("This block overlaps " + conflict.title + ".", 409);
}

export async function saveFocus(tx, data) {
  const existing = await one(tx, "select * from focus_sessions where id=$1", [data.id]);
  if (existing) return existing;
  const session = await saveRecord(tx, "focus_sessions", null, data);
  if (data.task_id && data.mode !== "break") {
    const task = await find(tx, "tasks", data.task_id);
    const next = await update(tx, "tasks", task.id, { actual: task.actual + Math.round(data.seconds / 60) });
    await audit(tx, "tasks", task.id, "focus_time", task, next);
  }
  return session;
}

export async function getWorkspace(tx, settings) {
  const tasks = await tasksFrom(tx);
  const projects = await rows(tx, "select * from projects order by created_at desc");
  const notes = await notesFrom(tx);
  const events = await rows(tx, "select * from calendar_events order by start_at");
  const decisions = await rows(tx, "select * from decisions order by decision_on desc nulls last, created_at desc");
  const focus = await rows(tx, "select * from focus_sessions order by started_at desc");
  const runs = await rows(tx, `select r.id,r.note_id,r.summary,r.state,r.created_at,n.title,
    (select count(*)::int from ai_suggestions where run_id=r.id and state='pending') as pending
    from ai_processing_runs r join notes n on n.id=r.note_id order by r.created_at desc`);
  const notifications = await rows(tx, "select * from notifications order by created_at desc limit 100");
  const reports = await rows(tx, "select * from reports order by period_start desc, period limit 100");
  const chats = await rows(tx, "select * from ai_conversations order by updated_at desc");
  const recurrence = await rows(tx, "select id,pattern,active,next_on from recurrence order by created_at desc");
  const activity = await rows(tx, `select id,record_type,record_id,action,initiator,undone_at,created_at,
    jsonb_build_object('title',before_value->>'title','name',before_value->>'name') as before_value,
    jsonb_build_object('title',after_value->>'title','name',after_value->>'name') as after_value
    from activity_logs order by created_at desc limit 100`);
  return { tasks, projects, notes, events, decisions, focus, runs, notifications, reports, chats, recurrence, activity, settings };
}

export async function getOrganiser(tx) {
  const { timezone, locale } = await preferences(tx);
  const tasks = await tasksFrom(tx);
  const notes = await notesFrom(tx);
  const projects = await rows(tx, "select id,name from projects order by name");
  const day = localDate(timezone);
  const reminders = await activeReminders(tx,tasks,day,timezone);
  // The private workspace supplies attribution for all of its records.
  return {
    attribution:{ author:"You", owner:"You" },
    tasks, notes, projects, reminders, day, settings:{ timezone, locale },
  };
}

export async function reserveAnonymousAi(tx, workspace) {
  for (const [scope, limit] of [["all",120],[workspace,15]]) {
    const reserved = await one(tx,`insert into anonymous_ai_usage as usage (scope,day,requests)
      values ($1,(now() at time zone 'UTC')::date,1)
      on conflict (scope) do update set day=excluded.day,
        requests=case when usage.day=excluded.day then usage.requests+1 else 1 end
      where usage.day<>excluded.day or usage.requests<$2 returning requests`,[scope,limit]);
    if (!reserved) throw new AppError("The workspace has reached its daily AI limit. Try again tomorrow.",429);
  }
}

async function activeReminders(tx, tasks, day, timezone) {
  const orders = { overdue:0,today:1,upcoming:2,stale:3 };
  const reminders = tasks.map(task => taskReminder(task,day,timezone)).filter(Boolean);
  if (!reminders.length) return [];
  const dismissed = new Set((await rows(tx,"select dedupe from notifications where dedupe=any($1::text[]) and read_at is not null",
    [reminders.map(reminder => reminder.key)])).map(item => item.dedupe));
  return reminders.filter(reminder => !dismissed.has(reminder.key)).sort((a,b) =>
    orders[a.kind] - orders[b.kind] || (a.kind === "upcoming" ? a.days - b.days : b.days - a.days) || a.title.localeCompare(b.title));
}

export async function dismissReminder(tx, taskId, key) {
  const { timezone } = await preferences(tx);
  const task = await find(tx,"tasks",taskId);
  const reminder = taskReminder(task,localDate(timezone),timezone);
  if (reminder?.key !== key) throw new AppError("This reminder changed. Refresh to see the latest reminders.",409);
  await tx.query("insert into notifications (dedupe,title,body,destination,read_at) values ($1,$2,$3,$4,clock_timestamp()) " +
    "on conflict (workspace_key,dedupe) do update set read_at=coalesce(notifications.read_at,excluded.read_at)",
    [key,reminderTitles[reminder.kind],task.title,"/?view=tasks&id="+taskId]);
  return { dismissed:true };
}

export async function refreshNotifications(tx, data, day) {
  const newItems = [];
  for (const task of data.tasks.filter(isActive)) {
    const destination = "/?view=tasks&id=" + task.id;
    const put = (kind, title, body) => newItems.push({ dedupe: [kind, task.id, day].join("/"), title, body, destination });
    const horizon = DateTime.fromISO(day).plus({ days: 3 }).toISODate();
    if (task.due_date && task.due_date <= horizon) {
      const timing = task.due_date < day ? "Overdue" : task.due_date === day ? "Due today" : "Upcoming deadline";
      put("due", timing, task.title);
    }
    const blockedBy = blocking(task, data.tasks);
    if (blockedBy.length || task.status === "blocked") put("blocked", "Blocked task", task.title + (blockedBy.length ? " · " + blockedBy.map(item => item.title).join(", ") : ""));
    if (task.status === "waiting") put("waiting", "Follow-up suggested", task.title + (task.owner ? " · " + task.owner : ""));
  }
  for (const run of data.runs.filter(run => run.state === "pending")) {
    newItems.push({ dedupe: "review/" + run.id, title: "Review AI suggestions", body: run.title, destination: "/?view=inbox&id=" + run.note_id });
  }
  const dayStart = DateTime.fromISO(day, { zone: data.settings.timezone });
  const tasks = new Map(data.tasks.map(task => [task.id, task]));
  for (const event of data.events) {
    const task = tasks.get(event.task_id);
    const end = Date.parse(event.end_at);
    if (task && isActive(task) && end >= dayStart.toMillis() && end < Date.now()) {
      newItems.push({ dedupe:"unfinished/"+event.id, title:"Scheduled task still open", body:task.title,
        destination:"/?view=tasks&id="+task.id });
    }
  }
  for (const event of data.events.filter(event => event.kind === "focus")) {
    const starts = Date.parse(event.start_at);
    if (starts >= Date.now() && starts < dayStart.plus({ days: 1 }).toMillis()) {
      newItems.push({ dedupe: "focus/" + event.id, title: "Focus session scheduled", body: event.title, destination: "/?view=calendar&id=" + event.id });
    }
  }
  const routes = { tasks:"tasks",calendar_events:"calendar",decisions:"decisions" };
  for (const entry of data.activity.filter(item => item.initiator==="ai" && !item.undone_at && Object.hasOwn(routes,item.record_type))) {
    if (Date.parse(entry.created_at) < dayStart.toMillis()) continue;
    newItems.push({ dedupe:"approved/"+entry.id, title:"Approved change applied", body:entry.after_value?.title || entry.record_type.replaceAll("_"," "),
      destination:"/?view="+routes[entry.record_type]+"&id="+entry.record_id });
  }
  if (newItems.length) {
    await tx.query(`insert into notifications (dedupe,title,body,destination)
      select dedupe,title,body,destination from jsonb_to_recordset($1::jsonb)
      as items(dedupe text,title text,body text,destination text) on conflict (workspace_key,dedupe) do nothing`, [asJson(newItems)]);
  }
}

export async function saveReport(tx, data, day, period, observation = "") {
  const periodStart = periodBounds(day, period, data.settings.timezone).start.toISODate();
  const metrics = buildMetrics(data, day, period, data.settings);
  return one(tx, `insert into reports (period,period_start,metrics,observation) values ($1,$2,$3,$4)
    on conflict (workspace_key,period,period_start) do update set metrics=excluded.metrics,
    observation=case when excluded.observation='' then reports.observation else excluded.observation end,
    updated_at=clock_timestamp() returning *`, [period, periodStart, asJson(metrics), observation]);
}

export async function openWorkspace(tx) {
  const settings = await preferences(tx);
  const day = localDate(settings.timezone);
  await recur(tx, day);
  const data = await getWorkspace(tx, settings);
  await refreshNotifications(tx, data, day);
  for (const period of ["daily", "weekly"]) {
    const start = periodBounds(day, period, settings.timezone).start.toISODate();
    if (!data.reports.some(item => item.period === period && item.period_start === start)) data.reports.unshift(await saveReport(tx, data, day, period));
  }
  data.notifications = await rows(tx, "select * from notifications order by created_at desc limit 100");
  return { ...data, day };
}

export async function approvePlan(tx, day, selected) {
  const plan = await one(tx, "select * from daily_plans where day=$1", [day]);
  if (!plan || plan.state !== "pending") throw new AppError("This plan is no longer awaiting approval.", 409);
  const items = selected.map(index => plan.proposal.items[index]);
  if (!items.length || items.some(item => !item)) throw new AppError("Select at least one valid schedule block.");
  const tasks = await tasksFrom(tx);
  for (const entry of items) {
    const item = eventForm.parse(entry);
    if (Date.parse(item.start_at) < Date.now()) throw new AppError("A proposed block is now in the past. Generate a fresh plan.", 409);
    if (item.task_id) {
      const task = tasks.find(task => task.id === item.task_id);
      if (!task || !isActive(task) || blocking(task, tasks).length || ["blocked","waiting"].includes(task.status)) {
        throw new AppError("A proposed task changed. Generate a fresh plan.", 409);
      }
    }
    await saveRecord(tx, "calendar_events", null, { ...item, plan_id: plan.id }, "ai");
  }
  return update(tx, "daily_plans", plan.id, { state: "approved" });
}

export async function undo(tx, id) {
  const entry = await find(tx, "activity_logs", id);
  const table = entry.record_type;
  if (entry.undone_at || entry.initiator !== "ai" || !["tasks","calendar_events","decisions"].includes(table)) {
    throw new AppError("This change cannot be undone here.", 409);
  }
  const current = await find(tx, table, entry.record_id);
  if (+new Date(current.updated_at) !== +new Date(entry.after_value?.updated_at)) {
    throw new AppError("The record has changed since this operation.", 409);
  }
  let after = null;
  if (entry.before_value) {
    if (table === "tasks") {
      const oldDependencies = entry.before_value.dependencies ?? [];
      const others = await tasksFrom(tx);
      const graph = new Map(others.map(item => [item.id, item.dependencies]));
      if (oldDependencies.some(dep => !graph.has(dep) || reaches(graph, dep, current.id))) {
        throw new AppError("The original prerequisites are no longer valid.", 409);
      }
      await tx.query("delete from task_dependencies where task_id=$1", [current.id]);
      for (const dependency of oldDependencies) await tx.query("insert into task_dependencies values($1,$2)", [current.id, dependency]);
    }
    if (table === "calendar_events") await assertFree(tx, entry.before_value, current.id);
    after = await update(tx, table, current.id, entry.before_value);
  } else {
    const downstream = table === "tasks" && await one(tx, `select id from calendar_events where task_id=$1
      union all select id from focus_sessions where task_id=$1
      union all select id from decisions where task_id=$1
      union all select task_id from task_dependencies where prerequisite_id=$1 limit 1`, [current.id]);
    const revised = table === "decisions" && await one(tx, "select id from decisions where supersedes_id=$1", [current.id]);
    if (downstream || revised) throw new AppError("Other records now depend on this change.", 409);
    if (table === "decisions" && current.supersedes_id) throw new AppError("Reconcile this decision from its revision history.", 409);
    await tx.query("delete from " + table + " where id=$1", [current.id]);
  }
  await update(tx, "activity_logs", id, { undone_at: new Date().toISOString() });
  await audit(tx, table, current.id, "undo", current, after);
  return { id };
}
