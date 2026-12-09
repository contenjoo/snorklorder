export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { schools } from "@/db/schema";
import { sql } from "drizzle-orm";
import { compactSchoolName, expandSchoolAbbreviation } from "@/lib/school-search";
import { resolveSchoolLicense } from "@/lib/school-license";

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

  if (req.nextUrl.searchParams.get("purpose") === "personal_purchase") {
    const expanded = expandSchoolAbbreviation(q);
    const exact = results.filter(school =>
      [q, expanded].includes(compactSchoolName(school.name)) || compactSchoolName(school.nameEn) === q
    );
    // Older orders can use a verified shorter name, e.g. without a city prefix.
    const schoolNameQuery = /(?:학교|초|중|고)$/.test(q);
    if (results.length && (exact.length === 1 || schoolNameQuery)) {
      try {
        const coverage = await resolveSchoolLicense(q);
        if (coverage.status === "active" && results.some(school => school.id === coverage.school.id)) {
          return NextResponse.json(results.map(school => school.id === coverage.school.id
            ? { ...school, coveredBySchoolLicense: true } : school), { headers: { "Cache-Control": "no-store" } });
        }
      } catch {
        // Autocomplete remains available. Submission separately requires an authoritative result.
      }
    }
  }
  return NextResponse.json(results, {
    headers: { "Cache-Control": "no-store" },
  });
}
