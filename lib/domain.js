import { DateTime } from "luxon";

export const SETTINGS_ID = "00000000-0000-4000-8000-000000000001";
export const statuses = {
  todo: "To do", in_progress: "In progress", waiting: "Waiting", blocked: "Blocked",
  completed: "Completed", archived: "Archived",
};
export const priorities = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };
export const priorityRank = { low:1, medium:2, high:3, urgent:4 };
export const taskCategories = ["Work","Personal","University","Side Projects"];
export const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const defaults = {
  display_name: "Alex", timezone: "Africa/Johannesburg", locale: "en-ZA", theme: "light",
  workdays: [1, 2, 3, 4, 5], work_start: "08:30", work_end: "17:00",
  lunch_at: "12:30", lunch_minutes: 45, buffer_minutes: 10, capacity: 360,
  focus_minutes: 25, break_minutes: 5, focus_period: "09:00", planning_method: "priority",
  browser_notifications: false, automatic_ai: false, text_model: "", audio_model: "",
};

export function localDate(zone = defaults.timezone, now = new Date()) {
  return DateTime.fromJSDate(now, { zone }).toISODate();
}

export function dateLabel(value, settings = defaults, options = DateTime.DATE_MED) {
  if (!value) return "No date";
  return DateTime.fromISO(String(value), { zone: settings.timezone })
    .setLocale(settings.locale).toLocaleString(options);
}

export function clockLabel(value, settings = defaults) {
  return dateLabel(value, settings, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

export function isActive(task) {
  return !["completed", "archived"].includes(task.status);
}

export function daysBetween(from, to) {
  return DateTime.fromISO(to, {zone:"UTC"}).diff(DateTime.fromISO(from, {zone:"UTC"}), "days").days;
}

export function blocking(task, tasks) {
  return (task.dependencies ?? []).map(id => tasks.find(item => item.id === id))
    .filter(item => item && item.status !== "completed");
}

export function priorityFor(task, tasks, day) {
  const until = task.due_date ? daysBetween(day, task.due_date) : Infinity;
  const outstanding = Math.max(0, daysBetween(task.created_at?.slice(0, 10) || day, day));
  const dependents = tasks.filter(other => isActive(other) && other.dependencies?.includes(task.id)).length;
  const factors = {
    "Deadline urgency": until <= 0 ? 35 : Math.max(0, Math.round(35 - until * 4)),
    Impact: Math.round((task.impact ?? 50) * .25),
    "Downstream dependencies": Math.min(20, dependents * 7),
    "Explicit urgency": Math.round((task.urgency ?? 0) * .10),
    "Days outstanding": Math.min(10, Math.floor(outstanding / 2)),
  };
  const score = Object.values(factors).reduce((a, b) => a + b, 0);
  const recommendation = score >= 75 ? "urgent" : score >= 53 ? "high" : score >= 30 ? "medium" : "low";
  return { score, factors, recommendation, level: task.priority || recommendation };
}

export function reaches(dependencies, from, target, visited = new Set()) {
  if (from === target) return true;
  if (visited.has(from)) return false;
  visited.add(from);
  return (dependencies.get(from) || []).some(next => reaches(dependencies, next, target, visited));
}

export function nextOccurrence(rule, after, anchor) {
  const last = DateTime.fromISO(after, { zone: "UTC" });
  if (rule.kind === "weekdays") {
    for (let offset = 1; offset <= 7; offset++) {
      const next = last.plus({ days: offset });
      if (rule.weekdays.includes(next.weekday)) return next.toISODate();
    }
  }
  if (rule.kind === "monthly") {
    const next = last.plus({ months: rule.interval }).startOf("month");
    return next.set({ day: Math.min(DateTime.fromISO(anchor).day, next.daysInMonth) }).toISODate();
  }
  return last.plus({ days: rule.interval * (rule.kind === "weekly" ? 7 : 1) }).toISODate();
}

export function matchesFilter(task, filter, day, tasks) {
  if (filter === "all") return true;
  if (filter === "completed" || filter === "archived" || filter === "waiting") return task.status === filter;
  if (!isActive(task)) return false;
  if (filter === "overdue") return task.due_date && task.due_date < day;
  if (filter === "today") return task.due_date === day;
  if (filter === "upcoming") return task.due_date && task.due_date > day;
  if (filter === "blocked") return task.status === "blocked" || blocking(task, tasks).length > 0;
  if (filter === "unowned") return !task.owner;
  return true;
}

export function projectProgress(project, tasks) {
  const items = tasks.filter(task => task.project_id === project.id && task.status !== "archived");
  const done = items.filter(task => task.status === "completed").length;
  return { total: items.length, done, percent: items.length ? Math.round(100 * done / items.length) : 0 };
}

export function durationLabel(minutes) {
  if (minutes < 60) return minutes + "m";
  const hours = Math.floor(minutes / 60);
  return hours + "h" + (minutes % 60 ? " " + minutes % 60 + "m" : "");
}

export function periodBounds(day, period, zone) {
  const date = DateTime.fromISO(day, { zone });
  const start = period === "weekly" ? date.startOf("week") : date.startOf("day");
  return { start, end: start.plus({ days: period === "weekly" ? 7 : 1 }) };
}

export function weeklyRecap(tasks, day, timezone) {
  const { start, end } = periodBounds(day,"weekly",timezone);
  const outstanding = tasks.filter(isActive);
  const lastUpcomingDay = DateTime.fromISO(day,{ zone:timezone }).plus({ days:6 }).toISODate();
  const byDeadline = (a,b) => a.due_date.localeCompare(b.due_date) || a.title.localeCompare(b.title);
  return {
    start:start.toISODate(),
    end:end.minus({ days:1 }).toISODate(),
    completed:tasks.filter(task => {
      const stamp = Date.parse(task.completed_at);
      return stamp >= start.toMillis() && stamp < end.toMillis();
    }).sort((a,b) => Date.parse(b.completed_at) - Date.parse(a.completed_at)),
    outstanding:outstanding.length,
    overdue:outstanding.filter(task => task.due_date && task.due_date < day).sort(byDeadline),
    upcoming:outstanding.filter(task => task.due_date && task.due_date >= day && task.due_date <= lastUpcomingDay).sort(byDeadline),
  };
}

export function buildMetrics(data, day, period, settings) {
  const { start, end } = periodBounds(day, period, settings.timezone);
  const inPeriod = stamp => stamp && Date.parse(stamp) >= start.toMillis() && Date.parse(stamp) < end.toMillis();
  const created = data.tasks.filter(task => inPeriod(task.created_at));
  const completed = data.tasks.filter(task => inPeriod(task.completed_at));
  const active = data.tasks.filter(isActive);
  const workload = data.projects.map(project => ({
    name: project.name, minutes: active.filter(task => task.project_id === project.id).reduce((a, task) => a + task.estimate, 0),
    ...projectProgress(project, data.tasks),
  }));
  return {
    created: created.length, completed: completed.length, active: active.length,
    overdue: active.filter(t => t.due_date && t.due_date < day).length,
    blocked: active.filter(t => t.status === "blocked" || blocking(t, data.tasks).length).length,
    rate: created.length ? Math.round(100 * created.filter(task => task.status === "completed").length / created.length) : 0,
    upcoming: active.filter(t => t.due_date > day && daysBetween(day, t.due_date) <= 7).length,
    estimated: completed.reduce((a, t) => a + t.estimate, 0),
    actual: completed.reduce((a, t) => a + t.actual, 0),
    focus: Math.floor(data.focus.filter(item => item.mode !== "break" && inPeriod(item.started_at)).reduce((a, item) => a + item.seconds, 0) / 60),
    workload,
    activity: Array.from({ length: period === "weekly" ? 7 : 1 }, (_, offset) => {
      const date = start.plus({ days: offset });
      const count = (items, field) => items.filter(item => item[field] && DateTime.fromISO(item[field], { zone: settings.timezone }).toISODate() === date.toISODate()).length;
      return { day: date.toFormat("ccc"), created: count(created, "created_at"), completed: count(completed, "completed_at") };
    }),
  };
}
