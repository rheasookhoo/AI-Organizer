import { DateTime } from "luxon";
import { noteTextLimit } from "../capture.js";
import { AppError, find, insert, one, rows, update } from "./db.js";
import { decisionForm, modelTask, taskForm } from "../validation.js";
import { generate } from "./ai.js";
import { audit, preferences, saveRecord, saveTask, taskFrom, tasksFrom } from "./store.js";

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
  const { note, settings } = context;
  if (note.content.length > noteTextLimit) throw new AppError("Select or edit the relevant text to 32,000 characters before AI processing. The original is stored separately.", 413);
  const { model, result } = await ai({
    captured_day: DateTime.fromISO(new Date(note.created_at).toISOString(), { zone: settings.timezone }).toISODate(),
    timezone: settings.timezone, note: { title: note.title, content: note.content },
  }, settings);
  const tasks = [];
  for (const item of result.tasks) {
    if (!note.content.includes(item.excerpt) || tasks.some(task => normal(task.title) === normal(item.title))) continue;
    const ownerName = item.owner ? normal(item.owner) : "";
    const owner = ownerName && (` ${normal(item.excerpt)} `).includes(` ${ownerName} `) ? item.owner : "";
    const dueDate = item.deadline_excerpt && item.excerpt.includes(item.deadline_excerpt) ? item.due_date : null;
    tasks.push(modelTask.parse({
      title:item.title, description:item.description, owner, owner_source:owner ? "explicit" : "missing",
      due_date:dueDate, deadline_source:dueDate ? "explicit" : "missing", deadline_question:"",
      excerpt:item.excerpt, priority:item.priority, category:item.category, project_id:note.project_id, new_project:"",
      impact:50, urgency:0, estimate:30, tags:[], dependency_ids:[], prerequisite_titles:[], duplicate_id:null, match:"new", reason:"",
    }));
  }
  return { model, result:{ summary:result.summary, tasks, tags:[], items:[], decisions:[] } };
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
    const candidate = context.tasks.filter(task => task.status !== "archived").reduce((best, task) => {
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

export async function search(tx, query, scope = null) {
  const terms = query.trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const snippets = await rows(tx, `with candidates as (
    select id,'tasks' as view,title,left(description,200) as detail,concat_ws(' ',title,description,owner,category,array_to_string(tags,' ')) as hay,updated_at,
      to_tsvector('english',title || ' ' || description || ' ' || owner) @@ websearch_to_tsquery('english',$1) as fts from tasks
    union all select id,'notes',title,left(coalesce(nullif(summary,''),content),200), concat_ws(' ',title,content,summary,attachment->>'name',array_to_string(tags,' ')),updated_at,
      to_tsvector('english',title || ' ' || content || ' ' || summary) @@ websearch_to_tsquery('english',$1) from notes
    ), matched as (
      select distinct on (id,view) id,view,title,detail,updated_at,
        case when position(lower($1) in lower(title)) > 0 then 4
          when fts then 3 when position(lower($1) in lower(hay)) > 0 then 2 else 1 end as rank
      from candidates where ($3::text is null or view=$3) and
        (fts or not exists (select 1 from unnest($2::text[]) as words(word) where position(lower(word) in lower(hay))=0))
      order by id,view,rank desc, updated_at desc
    ) select id,view,title,detail from matched order by rank desc,updated_at desc limit 35`, [query, terms, scope]);
  return snippets;
}
