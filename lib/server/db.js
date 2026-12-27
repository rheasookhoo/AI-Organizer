import { readFile, readdir, mkdir } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { createHash } from "node:crypto";
import { publicWorkspace, workspaceKey } from "./access.js";

const root = process.cwd();
const storageRoot = () => path.resolve(/* turbopackIgnore: true */ process.env.ORGANISER_DATA_DIR || path.join(root, ".organiser"));
const key = Symbol.for("ai-organiser.connection");
export const databaseMode = () => process.env.ORGANISER_DB === "supabase" ? "supabase" : "embedded";
export const localFilesPath = () => path.join(storageRoot(), "files");

export class AppError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

async function openEmbedded(dataDir, seedFile) {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir !== "memory://") await mkdir(dataDir, { recursive: true });
  const connection = new PGlite(dataDir, { parsers: { 1082: value => value } });
  await connection.exec("create table if not exists public.organiser_migrations (name text primary key)");
  const directory = path.join(root, "supabase", "migrations");
  const migrations = (await readdir(directory)).filter(name => name.endsWith(".sql")).sort();
  for (const name of migrations) {
    await connection.transaction(async tx => {
      if ((await tx.query("select 1 from public.organiser_migrations where name = $1", [name])).rows.length) return;
      await tx.exec(await readFile(path.join(directory, name), "utf8"));
      await tx.query("insert into public.organiser_migrations values ($1)", [name]);
    });
  }
  if (seedFile) {
    await connection.transaction(async tx => {
      if ((await tx.query("select 1 from public.organiser_migrations where name = 'seed'")).rows.length) return;
      await tx.exec(await readFile(seedFile, "utf8"));
      await tx.query("insert into public.organiser_migrations values ('seed')");
    });
  }
  return connection;
}

const setRole = "set local role organiser_app; set local search_path = organiser, pg_catalog";

function embeddedAdapter(connection) {
  return {
    mode: "embedded",
    close: () => connection.close(),
    tx: (fn, _write, workspace = "") => connection.transaction(async tx => {
      await tx.exec(setRole);
      if (workspace) await tx.query("select set_config('organiser.workspace_key',$1,true)", [workspace]);
      return fn(tx);
    }),
  };
}

const testSeed = path.join(root, "tests", "fixtures", "seed.sql");

export async function createTestDatabase(seed = false) {
  return embeddedAdapter(await openEmbedded("memory://", seed ? testSeed : null));
}

async function connect() {
  if (databaseMode() === "embedded") {
    if (process.env.VERCEL) throw new AppError("Select Supabase for deployment.", 503);
    const seedFile = process.env.ORGANISER_TEST_BUILD === "1" ? testSeed : path.join(root, "supabase", "seed.sql");
    return embeddedAdapter(await openEmbedded(path.join(storageRoot(), "db"), process.env.ORGANISER_SEED === "0" ? null : seedFile));
  }
  if (!process.env.DATABASE_URL) throw new AppError("Set DATABASE_URL for Supabase in .env.local.", 503);
  pg.types.setTypeParser(1082, value => value);
  const connectionString = process.env.DATABASE_URL;
  const options = { connectionString, max:3, connectionTimeoutMillis:5000, statement_timeout:15000 };
  if (process.env.DATABASE_SSL_CA_BASE64) {
    const parameters = new URL(connectionString).searchParams;
    if (["ssl", "sslmode", "sslcert", "sslkey", "sslrootcert"].some(key => parameters.has(key))) {
      throw new AppError("Remove TLS parameters from DATABASE_URL when using DATABASE_SSL_CA_BASE64.", 503);
    }
    const ca = Buffer.from(process.env.DATABASE_SSL_CA_BASE64, "base64").toString("utf8");
    if (!ca.includes("-----BEGIN CERTIFICATE-----")) throw new AppError("DATABASE_SSL_CA_BASE64 must contain a PEM root certificate.", 503);
    options.ssl = { ca, rejectUnauthorized:true };
  }
  const pool = new pg.Pool(options);
  pool.on("error", () => { /* A later request can reopen the connection. */ });
  const adapter = {
    mode: "supabase",
    async tx(fn, write, workspace = "") {
      const conn = await pool.connect();
      try {
        await conn.query("begin");
        await conn.query(setRole);
        if (workspace) await conn.query("select set_config('organiser.workspace_key',$1,true)", [workspace]);
        if (write) await conn.query("select pg_advisory_xact_lock(284120601)");
        const value = await fn(conn);
        await conn.query("commit");
        return value;
      } catch (error) {
        await conn.query("rollback");
        throw error;
      } finally { conn.release(); }
    },
  };
  if (process.env.VERCEL === "1" && publicWorkspace() &&
      new URL(process.env.APP_ORIGIN).origin === "https://ai-organizer-rheasookhoo.vercel.app") {
    await adapter.tx(refreshPublicSamples, true, workspaceKey());
  }
  return adapter;
}

async function refreshPublicSamples(tx) {
  const { rows: notes } = await tx.query("select id, attachment from notes");
  if (notes.some(note => note.id === "a2000000-0000-4000-8000-000000000001")) return;
  const ids = notes.map(note => note.id);
  for (const table of ["tasks", "projects", "ai_conversations"]) {
    const { rows } = await tx.query("select id from " + table);
    ids.push(...rows.map(row => row.id));
  }
  const fingerprint = createHash("sha256").update(ids.sort().join(",")).digest("hex");
  if (fingerprint !== "a8e7734efc9330c901744b6927705ccd45bb9462d3b8342933562878ff275034" ||
      notes.some(note => note.attachment)) return;
  for (const table of ["task_dependencies", "note_task_links", ...Object.keys(tables).reverse()]) {
    await tx.query("delete from " + table + " where workspace_key = $1", [workspaceKey()]);
  }
  const seed = await readFile(path.join(root, "supabase", "seed.sql"), "utf8");
  await tx.query(seed);
  const { rows } = await tx.query("select count(*)::int as total from organiser.tasks where due_date >= '2027-02-01'");
  if (rows[0].total !== 4) throw new Error("Unexpected sample task count.");
}

export async function db(workspace = "") {
  if (!globalThis[key]) globalThis[key] = connect().catch(error => {
    delete globalThis[key];
    throw error;
  });
  const adapter = await globalThis[key];
  if (!workspace) return adapter;
  return { mode:adapter.mode,tx:(fn,write) => adapter.tx(fn,write,workspace) };
}

export const rows = async (tx, sql, params = []) => (await tx.query(sql, params)).rows.map(row =>
  Object.fromEntries(Object.entries(row).filter(([key]) => key !== "workspace_key")
    .map(([key, value]) => [key, value instanceof Date ? value.toISOString() : value])));
export const one = async (tx, sql, params = []) => (await rows(tx, sql, params))[0] ?? null;
export const asJson = value => value === null ? null : JSON.stringify(value);

export const tables = {
  settings: { keys: ["preferences"], json: ["preferences"] },
  projects: { keys: ["name","description","category","colour","status","start_date","target_date"] },
  notes: { keys: ["title","kind","original","content","summary","project_id","tags","pinned","state","attachment"], json: ["attachment"] },
  recurrence: { keys: ["template","anchor","next_on","pattern","active"], json: ["template","pattern"] },
  tasks: { keys: ["title","description","project_id","category","owner","priority","impact","urgency","status","due_date","estimate","actual","tags","subtasks","checklist","recurrence_id","occurrence_on","completed_at"], json: ["subtasks","checklist"] },
  decisions: { keys: ["title","description","decision_on","project_id","people","note_id","excerpt","task_id","supersedes_id","status"] },
  ai_processing_runs: { keys: ["note_id","model","summary","result","state"], json: ["result"] },
  ai_suggestions: { keys: ["run_id","kind","proposal","state","record_id"], json: ["proposal"] },
  daily_plans: { keys: ["day","state","proposal"], json: ["proposal"] },
  calendar_events: { keys: ["title","start_at","end_at","kind","task_id","plan_id"] },
  focus_sessions: { keys: ["task_id","started_at","ended_at","seconds","mode"] },
  ai_conversations: { keys: ["title"] },
  ai_messages: { keys: ["conversation_id","role","body","references_json","action","action_state"], json: ["references_json","action"] },
  reports: { keys: ["period","period_start","metrics","observation"], json: ["metrics"] },
  notifications: { keys: ["dedupe","title","body","destination","read_at"] },
  activity_logs: { keys: ["record_type","record_id","action","before_value","after_value","initiator","undone_at"], json: ["before_value","after_value"] },
};

function recordValues(table, data, extras) {
  const config = tables[table];
  if (!config) throw new Error("Unknown internal table");
  const keys = [...extras, ...config.keys].filter(k => Object.hasOwn(data, k));
  return { keys, values: keys.map(k => config.json?.includes(k) ? asJson(data[k]) : data[k]) };
}

export function insert(tx, table, data, timestamps = false) {
  const extras = timestamps ? ["id", "created_at", "updated_at"] : ["id"];
  const { keys, values } = recordValues(table, data, extras);
  return one(tx, "insert into " + table + " (" + keys.join(",") + ") values (" +
    keys.map((_, i) => "$" + (i + 1)).join(",") + ") returning *", values);
}

export function update(tx, table, id, data) {
  const { keys, values } = recordValues(table, data, []);
  const assignments = keys.map((k, i) => k + " = $" + (i + 1));
  assignments.push("updated_at = clock_timestamp()");
  return one(tx, "update " + table + " set " + assignments.join(",") + " where id = $" + (values.length + 1) + " returning *", [...values, id]);
}

export async function find(tx, table, id) {
  if (!Object.hasOwn(tables, table)) throw new Error("Unknown internal table");
  const record = await one(tx, "select * from " + table + " where id = $1", [id]);
  if (!record) throw new AppError("This record is no longer available.", 404);
  return record;
}
