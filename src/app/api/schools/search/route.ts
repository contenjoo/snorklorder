export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { schools } from "@/db/schema";
import { sql } from "drizzle-orm";
import { compactSchoolName, expandSchoolAbbreviation } from "@/lib/school-search";

export async function GET(req: NextRequest) {
  const q = compactSchoolName(req.nextUrl.searchParams.get("q"));

  if (q.length < 2) {
    return NextResponse.json([]);
  }

  const literal = q.replace(/[\\%_]/g, "\\$&");
  const korean = sql`lower(regexp_replace(${schools.name}, '[[:space:]]+', '', 'g'))`;
  const english = sql`lower(regexp_replace(${schools.nameEn}, '[[:space:]]+', '', 'g'))`;
  const contains = `%${literal}%`;
  const prefix = `${literal}%`;
  const results = await db
    .select({ id: schools.id, name: schools.name, nameEn: schools.nameEn, team: schools.team })
    .from(schools)
    .where(
      sql`${korean} LIKE ${contains} OR ${english} LIKE ${contains}`
    )
    .orderBy(
      sql`CASE WHEN ${korean} = ${q} OR ${english} = ${q} THEN 0
               WHEN ${korean} = ${expandSchoolAbbreviation(q)} THEN 1
               WHEN ${korean} LIKE ${prefix} OR ${english} LIKE ${prefix} THEN 2 ELSE 3 END`,
      schools.name, schools.id,
    )
    .limit(10);

  return NextResponse.json(results, {
    headers: { "Cache-Control": "no-store" },
  });
}
