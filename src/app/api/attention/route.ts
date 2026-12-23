export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { accountRequests, domainRequests, schoolRequests, teachers } from "@/db/schema";
import { toAttentionCounts } from "@/lib/attention-counts";
import { authorizeMarketStatusRequest } from "@/lib/market-status";

const noStore = { "Cache-Control": "no-store" };
const count = sql<number>`count(*)::int`;

/**
 * 구매센터 "오늘 할 일" 화면용 대기 건수 — 읽기 전용, 기계 전용(x-api-key), 건수만.
 * 세션 폴백이 없다. 조건은 GET /api/admin/summary 와 관리자 홈의 분류를 따른다.
 */
export async function GET(req: NextRequest) {
  const auth = authorizeMarketStatusRequest(
    req.headers.get("x-api-key"),
    process.env.INTEGRATION_API_KEY,
  );
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: noStore });
  }

  try {
    const [[approvals], [schools], [accounts], [domains]] = await Promise.all([
      db.select({ count }).from(teachers).where(and(
        eq(teachers.status, "pending"),
        inArray(teachers.verificationStatus, ["unverified", "email_verified"]),
      )),
      db.select({ count }).from(schoolRequests).where(eq(schoolRequests.status, "pending")),
      db.select({
        drafts: sql<number>`count(*) filter (where ${accountRequests.status} = 'draft')::int`,
        paymentsDue: sql<number>`count(*) filter (where ${accountRequests.status} = 'invoiced' and ${accountRequests.paymentDate} is null)::int`,
      }).from(accountRequests).where(and(
        isNull(accountRequests.archivedAt),
        eq(accountRequests.partnerLifecycleState, "active"),
        notInArray(accountRequests.marketVoidState, ["prepared", "voided"]),
      )),
      db.select({ count }).from(domainRequests).where(and(
        eq(domainRequests.status, "invoiced"),
        // 도메인 쪽 결제일은 글자 칸이라 빈 문자열도 미결제다.
        sql`coalesce(${domainRequests.paymentDate}, '') = ''`,
      )),
    ]);

    return NextResponse.json({
      counts: toAttentionCounts({
        teacherApprovals: approvals.count,
        schoolRequests: schools.count,
        accountDrafts: accounts.drafts,
        paymentsDue: accounts.paymentsDue + domains.count,
      }),
      computedAt: new Date().toISOString(),
    }, { headers: noStore });
  } catch (error) {
    console.error("[attention] count failed", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Count unavailable" }, { status: 500, headers: noStore });
  }
}
