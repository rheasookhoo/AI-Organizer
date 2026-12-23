import { DateTime } from "luxon";
import { daysBetween, isActive, priorities, priorityFor, priorityRank, projectProgress, statuses, weeklyRecap } from "../domain.js";
import { dailyTodo } from "../planner.js";
import { reminderTitles } from "../reminders.js";

const clip = (value = "", length = 180) => value.slice(0,length);
const occurrences = (text, terms) => terms.reduce((total,term) => total + Number(text.toLowerCase().includes(term)),0);
const firstBy = (values, score, limit) => values.map(value => ({ value,score:score(value) }))
  .sort((a,b) => b.score-a.score).slice(0,limit).map(item => item.value);
const view = (key, title, facts, summary) => ({ key,view:key,title,facts,summary });

const shortcuts = [
  ["plan", /^(?:what should (?:i|we) work on today|plan my day|(?:show|open) (?:my |the )?daily planner)$/],
  ["today", /^(?:what(?:'s| is) due today|(?:show|list) (?:my )?(?:tasks|action items) due today)$/],
  ["tomorrow", /^(?:what(?:'s| is) due tomorrow|(?:show|list) (?:my )?(?:tasks|action items) due tomorrow)$/],
  ["overdue", /^(?:what(?:'s| is) overdue|(?:show|list) (?:my )?overdue (?:tasks|action items))$/],
  ["reports", /^(?:what did (?:we|i) (?:finish|complete) this week|(?:show|open) (?:my |the )?weekly recap)$/],
  ["reminders", /^(?:what reminders do i have|(?:show|list) (?:my |the )?reminders)$/],
];

export function workspaceShortcut(question) {
  const text = question.toLowerCase().replaceAll("’","'").replace(/\s+/g," ").trim().replace(/[?.!]+$/,"").trimEnd();
  return shortcuts.find(([,pattern])=>pattern.test(text))?.[0];
}

function answerList(label, items, limit = 6) {
  return [label+" ("+items.length+")",...items.slice(0,limit).map(item=>"• "+clip(item.title,180)),
    ...(items.length > limit ? ["…and "+(items.length-limit)+" more."] : [])].join("\n");
}

export function answerWorkspaceShortcut(shortcut, { tasks, day, timezone, reminders }) {
  if (shortcut === "reports") {
    const { completed } = weeklyRecap(tasks,day,timezone);
    return { body:completed.length ? answerList("Completed this week",completed) : "No action items have been completed this week.",
      references:[{view:"reports",title:"Weekly recap"}] };
  }
  if (shortcut === "reminders") {
    const items = reminders.map(item=>({title:item.title+" · "+reminderTitles[item.kind]}));
    return { body:items.length ? answerList("Active reminders",items) : "There are no active reminders.",
      references:[{view:"reminders",title:"Reminders"}] };
  }
  if (shortcut === "tomorrow") {
    const date = DateTime.fromISO(day,{zone:timezone}).plus({days:1}).toISODate();
    const due = tasks.filter(task=>isActive(task) && task.due_date===date);
    return { body:due.length ? answerList("Due tomorrow",due) : "Nothing is due tomorrow.",
      references:[{view:"planner",title:"Daily planner"}] };
  }
  const { overdue, today, next } = dailyTodo(tasks,day);
  const groups = [
    { key:"overdue", label:"Overdue", items:overdue, empty:"There are no overdue action items." },
    { key:"today", label:"Due today", items:today, empty:"Nothing is due today." },
    { key:"next", label:"Suggested next", items:next },
  ];
  const selected = groups.filter(group=>shortcut==="plan" ? group.items.length>0 : group.key===shortcut);
  const body = selected.map(({label,items,empty})=>items.length ? answerList(label,items.map(({task})=>task),4) : empty).join("\n\n");
  return { body:body || "There are no actions scheduled or suggested for today.",references:[{view:"planner",title:"Daily planner"}] };
}

export function workspaceQuestion(question) {
  if (/\b(reminders?)\b/i.test(question)) return "reminders";
  if (/\b(?:weekly recap|productivity recap|my progress|our progress)\b/i.test(question) ||
      /\b(?:complet(?:e|ed|ions?)|finish(?:ed)?|done|achieve[ds]?)\b.*\b(?:this|last) week\b/i.test(question)) return "reports";
  if (/\b(?:daily planner|my planner|plan my day|overdue)\b/i.test(question) ||
      /\b(?:work on|focus on|do first|prioriti[sz]e|due|deadlines?)\b.*\b(?:today|tomorrow|next)\b/i.test(question) ||
      /^(?:what(?:['’]s| is) next|what (?:should|do) (?:i|we) do (?:next|first))[?.!\s]*$/i.test(question.trim())) return "planner";
  if (/\b(tasks?|action items?|assignees?|assigned|projects?|categories|deadlines?|due dates?|task status)\b/i.test(question) ||
      /\bwhat(?:['’]s| is| did (?:i|we))\s+(?:due|complete|completed|outstanding|blocked|done)\b/i.test(question)) return "tasks";
  if (/\b(notes?|transcripts?|meeting minutes|uploaded documents?|saved files?)\b/i.test(question)) return "notes";
  return "";
}

function groupedCounts(tasks, label, terms) {
  const groups = new Map();
  for (const task of tasks) {
    const name = label(task);
    if (!groups.has(name)) groups.set(name,{ name,open:0,completed:0,archived:0 });
    const group = groups.get(name);
    group[isActive(task) ? "open" : task.status]++;
  }
  return { total:groups.size,groups:firstBy([...groups.values()],item => occurrences(item.name,terms)*100 + item.open+item.completed,8) };
}

function taskList(items, field) {
  return items.slice(0,8).map(task => ({ title:clip(task.title,100),[field]:task[field] }));
}

export function workspaceSources({ tasks, notes, projects, day, settings, reminders }, question, terms) {
  const scope = workspaceQuestion(question);
  const byId = new Map(tasks.map(task => [task.id,task]));
  const projectNames = new Map(projects.map(project => [project.id,project.name]));
  const open = tasks.filter(isActive);
  const recap = weeklyRecap(tasks,day,settings.timezone);
  const previousWeekDay = DateTime.fromISO(day,{zone:settings.timezone}).minus({weeks:1}).toISODate();
  const lastWeek = weeklyRecap(tasks,previousWeekDay,settings.timezone);
  const plan = dailyTodo(tasks,day);
  const tomorrow = DateTime.fromISO(day,{zone:settings.timezone}).plus({days:1}).toISODate();
  const tomorrowTasks = open.filter(task => task.due_date === tomorrow);
  const dueSoon = open.filter(task => task.due_date && daysBetween(day,task.due_date) <= 7);
  const byStatus = Object.fromEntries(Object.keys(statuses).map(status => [status,tasks.filter(task => task.status===status).length]));
  const match = (task, weight) => occurrences([task.title,task.owner,task.category,projectNames.get(task.project_id),task.description,
    ...task.tags,...task.sources.map(source => source.title)].join(" "),terms)*weight;
  const requestedComplete = /\b(completed|finished|done)\b/i.test(question);
  const requestedDeadline = /\b(overdue|today|tomorrow|due|deadlines?)\b/i.test(question);
  const requestedTomorrow = /\btomorrow\b/i.test(question);
  const prioritiesById = new Map(tasks.map(task => [task.id,priorityFor(task,tasks,day).level]));
  const chosen = firstBy(tasks,task => match(task,30) +
    (requestedComplete ? Number(task.status==="completed")*18 : Number(isActive(task))*4) +
    (requestedDeadline ? Number(isActive(task) && Boolean(task.due_date) && task.due_date<=(requestedTomorrow ? tomorrow : day))*10 : 0) +
    priorityRank[prioritiesById.get(task.id)],24);
  const taskSources = chosen.map(task => {
    const assignee = task.owner || "Unassigned";
    const priority = priorities[prioritiesById.get(task.id)];
    const status = statuses[task.status];
    const due = task.due_date ? "Due " + task.due_date : "No due date";
    return {
      key:"task/"+task.id,view:"tasks",id:task.id,title:task.title,
      summary:[status,assignee,due,priority+" priority"].join(" · "),
      facts:{ status,assignee,due_date:task.due_date,completed_at:task.completed_at,priority,
        project:projectNames.get(task.project_id) || null,category:task.category || null,details:clip(task.description,360),
        tags:task.tags.slice(0,8),estimate_minutes:task.estimate,actual_minutes:task.actual,
        subtasks:task.subtasks.slice(0,6).map(item => ({ title:clip(item.title),done:item.done })),
        checklist:task.checklist.slice(0,6).map(item => ({ title:clip(item.title),done:item.done })),
        prerequisites:task.dependencies.map(id=>byId.get(id)).filter(Boolean).slice(0,6).map(item=>({title:clip(item.title),status:statuses[item.status]})),
        source_notes:task.sources.slice(0,4).map(source=>({ title:source.title, key:"note/"+source.note_id })),
      },
    };
  });
  const projectSources = firstBy(projects,project => occurrences(project.name,terms),8).map(project => {
    const progress = projectProgress(project,tasks);
    return { key:"project/"+project.id,view:"projects",id:project.id,title:project.name,
      facts:{ ...progress,category:project.category,status:project.status,start_date:project.start_date,
        target_date:project.target_date,description:clip(project.description,300) },
      summary:progress.done+" of "+progress.total+" actions done ("+progress.percent+"%)." };
  });
  const categories = groupedCounts(tasks,task=>task.category.trim() || "Uncategorised",terms);
  const assignees = groupedCounts(tasks,task=>task.owner.trim() || "Unassigned",terms);
  const noteStates = Object.fromEntries(["captured","review","processed"].map(state => [state,notes.filter(note=>note.state===state).length]));
  const core = [
    view("tasks","Action items",{
      total:tasks.length,open:open.length,by_status:byStatus,overdue:recap.overdue.length,
      due_today:plan.today.length,due_tomorrow:tomorrowTasks.length,due_soon_including_overdue:dueSoon.length,
      without_due_date:open.filter(task => !task.due_date).length,
      without_assignee:open.filter(task=>!task.owner.trim()).length,projects:projects.length,
      category_counts:categories,assignee_counts:assignees,
    },open.length+" open, "+byStatus.completed+" completed, "+recap.overdue.length+" overdue."),
    view("planner","Daily planner",{
      date:day,overdue:{count:plan.overdue.length,items:taskList(plan.overdue.map(item=>item.task),"due_date")},
      due_today:{count:plan.today.length,items:taskList(plan.today.map(item=>item.task),"due_date")},
      due_tomorrow:{count:tomorrowTasks.length,items:taskList(tomorrowTasks,"due_date")},
      suggested_next_actions:plan.next.map(({task,rank})=>({title:clip(task.title,100),priority:rank.level,due_date:task.due_date})),
    },plan.overdue.length+" overdue and "+plan.today.length+" due today."),
    view("reports","Weekly recap",{
      week_start:recap.start,week_end:recap.end,completed_this_week:{count:recap.completed.length,items:taskList(recap.completed,"completed_at")},
      previous_week:{start:lastWeek.start,end:lastWeek.end,completed:lastWeek.completed.length,items:taskList(lastWeek.completed,"completed_at")},
      outstanding_now:recap.outstanding,overdue:recap.overdue.length,
      upcoming_next_seven_days:{count:recap.upcoming.length,items:taskList(recap.upcoming,"due_date")},
    },recap.completed.length+" completed this week; "+recap.outstanding+" outstanding."),
    view("reminders","Reminders",{
      active:reminders.length,by_kind:Object.fromEntries(Object.keys(reminderTitles).map(kind=>[kind,reminders.filter(item=>item.kind===kind).length])),
      items:reminders.slice(0,10).map(item=>({title:clip(item.title,100),reason:reminderTitles[item.kind],date:item.day,days:item.days})),
    },reminders.length+" active reminders."),
    view("notes","Saved notes",{
      total:notes.length,by_state:noteStates,recent:notes.slice(0,8).map(note=>({ title:clip(note.title,100),kind:note.kind,state:note.state,saved_at:note.created_at })),
    },notes.length+" saved notes."),
  ];
  const linkedNoteIds = [...new Set(chosen.filter(task=>match(task,1)>0).slice(0,5).flatMap(task=>task.sources.map(source=>source.note_id)))].slice(0,8);
  return { core,taskSources,projectSources,linkedNoteIds,scope,totals:{notes:notes.length,tasks:tasks.length,projects:projects.length} };
}
