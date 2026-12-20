import { readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { AppError, databaseMode, localFilesPath } from "./db.js";

function bucket() {
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!process.env.SUPABASE_URL || !key) throw new AppError("Set SUPABASE_URL and a server-side Supabase secret key to access existing attachments.", 503);
  return createClient(process.env.SUPABASE_URL, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  }).storage.from("organiser-originals");
}

const safeKey = /^[0-9a-f-]{36}\.[a-z0-9]+$/;

export async function getOriginal(key) {
  if (!safeKey.test(key)) throw new AppError("The original attachment is unavailable.", 404);
  if (databaseMode() === "supabase") {
    const { data, error } = await bucket().download(key);
    if (error || !data) throw new AppError("The original attachment is unavailable.", 404);
    return data;
  }
  try { return await readFile(path.join(localFilesPath(), key)); }
  catch { throw new AppError("The original attachment is unavailable.", 404); }
}

export async function removeOriginal(key) {
  if (!safeKey.test(key)) return;
  if (databaseMode() === "supabase") {
    const { error } = await bucket().remove([key]);
    if (error) throw new AppError("Private Storage could not remove the original attachment.", 502);
  } else {
    try { await unlink(path.join(localFilesPath(), key)); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
}
