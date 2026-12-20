import { DateTime } from "luxon";
import { AppError, find, insert, one, rows, update } from "./db.js";
import { actionResult, decisionForm, taskForm } from "../validation.js";
import { generate } from "./ai.js";
import { audit, getWorkspace, preferences, saveRecord, saveTask, taskFrom, tasksFrom } from "./store.js";
import { blocking, isActive, localDate, priorityFor } from "../domain.js";
import { createPlan } from "../planner.js";

const sameStamp = (a, b) => +new Date(a) === +new Date(b);
const normal = value => value.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim();

export function similarity(a, b) {
  const left = normal(a);
  const right = normal(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  const terms = text => new Set(text.split(" ").filter(term => term.length > 2 && !["the","and","for","with"].includes(term)));
  const first = terms(left);
  const second = terms(right);
  return [...first].filter(term => second.has(term)).length / (new Set([...first, ...second]).size || 1);
}

export async function noteContext(tx, id) {
  const note = await find(tx, "notes", id);
  const settings = await preferences(tx);
  const tasks = await tasksFrom(tx);
  const projects = await rows(tx, "select id,name,description,category from projects where status != 'archived' order by updated_at desc limit 50");
  const decisions = await rows(tx, "select id,title,description,status,decision_on,project_id from decisions order by updated_at desc limit 80");
  return { note, settings, tasks, projects, decisions };
}

export async function analyseNote(context, ai = generate) {
  const { note, settings, tasks, projects, decisions } = context;
  if (note.content.length > 32000) throw new AppError("Select or edit the relevant text to 32,000 characters before AI processing. The original is stored separately.", 413);
  const tokens = new Set(normal(note.content).split(" "));
  const rank = title => normal(title).split(" ").filter(word => word.length > 3 && tokens.has(word)).length;
  const relevant = items => [...items].sort((a, b) => rank(b.title || b.name) - rank(a.title || a.name));
  const focusTasks = relevant(tasks).slice(0, 65);
  const focusProjects = relevant(projects).slice(0, 24);
  const focusDecisions = relevant(decisions).slice(0, 24);
  return ai("note", {
    captured_day: DateTime.fromISO(new Date(note.created_at).toISOString(), { zone: settings.timezone }).toISODate(),
    timezone: settings.timezone, suggested_default_owner: settings.display_name,
    note: { kind: note.kind, title: note.title, content: note.content },
    tasks: focusTasks.map(({ id,title,description,project_id,owner,due_date,status,dependencies }) => ({ id,title,description:description.slice(0,260),project_id,owner,due_date,status,dependencies })),
    projects: focusProjects.map(({ id,name,category,description }) => ({ id,name,category,description: description.slice(0,160) })),
    decisions: focusDecisions.map(({ id,title,description,decision_on,status,project_id }) => ({ id,title,description:description.slice(0,260),decision_on,status,project_id })),
  }, settings);
}

export async function persistReview(tx, context, output) {
  const fresh = await find(tx, "notes", context.note.id);
  if (!sameStamp(fresh.updated_at, context.note.updated_at)) throw new AppError("This note changed while the AI was working. Process the latest text again.", 409);
  const pending = await one(tx, "select * from ai_processing_runs where note_id=$1 and state='pending'", [fresh.id]);
  if (pending) return pending;
  const { result, model } = output;
  const excerpt = value => value && fresh.content.includes(value) ? value : "";
  const projectIds = new Set(context.projects.map(project => project.id));
  const decisionIds = new Set(context.decisions.map(item => item.id));
  const taskIds = new Set(context.tasks.map(task => task.id));
  const compact = { tags: result.tags, items: result.items.map(item => ({ ...item, excerpt: excerpt(item.excerpt) })) };
  const run = await insert(tx, "ai_processing_runs", { note_id: fresh.id, summary: result.summary, result: compact, model });
  for (const item of result.tasks) {
    const support = excerpt(item.excerpt);
    const candidate = context.tasks.reduce((best, task) => {
      const score = similarity(task.title, item.title);
      return score > best.score ? { score, task } : best;
    }, { score: 0, task: null });
    const existing = context.tasks.find(task => task.id === item.duplicate_id) || (candidate.score >= .66 ? candidate.task : null);
    const explicitOwner = item.owner_source === "explicit" && support && normal(support).includes(normal(item.owner)) && item.owner;
    const explicitDue = item.deadline_source === "explicit" && Boolean(support) && Boolean(item.due_date);
    const proposal = {
      ...item, excerpt: support, project_id: projectIds.has(item.project_id) ? item.project_id : null,
      dependency_ids: item.dependency_ids.filter(id => taskIds.has(id)),
      owner_source: explicitOwner ? "explicit" : item.owner ? "suggested" : "missing",
      due_date: explicitDue ? item.due_date : null, deadline_source: explicitDue ? "explicit" : "missing",
      deadline_question: !explicitDue ? item.deadline_question || "When should this task be due?" : "",
      duplicate_id: existing?.id || null,
      match: existing ? existing.status === "completed" ? "completed" : item.match === "new" ? "duplicate" : item.match : "new",
    };
    await insert(tx, "ai_suggestions", { run_id: run.id, kind: "task", proposal });
  }
  for (const item of result.decisions) {
    const support = excerpt(item.excerpt);
    await insert(tx, "ai_suggestions", { run_id: run.id, kind: "decision", proposal: {
      ...item, excerpt: support, project_id: projectIds.has(item.project_id) ? item.project_id : null,
      conflict_id: decisionIds.has(item.conflict_id) ? item.conflict_id : null, certainty: support ? item.certainty : "inferred",
    } });
  }
  await update(tx, "notes", fresh.id, { state: "review" });
  return run;
}

export async function reviewFor(tx, noteId) {
  const note = await find(tx, "notes", noteId);
  const run = await one(tx, "select * from ai_processing_runs where note_id=$1 order by created_at desc limit 1", [noteId]);
  const suggestions = run ? await rows(tx, "select * from ai_suggestions where run_id=$1 order by created_at,id", [run.id]) : [];
  const linked = await rows(tx, "select t.id,t.title,l.excerpt from note_task_links l join tasks t on t.id=l.task_id where l.note_id=$1", [noteId]);
  return { note, run, suggestions, linked };
}

export async function saveDraft(tx, noteId, values, summary) {
  const run = await one(tx, "select * from ai_processing_runs where note_id=$1 and state='pending'", [noteId]);
  if (!run) throw new AppError("There is no pending review.", 409);
  for (const value of values) {
    const row = await find(tx, "ai_suggestions", value.id);
    if (row.run_id !== run.id || row.state !== "pending") throw new AppError("A suggestion is no longer pending.", 409);
    await update(tx, "ai_suggestions", row.id, { proposal: { ...row.proposal, draft: value } });
  }
  if (summary !== undefined) await update(tx, "ai_processing_runs", run.id, { result: { ...run.result, draft_summary:summary } });
  return { id: run.id };
}

async function selectedProject(tx, values, initiator) {
  if (!values.new_project) return null;
  const existing = await one(tx, "select * from projects where lower(name)=lower($1)", [values.new_project]);
  return existing || saveRecord(tx, "projects", null, { name: values.new_project }, initiator);
}

export async function applyReview(tx, noteId, selections, options = {}) {
  const note = await find(tx, "notes", noteId);
  const run = await one(tx, "select * from ai_processing_runs where note_id=$1 and state='pending'", [noteId]);
  if (!run) throw new AppError("This review has already been closed.", 409);
  if (options.discard) {
    await tx.query("update ai_suggestions set state='rejected',updated_at=clock_timestamp() where run_id=$1 and state='pending'", [run.id]);
    await update(tx, "ai_processing_runs", run.id, { state: "closed" });
    await update(tx, "notes", noteId, { state: note.summary ? "processed" : "captured" });
    return { approved: 0 };
  }
  const candidates = await rows(tx, "select * from ai_suggestions where run_id=$1", [run.id]);
  const map = new Map(candidates.map(row => [row.id, row]));
  const selectionMap = new Map(selections.map(value => [value.id, value]));
  if (selectionMap.size !== selections.length) throw new AppError("Each suggestion can be applied only once.");
  let approved = 0;
  const visiting = new Set();
  const applied = new Map(candidates.filter(row => row.kind === "task" && row.state === "approved").map(row => [row.id, row.record_id]));

  async function apply(value) {
    if (applied.has(value.id)) return;
    const suggestion = map.get(value.id);
    if (!suggestion || suggestion.state !== "pending") throw new AppError("A selected suggestion has already been resolved.", 409);
    if (value.mode === "reject") {
      await update(tx, "ai_suggestions", suggestion.id, { state: "rejected" });
      return;
    }
    if (visiting.has(value.id)) throw new AppError("The selected suggestions form a circular dependency.");
    visiting.add(value.id);
    const extra = [];
    for (const prerequisiteId of value.same_run) {
      const selected = selectionMap.get(prerequisiteId);
      if (!applied.has(prerequisiteId) && selected?.task && selected.mode !== "reject") await apply(selected);
      if (!applied.get(prerequisiteId)) throw new AppError("Approve the prerequisite suggestion first or remove the dependency.", 409);
      extra.push(applied.get(prerequisiteId));
    }
    const project = await selectedProject(tx, value, "ai");
    let record;
    if (suggestion.kind === "task" && value.task) {
      let fields = { ...value.task, dependencies: [...new Set([...value.task.dependencies, ...extra])] };
      const target = value.mode === "create" ? null : value.existing_id;
      if (!target && value.mode !== "create") throw new AppError("Select the existing task to reconcile.");
      if (target) {
        const old = await taskFrom(tx, target);
        if (!old || !value.expected_at || !sameStamp(old.updated_at, value.expected_at)) throw new AppError("The existing task changed. Refresh the review and check its current values.", 409);
        if (value.mode === "merge") {
          fields = { ...fields,
            description: [...new Set([old.description, fields.description].filter(Boolean))].join("\n\n").slice(0,12000),
            tags: [...new Set([...old.tags, ...fields.tags])].slice(0,20),
            dependencies: [...new Set([...old.dependencies, ...fields.dependencies])],
            subtasks: old.subtasks, checklist: old.checklist, actual: old.actual,
          };
        }
        if (old.priority && fields.priority === null) fields.priority = old.priority;
      }
      if (project) fields.project_id = project.id;
      record = await saveTask(tx, taskForm.parse(fields), { id: target, initiator: "ai", expected: value.expected_at });
      await tx.query(`insert into note_task_links (task_id,note_id,excerpt) values ($1,$2,$3)
        on conflict (task_id,note_id) do update set excerpt=case when note_task_links.excerpt='' then excluded.excerpt else note_task_links.excerpt end`,
      [record.id, note.id, suggestion.proposal.excerpt]);
      applied.set(value.id, record.id);
    } else if (suggestion.kind === "decision" && value.decision) {
      const fields = decisionForm.parse({ ...value.decision, note_id: note.id, ...(project ? { project_id: project.id } : {}) });
      const prior = value.mode === "create" ? null : value.existing_id;
      if (prior) {
        const old = await find(tx, "decisions", prior);
        if (!value.expected_at || !sameStamp(old.updated_at, value.expected_at)) throw new AppError("The prior decision changed. Refresh and review it again.", 409);
        const superseded = await update(tx, "decisions", prior, { status: "superseded" });
        await audit(tx, "decisions", prior, "supersede", old, superseded, "ai");
      }
      record = await saveRecord(tx, "decisions", null, { ...fields, excerpt: suggestion.proposal.excerpt, supersedes_id: prior }, "ai");
    } else throw new AppError("The review fields do not match the suggestion.");
    await update(tx, "ai_suggestions", suggestion.id, { state: "approved", record_id: record.id });
    visiting.delete(value.id);
    approved++;
  }

  for (const value of selections) await apply(value);
  if (options.saveSummary) {
    const after = await update(tx, "notes", note.id, { summary: options.summary ?? run.summary,
      tags: [...new Set([...note.tags, ...run.result.tags])].slice(0,20) });
    await audit(tx, "notes", note.id, "approve_summary", note, after, "ai");
  }
  const remaining = await one(tx, "select count(*)::int as count from ai_suggestions where run_id=$1 and state='pending'", [run.id]);
  if (!remaining.count) {
    await update(tx, "ai_processing_runs", run.id, { state: "closed" });
    await update(tx, "notes", note.id, { state: "processed" });
  }
  return { approved, remaining: remaining.count };
}

export async function search(tx, query) {
  const terms = query.trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const snippets = await rows(tx, `with candidates as (
    select id,'tasks' as view,title,left(description,200) as detail,concat_ws(' ',title,description,owner,category,array_to_string(tags,' ')) as hay,updated_at,
      to_tsvector('english',title || ' ' || description || ' ' || owner) @@ websearch_to_tsquery('english',$1) as fts from tasks
    union all select id,'projects',name,left(description,200),concat_ws(' ',name,description,category),updated_at,false from projects
    union all select id,'knowledge',title,left(coalesce(nullif(summary,''),content),200), concat_ws(' ',title,content,summary,attachment->>'name',array_to_string(tags,' ')),updated_at,
      to_tsvector('english',title || ' ' || content || ' ' || summary) @@ websearch_to_tsquery('english',$1) from notes
    union all select id,'decisions',title,left(description,200),concat_ws(' ',title,description,array_to_string(people,' ')),updated_at,
      to_tsvector('english',title || ' ' || description) @@ websearch_to_tsquery('english',$1) from decisions
    union all select c.id,'command',c.title,left(m.body,200),concat_ws(' ',c.title,m.body),m.updated_at,false
      from ai_conversations c left join ai_messages m on c.id=m.conversation_id
    ), matched as (
      select distinct on (id,view) id,view,title,detail,updated_at,
        case when position(lower($1) in lower(title)) > 0 then 4
          when fts then 3 when position(lower($1) in lower(hay)) > 0 then 2 else 1 end as rank
      from candidates where fts or not exists (select 1 from unnest($2::text[]) as words(word) where position(lower(word) in lower(hay))=0)
      order by id,view,rank desc, updated_at desc
    ) select id,view,title,detail from matched order by rank desc,updated_at desc limit 35`, [query, terms]);
  return snippets;
}

export async function makePlan(database, day, useAi, regenerate) {
  const context = await database.tx(async tx => {
    const existing = await one(tx, "select * from daily_plans where day=$1", [day]);
    const settings = await preferences(tx);
    return { existing, ...(await getWorkspace(tx, settings)) };
  });
  if (context.existing && !regenerate) return context.existing;
  let ranked = [], insight = "";
  if (useAi) {
    const relevant = context.tasks.filter(isActive).sort((a,b) => priorityFor(b,context.tasks,day).score-priorityFor(a,context.tasks,day).score).slice(0,60);
    const answer = await generate("planner", { day, settings: {
      workdays: context.settings.workdays, work_start: context.settings.work_start, work_end: context.settings.work_end,
      capacity: context.settings.capacity, focus_period: context.settings.focus_period,
    }, focus_minutes_recent: context.focus.slice(0,10).map(item => Math.round(item.seconds / 60)),
    tasks: relevant.map(({id,title,status,due_date,estimate,dependencies,priority}) => ({id,title,status,due_date,estimate,dependencies,priority})) }, context.settings);
    ranked = answer.result.ranked;
    insight = answer.result.reason;
  }
  return database.tx(async tx => {
    const current = await one(tx, "select * from daily_plans where day=$1", [day]);
    if (current && !regenerate) return current;
    const settings = await preferences(tx);
    const tasks = await tasksFrom(tx);
    const date = DateTime.fromISO(day, { zone: settings.timezone });
    const events = await rows(tx, "select * from calendar_events where start_at < $2 and end_at > $1", [date.toISO(), date.plus({ days: 1 }).toISO()]);
    const proposal = { ...createPlan({ day,settings,tasks,events,ranked }), insight };
    if (current) return update(tx, "daily_plans", current.id, { state: "pending", proposal });
    return insert(tx, "daily_plans", { day, state: "pending", proposal });
  }, true);
}

export async function command(database, conversationId, message) {
  const context = await database.tx(async tx => {
    const settings = await preferences(tx);
    if (conversationId) await find(tx, "ai_conversations", conversationId);
    const history = conversationId ? await rows(tx, "select role, left(body,1500) as body from ai_messages where conversation_id=$1 order by created_at desc limit 8", [conversationId]) : [];
    const tasks = await tasksFrom(tx);
    const evidence = await search(tx, message);
    const terms = normal(message).split(" ").filter(word => word.length > 3);
    const score = value => terms.reduce((sum, word) => sum + Number(normal(value).includes(word)), 0);
    const projects = (await rows(tx, "select id,name,description,status,target_date from projects order by updated_at desc limit 35"))
      .sort((a,b) => score(b.name) - score(a.name)).slice(0,14);
    const projectIds = new Set(projects.filter(item => score(item.name) >= 2 || normal(message).includes(normal(item.name))).map(item => item.id));
    const relevantIds = new Set(evidence.map(item => item.id));
    const date = localDate(settings.timezone);
    const recent = DateTime.fromISO(date, { zone: settings.timezone }).minus({ days: 7 }).toISODate();
    const taskRank = task => score(task.title) * 10 + (projectIds.has(task.project_id) ? 15 : 0) + (relevantIds.has(task.id) ? 30 : 0) +
      (task.completed_at && task.completed_at.toString() && new Date(task.completed_at).toISOString().slice(0,10) >= recent ? 8 : 0) +
      (isActive(task) ? priorityFor(task,tasks,date).score / 10 : 0);
    const selectedTasks = [...tasks].sort((a,b) => taskRank(b) - taskRank(a)).slice(0,35)
      .map(({id,title,description,owner,priority,status,due_date,completed_at,dependencies,project_id,estimate,updated_at,sources}) => (
        {id,title,description:description.slice(0,280),owner,priority,status,due_date,completed_at,dependencies,project_id,estimate,updated_at,sources:sources.slice(0,3)}));
    const notes = (await rows(tx, "select id,title,project_id,left(coalesce(nullif(summary,''),content),480) as detail from notes order by updated_at desc limit 50"))
      .sort((a,b) => score(b.title)+Number(projectIds.has(b.project_id))*10-score(a.title)-Number(projectIds.has(a.project_id))*10).slice(0,12);
    const decisions = (await rows(tx, "select id,title,left(description,480) as detail,status,decision_on,note_id,project_id from decisions order by decision_on desc nulls last limit 40"))
      .sort((a,b) => score(b.title)+Number(projectIds.has(b.project_id))*10-score(a.title)-Number(projectIds.has(a.project_id))*10).slice(0,12);
    const events = await rows(tx, "select id,title,start_at,end_at,task_id from calendar_events where end_at>now() order by start_at limit 35");
    return { settings, history: history.reverse(), selectedTasks, projects, notes, decisions, events, date };
  });
  const { settings,history,selectedTasks,projects,notes,decisions,events,date } = context;
  const output = await generate("chat", { message, history, date, preferences: {
    timezone: settings.timezone, work_start: settings.work_start, work_end: settings.work_end, workdays: settings.workdays, focus_period: settings.focus_period,
  }, tasks: selectedTasks, projects, notes, decisions, events }, settings);
  const referencesMap = new Map();
  for (const [view, records] of [["tasks",selectedTasks],["projects",projects],["knowledge",notes],["decisions",decisions]]) {
    for (const item of records) referencesMap.set(item.id, { id: item.id, view, title: item.title || item.name });
  }
  for (const task of selectedTasks) {
    for (const source of task.sources) referencesMap.set(source.note_id, { id: source.note_id, view: "knowledge", title: source.title });
  }
  const references = [...new Set(output.result.references)].map(id => referencesMap.get(id)).filter(Boolean);
  const seen = new Set();
  const actions = output.result.actions.flatMap(action => {
    const task = selectedTasks.find(item => item.id === action.task_id);
    if (!task || !isActive(task) || seen.has(task.id)) return [];
    seen.add(task.id);
    const oldEvent = action.kind === "schedule_task" ? events.find(item => item.task_id === task.id) : null;
    return [{ ...action, title: task.title, expected: task.updated_at, previous: oldEvent || null }];
  });
  return database.tx(async tx => {
    const conversation = conversationId ? await find(tx, "ai_conversations", conversationId)
      : await insert(tx, "ai_conversations", { title: message.slice(0,130) });
    await insert(tx, "ai_messages", { conversation_id: conversation.id, role: "user", body: message });
    const answer = await insert(tx, "ai_messages", {
      conversation_id: conversation.id, role: "assistant", body: output.result.answer, references_json: references,
      action: actions.length ? actions : null, action_state: actions.length ? "pending" : null,
    });
    await update(tx, "ai_conversations", conversation.id, {});
    return { conversation, answer };
  }, true);
}

export async function applyCommand(tx, id, approve) {
  const message = await find(tx, "ai_messages", id);
  if (message.action_state !== "pending") throw new AppError("The proposed changes have already been reviewed.", 409);
  if (approve) {
    const settings = await preferences(tx);
    const tasks = await tasksFrom(tx);
    for (const action of message.action) {
      const { expected, previous, ...raw } = action;
      const fields = actionResult.parse(raw);
      const task = tasks.find(item => item.id === fields.task_id);
      if (!task || !sameStamp(task.updated_at, expected)) throw new AppError("A task changed after the proposal. Ask for an updated proposal.", 409);
      if (fields.kind === "complete_task") {
        if (blocking(task,tasks).length) throw new AppError("This task still has prerequisites. Review it manually.", 409);
        const saved = await update(tx, "tasks", task.id, { status: "completed", completed_at: new Date().toISOString() });
        await audit(tx, "tasks", task.id, "complete", task, saved, "ai");
      } else {
        const start = DateTime.fromISO(fields.start_at, { zone: settings.timezone });
        const end = DateTime.fromISO(fields.end_at, { zone: settings.timezone });
        if (start.toMillis() <= Date.now() || start.toISODate() !== end.toISODate() || !settings.workdays.includes(start.weekday) ||
            start.toFormat("HH:mm") < settings.work_start || end.toFormat("HH:mm") > settings.work_end ||
            blocking(task,tasks).length || ["blocked","waiting"].includes(task.status)) {
          throw new AppError("The proposed time is outside available working hours or the task is blocked.", 409);
        }
        if (previous) {
          const current = await find(tx, "calendar_events", previous.id);
          if (current.task_id !== task.id || !sameStamp(current.start_at, previous.start_at) || !sameStamp(current.end_at, previous.end_at)) {
            throw new AppError("The calendar changed after the proposal.", 409);
          }
        }
        await saveRecord(tx, "calendar_events", previous?.id, { title: task.title, task_id: task.id, kind: "work",
          start_at: fields.start_at, end_at: fields.end_at }, "ai");
      }
    }
  }
  return update(tx, "ai_messages", id, { action_state: approve ? "approved" : "rejected" });
}
