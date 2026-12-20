import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const resolve = createRequire(import.meta.url).resolve;
const directory = mkdtempSync(path.join(tmpdir(), "ai-organiser-browser-"));
const env={...process.env,ORGANISER_TEST_BUILD:"1",ORGANISER_DB:"embedded",ORGANISER_DATA_DIR:directory,ORGANISER_SEED:"1",
  APP_ORIGIN:"",APP_ACCESS_PASSWORD:"",OPENROUTER_API_KEY:"",VERCEL:""};
const next=resolve("next/dist/bin/next");
const build=spawnSync(process.execPath,[next,"build"],{stdio:"inherit",env});
if(build.status!==0)process.exit(build.status||1);
const child = spawn(process.execPath,[next,"start","--hostname","127.0.0.1","--port","3106"],{stdio:"inherit",env});
child.on("exit", code=>process.exit(code||0));
for (const signal of ["SIGINT","SIGTERM"]) process.on(signal,()=>child.kill(signal));
