import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const localhost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const cookieName = "__Host-organiser-workspace";

export const publicWorkspace = () => process.env.VERCEL_ENV === "production" && process.env.APP_REQUIRE_SIGN_IN !== "true";

export function browserWorkspace(request, initialise = false) {
  if (!publicWorkspace()) return { key:"" };
  const stored = request.headers.get("cookie")?.split(/;\s*/)
    .find(part => part.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
  const valid = /^[0-9a-f]{64}$/.test(stored || "");
  if (!valid && !initialise) return null;
  const token = valid ? stored : randomBytes(32).toString("hex");
  return {
    key:createHash("sha256").update(token).digest("hex"),
    cookie:valid ? undefined : cookieName + "=" + token + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=31536000",
  };
}

export function accessResponse(request) {
  const host = request.headers.get("host");
  const configured = process.env.APP_ORIGIN;
  const password = process.env.APP_ACCESS_PASSWORD;
  const remote = Boolean(process.env.VERCEL || configured || publicWorkspace());
  let origin;
  if (remote) {
    try {
      const target = new URL(configured);
      if (target.protocol === "https:" && host === target.host) origin = target.origin;
    } catch { /* Unconfigured deployments fail closed. */ }
    if (!origin) return new Response("Workspace access is not configured for this host.",{ status:503 });
    if (!publicWorkspace()) {
      if (!password || password.length < 20) return new Response("Private workspace access is not configured.",{ status:503 });
      const header = request.headers.get("authorization") || "";
      const actual = header.startsWith("Basic ") ? Buffer.from(header.slice(6),"base64") : Buffer.alloc(0);
      const expected = Buffer.from("organiser:"+password);
      if (actual.length !== expected.length || !timingSafeEqual(actual,expected)) {
        return new Response("This workspace requires private access.", { status:401,
          headers:{ "WWW-Authenticate":'Basic realm="AI Organiser", charset="UTF-8"', "Cache-Control":"no-store" } });
      }
    }
  } else {
    if (!localhost.test(host || "")) return new Response("This development workspace is available on localhost.", {status:403});
    origin = "http://"+host;
  }
  if (new URL(request.url).pathname.startsWith("/api/")) {
    const supplied = request.headers.get("origin");
    if (request.headers.get("sec-fetch-site") === "cross-site" || supplied && supplied !== origin ||
        !["GET","HEAD"].includes(request.method) && supplied !== origin) {
      return new Response("The request must come from this workspace.", {status:403});
    }
  }
  return null;
}
