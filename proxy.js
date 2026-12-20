import { NextResponse } from "next/server";
import { accessResponse } from "@/lib/server/access";

export function proxy(request) {
  return accessResponse(request) || NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
