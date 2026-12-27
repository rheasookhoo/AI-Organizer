import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { db, tables } from "../lib/server/db.js";
import { publicWorkspace, workspaceKey } from "../lib/server/access.js";

const origin = "https://ai-organizer-rheasookhoo.vercel.app";
const expected = "a8e7734efc9330c901744b6927705ccd45bb9462d3b8342933562878ff275034";

export async function replaceSamples(tx, seed) {
  const { rows: notes } = await tx.query("select id, attachment from notes");
  if (notes.some(note => note.id === "a2000000-0000-4000-8000-000000000001")) return;
  const ids = notes.map(note => note.id);
  for (const table of ["tasks", "projects", "ai_conversations"]) {
    const { rows } = await tx.query("select id from " + table);
    ids.push(...rows.map(row => row.id));
  }
  const fingerprint = createHash("sha256").update(ids.sort().join(",")).digest("hex");
  if (fingerprint !== expected || notes.some(note => note.attachment)) {
    throw new Error("The public workspace has changed. Review the records before replacing them.");
  }
  for (const table of ["task_dependencies", "note_task_links", ...Object.keys(tables).reverse()]) {
    await tx.query("delete from " + table + " where workspace_key = $1", [workspaceKey()]);
  }
  await tx.query(seed);
  const { rows } = await tx.query("select count(*)::int as total from organiser.tasks where due_date >= '2027-02-01'");
  if (rows[0].total !== 4) throw new Error("Unexpected sample task count.");
}

if (process.env.VERCEL === "1" && publicWorkspace() && process.env.APP_ORIGIN &&
    new URL(process.env.APP_ORIGIN).origin === origin) {
  const database = await db(workspaceKey());
  if (database.mode !== "supabase") throw new Error("Expected the hosted database.");
  const seed = await readFile(new URL("../supabase/seed.sql", import.meta.url), "utf8");
  await database.tx(tx => replaceSamples(tx, seed), true);
  console.log("Public sample records verified.");
}
