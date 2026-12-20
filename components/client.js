export const recordHref = (view, query = {}) => {
  const parameters = new URLSearchParams(Object.entries(query).filter(([,value]) => value));
  if (view === "notes" && !parameters.size) return "/";
  parameters.set("view",view);
  return "/?" + parameters.toString();
};

export async function api(action, data) {
  const multipart = data instanceof FormData;
  const response = await fetch("/api/" + action, data === undefined ? { cache:"no-store" } : {
    method:"POST", headers:multipart ? undefined : { "Content-Type":"application/json" }, body:multipart ? data : JSON.stringify(data),
  });
  const result = response.headers.get("content-type")?.includes("application/json") ? await response.json() : null;
  if (!response.ok) throw new Error(result?.error || "The request was rejected by the workspace.");
  return result;
}
