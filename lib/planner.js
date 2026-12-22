import { DateTime } from "luxon";
import { blocking, isActive, priorityFor, priorityRank } from "./domain.js";

export function dailyTodo(tasks, day) {
  const overdue = [];
  const today = [];
  const next = [];
  for (const task of tasks.filter(isActive)) {
    const status = blocking(task, tasks).length ? "blocked" : task.status;
    const entry = { task, rank:priorityFor(task,tasks,day), status };
    if (task.due_date && task.due_date < day) overdue.push(entry);
    else if (task.due_date === day) today.push(entry);
    else if (status !== "blocked" && status !== "waiting") next.push(entry);
  }
  const compare = (a,b) => priorityRank[b.rank.level] - priorityRank[a.rank.level] ||
    (a.task.due_date || "9999").localeCompare(b.task.due_date || "9999") ||
    b.rank.score - a.rank.score || a.task.title.localeCompare(b.task.title);
  return { overdue:overdue.sort(compare), today:today.sort(compare), next:next.sort(compare).slice(0,5) };
}

export const overlaps = (a, b) => Date.parse(a.start_at) < Date.parse(b.end_at) && Date.parse(b.start_at) < Date.parse(a.end_at);

export function createPlan({ day, settings, tasks, events, ranked = [], now = new Date() }) {
  const at = time => DateTime.fromISO(day + "T" + time, { zone: settings.timezone });
  const pending = tasks.filter(task => isActive(task) && !events.some(event => event.task_id === task.id && DateTime.fromISO(event.start_at, { zone: settings.timezone }).toISODate() === day));
  const result = { items: [], unscheduled: [], warnings: [], insight: "" };
  const start = at(settings.work_start);
  const end = at(settings.work_end);
  if (!settings.workdays.includes(start.weekday)) {
    result.warnings.push("This is outside your configured working days.");
    result.unscheduled = pending.map(task => ({ id: task.id, reason: "Non-working day" }));
    return result;
  }
  const occupied = [...events];
  const add = (title, kind, from, minutes, task_id = null) => {
    const item = { title, kind, start_at: from.toUTC().toISO(), end_at: from.plus({ minutes }).toUTC().toISO(), task_id };
    if (minutes < 1 || !from.isValid || from < start || from.plus({ minutes }) > end || occupied.some(event => overlaps(item, event))) return false;
    occupied.push(item);
    result.items.push(item);
    return true;
  };
  const current = Math.ceil((now.getTime() + 60_000) / 300_000) * 300_000;
  const lunch = at(settings.lunch_at);
  if (lunch.toMillis() >= current && settings.lunch_minutes && !add("Lunch break", "break", lunch, settings.lunch_minutes)) {
    result.warnings.push("The preferred lunch time conflicts with a commitment or working hours.");
  }
  const rank = id => ranked.includes(id) ? ranked.indexOf(id) : ranked.length;
  pending.sort((a, b) => {
    const late = task => task.due_date && task.due_date <= day ? 1 : 0;
    return late(b) - late(a) || rank(a.id) - rank(b.id) ||
      (settings.planning_method === "shortest" ? a.estimate - b.estimate : 0) ||
      priorityFor(b, tasks, day).score - priorityFor(a, tasks, day).score;
  });
  const reserved = events.filter(event => ["work", "focus"].includes(event.kind))
    .reduce((total, event) => total + Math.max(0, Math.min(end.toMillis(), Date.parse(event.end_at)) - Math.max(start.toMillis(), Date.parse(event.start_at))) / 60000, 0);
  let remaining = Math.max(0, settings.capacity - reserved);
  for (const task of pending) {
    const prerequisites = blocking(task, tasks);
    if (prerequisites.length || ["blocked", "waiting"].includes(task.status)) {
      result.unscheduled.push({ id: task.id, reason: prerequisites.length ? "Complete " + prerequisites.map(item => item.title).join(", ") + " first" : "Task is " + task.status });
      continue;
    }
    if (task.estimate > remaining) {
      result.unscheduled.push({ id: task.id, reason: "Exceeds remaining workload capacity" });
      continue;
    }
    const focus = task.estimate >= settings.focus_minutes * 2;
    const first = Math.max(start.toMillis(), current);
    const preferred = Math.max(first, at(settings.focus_period).toMillis());
    const trySlots = from => {
      for (let slot = from; slot + task.estimate * 60000 <= end.toMillis(); slot += 5 * 60000) {
        const time = DateTime.fromMillis(slot, { zone: settings.timezone });
        if (add(task.title, focus ? "focus" : "work", time, task.estimate, task.id)) {
          add("Buffer", "buffer", time.plus({ minutes: task.estimate }), settings.buffer_minutes);
          return true;
        }
      }
      return false;
    };
    if (trySlots(focus ? preferred : first) || (focus && preferred > first && trySlots(first))) remaining -= task.estimate;
    else result.unscheduled.push({ id: task.id, reason: "No sufficiently long free time slot" });
  }
  if (result.unscheduled.length) result.warnings.push(result.unscheduled.length + " task(s) need another time or an unblocked prerequisite.");
  result.items.sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at));
  return result;
}
