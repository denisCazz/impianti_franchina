import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { backupDatabaseToR2 } from "@/lib/backup";
import { ensureReady } from "@/lib/bootstrap";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!verifySessionToken(token)) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }
  await ensureReady();
  const result = await backupDatabaseToR2(true);
  return NextResponse.json(result);
}
