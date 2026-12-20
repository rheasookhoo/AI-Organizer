import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { createTestDatabase } from "../lib/server/db.js";
import { verifyAi } from "../lib/server/ai.js";
import { saveRecord } from "../lib/server/store.js";
import { analyseNote, applyReview, noteContext, persistReview, reviewFor } from "../lib/server/workflows.js";
import { defaults } from "../lib/domain.js";
import { taskForm } from "../lib/validation.js";

const examples = [
  ["01-meeting.md", "note", proposal => proposal.tasks.some(task=>task.owner==="Naledi"&&task.owner_source==="explicit"&&task.due_date==="2026-12-23")],
  ["02-brain-dump.txt", "brainstorm", proposal => proposal.tasks.length>0 && proposal.items.some(item=>item.kind==="idea") && proposal.items.some(item=>item.kind==="question")],
  ["03-missing-details.txt", "note", proposal => proposal.tasks.length>0 && proposal.tasks.every(task=>task.due_date===null&&task.owner_source!=="explicit"&&task.deadline_question)],
];

let database;
try {
  const connection = await verifyAi(defaults);
  console.log("OpenRouter verified", connection.text_model, connection.fallback_model ? "with fallback " + connection.fallback_model : "");
  database = await createTestDatabase(true);
  for (const [name,kind,expected] of examples) {
    const original=await readFile(new URL("../samples/"+name,import.meta.url),"utf8");
    const note=await database.tx(tx=>saveRecord(tx,"notes",null,{title:name,kind,content:original,original}));
    const context=await database.tx(tx=>noteContext(tx,note.id));
    try {
      const output=await analyseNote(context);
      await database.tx(tx=>persistReview(tx,context,output));
      const review=await database.tx(tx=>reviewFor(tx,note.id));
      const taskSuggestions=review.suggestions.filter(item=>item.kind==="task");
      assert.ok(review.run.summary.trim(),"Missing summary");
      assert.equal(review.note.original,original);
      assert.equal(review.linked.length,0,"Task saved before approval");
      assert.ok(expected({...review.run.result,tasks:taskSuggestions.map(item=>item.proposal)}),"Output did not match the expected source facts");
      const chosen=taskSuggestions.find(item=>item.proposal.owner_source==="explicit")||taskSuggestions[0];
      await database.tx(tx=>applyReview(tx,note.id,[{id:chosen.id,mode:"create",same_run:[],
        task:taskForm.parse({title:chosen.proposal.title,owner:chosen.proposal.owner,due_date:chosen.proposal.due_date,estimate:chosen.proposal.estimate})}],
      {saveSummary:true}));
      const saved=await database.tx(tx=>reviewFor(tx,note.id));
      assert.equal(saved.linked.length,1);
      console.log("PASS",name,"·",output.model,"·",taskSuggestions.length,"tasks proposed · one task approved");
    } catch(error) {
      process.exitCode=1;
      console.error("FAILED",name,"·",error.message);
    }
  }
} catch(error) {
  process.exitCode=1;
  console.error(error.message);
} finally {
  await database?.close();
}
