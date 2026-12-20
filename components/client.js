"use client";

import { createContext, useContext } from "react";
import { DateTime } from "luxon";

export const WorkspaceContext = createContext(null);
export const useWorkspace = () => useContext(WorkspaceContext);
export const listString = values => (values ?? []).join(", ");
export const splitList = value => [...new Set(value.split(",").map(item => item.trim()).filter(Boolean))].slice(0,20);
export const toInputTime = (value, zone) => value ? DateTime.fromISO(value, { zone }).toFormat("yyyy-MM-dd'T'HH:mm") : "";
export const toIsoTime = (value, zone) => DateTime.fromISO(value, { zone }).toISO();
export const recordHref = (view, query = {}) => {
  const parameters = new URLSearchParams({ view, ...Object.fromEntries(Object.entries(query).filter(([,v]) => v)) });
  return view === "dashboard" && parameters.size === 1 ? "/" : "/?" + parameters.toString();
};

export async function api(action, data) {
  const response = await fetch("/api/" + action, data === undefined ? { cache:"no-store" } : {
    method:"POST", headers:data instanceof FormData ? {} : { "Content-Type":"application/json" },
    body:data instanceof FormData ? data : JSON.stringify(data),
  });
  const isJson = response.headers.get("content-type")?.includes("application/json");
  const result = isJson ? await response.json() : null;
  if (!response.ok) throw new Error(result?.error || "The request was rejected by the workspace.");
  return result;
}

export function download(name, content, mime = "text/plain") {
  const url = URL.createObjectURL(new Blob([content], {type:mime}));
  const element = document.createElement("a");
  element.href = url;
  element.download = name;
  element.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function csvText(rows) {
  return rows.map(row => row.map(field => {
    let value = String(field ?? "");
    if (/^[=+@\-\t\r]/.test(value)) value = "'" + value;
    return '"' + value.replace(/"/g,'""') + '"';
  }).join(",")).join("\r\n");
}
