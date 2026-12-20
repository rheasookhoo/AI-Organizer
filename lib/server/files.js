import { randomUUID } from "node:crypto";
import { readFile, writeFile, unlink, mkdir } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import csv from "papaparse";
import yauzl from "yauzl";
import { audioExtensions, noteTextLimit, uploadLimit } from "../capture.js";
import { AppError, databaseMode, localFilesPath } from "./db.js";

const fileKinds = {
  pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv", txt: "text/plain", md: "text/markdown", markdown: "text/markdown",
  wav: "audio/wav", mp3: "audio/mpeg", flac: "audio/flac", m4a: "audio/mp4",
  ogg: "audio/ogg", webm: "audio/webm", aac: "audio/aac",
};
const fileBytes = (buffer, start, end) => buffer.subarray(start,end).toString("ascii");

function audioMatches(extension, buffer) {
  const prefix = fileBytes(buffer,0,4);
  if (extension === "wav") return prefix === "RIFF" && fileBytes(buffer,8,12) === "WAVE";
  if (extension === "mp3") return prefix.startsWith("ID3") || (buffer[0] === 255 && (buffer[1] & 224) === 224);
  if (extension === "flac") return prefix === "fLaC";
  if (extension === "m4a") return fileBytes(buffer,4,8) === "ftyp";
  if (extension === "ogg") return prefix === "OggS";
  if (extension === "webm") return buffer.subarray(0,4).toString("hex") === "1a45dfa3";
  return buffer[0] === 255 && (buffer[1] & 246) === 240;
}

async function inspectZip(buffer, extension) {
  await new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true }, (error, zip) => {
      if (error) return reject(error);
      let total = 0, matches = false, count = 0;
      zip.on("error", reject);
      zip.on("entry", entry => {
        total += entry.uncompressedSize;
        count++;
        if (total > 40 * 1024 * 1024 || count > 2500) {
          zip.close();
          reject(new AppError("The document expands beyond the extraction limit.", 413));
          return;
        }
        if (entry.fileName === (extension === "docx" ? "word/document.xml" : "xl/workbook.xml")) matches = true;
        if (entry.fileName.endsWith("/")) { zip.readEntry(); return; }
        zip.openReadStream(entry, (error, stream) => {
          if (error) { zip.close(); reject(error); return; }
          stream.on("error", error => { zip.close(); reject(error); });
          stream.on("end", () => zip.readEntry());
          stream.resume();
        });
      });
      zip.on("end", () => matches ? resolve() : reject(new AppError("The file contents do not match its extension.")));
      zip.readEntry();
    });
  });
}

export async function validateFile(file, expectedKind) {
  if (!(file instanceof File) || !file.size) throw new AppError("Choose a non-empty file.");
  if (file.size > uploadLimit) throw new AppError("Choose a file up to 4 MB.", 413);
  const extension = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  const mime = fileKinds[extension];
  if (!Object.hasOwn(fileKinds, extension)) throw new AppError("This file format is unsupported.", 415);
  const kind = audioExtensions.includes(extension) ? "audio" : "document";
  if (expectedKind && kind !== expectedKind) throw new AppError("Choose a file that matches the selected capture type.", 415);
  const buffer = Buffer.from(await file.arrayBuffer());
  if (kind === "audio" && !audioMatches(extension, buffer)) throw new AppError("The audio bytes do not match the file type.", 415);
  if (extension === "pdf" && !fileBytes(buffer, 0, 1024).includes("%PDF-")) throw new AppError("This file does not contain a PDF.", 415);
  if (["docx","xlsx"].includes(extension)) {
    try { await inspectZip(buffer, extension); }
    catch (error) { if (error instanceof AppError) throw error; throw new AppError("This Office document could not be read.", 415); }
  }
  return { buffer, extension, kind, mime, name: file.name.replace(/[\u0000-\u001f\u007f]/g, "").slice(0,200), bytes: buffer.length };
}

const flatCell = value => String(value instanceof Date ? value.toISOString().slice(0,10) : value ?? "").replace(/\r?\n/g, " ⏎ ").replace(/\t/g, " ");

export async function extractDocument({ buffer, extension }) {
  let result;
  let truncated = false;
  try {
    if (extension === "pdf") {
      const { CanvasFactory } = await import("pdf-parse/worker");
      const { PDFParse } = await import("pdf-parse");
      const parser = new PDFParse({ data:new Uint8Array(buffer), CanvasFactory });
      try {
        const parsed = await parser.getText({ first: 100 });
        result = parsed.text;
        truncated = parsed.total > 100;
      } finally { await parser.destroy(); }
    } else if (extension === "docx") {
      const { default: mammoth } = await import("mammoth");
      result = (await mammoth.extractRawText({ buffer })).value;
    } else if (extension === "xlsx") {
      const { default: readWorkbook } = await import("read-excel-file/node");
      const sheets = await readWorkbook(buffer);
      truncated = sheets.length > 20 || sheets.some(({data}) => data.length > 2000 || data.some(row => row.length > 120));
      result = sheets.slice(0,20).map(({ sheet, data }) => [
        "Sheet: " + sheet,
        ...data.slice(0,2000).map((row,index) => (index+1) + "\t" + row.slice(0,120).map(flatCell).join("\t")),
      ].join("\n")).join("\n\n");
    } else {
      result = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      if (result.includes("\0")) throw new AppError("This is not a UTF-8 text document.", 415);
      if (extension === "csv") {
        const parsed = csv.parse(result, { skipEmptyLines: "greedy", preview: 2001 });
        if (parsed.errors.some(error => error.code === "MissingQuotes")) throw new AppError("The CSV contains an unterminated quoted value.", 422);
        truncated = parsed.data.length > 2000 || Boolean(parsed.meta.truncated);
        result = parsed.data.slice(0,2000).map((cells, index) => (index+1) + "\t" + cells.map(flatCell).join("\t")).join("\n");
      }
    }
  } catch (error) { if (error instanceof AppError) throw error; throw new AppError("The document could not be extracted. Try exporting it as plain text or CSV.", 422); }
  const content = result?.replace(/--\s*\d+\s+of\s+\d+\s*--/g, "").trim();
  if (!content) throw new AppError(extension === "pdf" ? "This PDF has no readable text. Paste OCR text or upload a text-based copy." : "The file contains no readable text.", 422);
  return { content: content.slice(0,noteTextLimit), truncated: truncated || content.length > noteTextLimit };
}

function bucket() {
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!process.env.SUPABASE_URL || !key) throw new AppError("Set SUPABASE_URL and a server-side Supabase secret key to store attachments.", 503);
  return createClient(process.env.SUPABASE_URL, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  }).storage.from("organiser-originals");
}

const safeKey = /^[0-9a-f-]{36}\.[a-z0-9]+$/;

export async function storeOriginal(input) {
  const key = randomUUID() + "." + input.extension;
  if (databaseMode() === "supabase") {
    const { error } = await bucket().upload(key, input.buffer, { contentType: input.mime, upsert: false });
    if (error) throw new AppError("Private Storage could not save the original attachment.", 502);
  } else {
    await mkdir(localFilesPath(), { recursive: true });
    await writeFile(path.join(/* turbopackIgnore: true */ localFilesPath(), key), input.buffer, { flag: "wx" });
  }
  return { key, name: input.name, mime: input.mime, bytes: input.bytes };
}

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
