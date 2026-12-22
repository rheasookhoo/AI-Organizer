import { daysBetween, isActive, localDate } from "./domain.js";

export const reminderTitles = {
  overdue:"Overdue",
  today:"Due today",
  upcoming:"Approaching deadline",
  stale:"Still open",
};

export function taskReminder(task, day, timezone) {
  if (!isActive(task)) return null;
  const dueIn = task.due_date ? daysBetween(day,task.due_date) : Infinity;
  const created = localDate(timezone,new Date(task.created_at));
  const age = created ? daysBetween(created,day) : 0;
  const kind = dueIn < 0 ? "overdue" : dueIn === 0 ? "today" : dueIn <= 3 ? "upcoming" : age >= 7 ? "stale" : null;
  if (!kind) return null;
  const week = kind === "overdue" ? Math.floor((-dueIn - 1) / 7) : kind === "stale" ? Math.floor(age / 7) : 0;
  const key = ["reminder",task.id,kind,kind === "stale" ? created : task.due_date,week].join("/");
  return {
    key, kind, taskId:task.id, title:task.title, day:task.due_date, days:kind === "stale" ? age : Math.abs(dueIn),
  };
}
