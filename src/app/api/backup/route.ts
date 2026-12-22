import { NextRequest, NextResponse } from "next/server";
import { adminOnly } from "@/lib/auth";
import { backupDatabaseToR2 } from "@/lib/backup";
import { ensureReady } from "@/lib/bootstrap";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const denied = await adminOnly();
  if (denied) return denied;
  await ensureReady();
  const result = await backupDatabaseToR2(true);
  return NextResponse.json(result);
}
