import assert from "node:assert/strict";
import test from "node:test";
import { PgDialect } from "drizzle-orm/pg-core";
import { moduleLoader } from "./processing-mail-loader.mjs";

const load = moduleLoader();
const { compactSchoolName, registrationSchoolMatch } = load("@/lib/school-search");
const school = { id: 1, name: "경기 창조 고등학교", nameEn: "Gyeonggi Creative High School", team: null };

test("school registration recognizes spacing, English case and a Korean school abbreviation", () => {
  for (const query of ["경기창조고등학교", "경기 창조 고", "경기창조고", "gyeonggi creative HIGH school"]) {
    assert.equal(registrationSchoolMatch([school], query), school);
  }
  assert.equal(compactSchoolName("  경기\t창조　고등학교 "), "경기창조고등학교");
});

test("the purchase form does not suggest an ambiguous, cancelled or unrelated school", () => {
  const duplicate = { ...school, id: 2 };
  for (const query of ["경기창조고", "경기창조고등학교"]) {
    assert.equal(registrationSchoolMatch([school, duplicate], query), null);
    assert.equal(registrationSchoolMatch([{ ...school, team: "취소" }], query), null);
  }
  assert.equal(registrationSchoolMatch([school, { ...duplicate, name: "경기창조고" }], "경기창조고"), null);
  assert.equal(registrationSchoolMatch([school], "경기"), null);
  const group = { ...school, team: "경기2팀" };
  assert.equal(registrationSchoolMatch([group], "창조"), group);
});

test("the query searches both names, preserves literal wildcard characters, and ranks exact names before partials", async () => {
  let filter, rank;
  const db = { select: () => ({ from: () => ({
    where: expression => { filter = expression; return {
      orderBy: expression => { rank = expression; return { limit: async () => [] }; },
    }; },
  }) }) };
  const get = moduleLoader({ "@/db": { db }, "next/server": { NextResponse: Response } })("@/app/api/schools/search/route").GET;
  const fetchQuery = q => get({ nextUrl: new URL("https://example.test/?" + new URLSearchParams({ q })) });
  await fetchQuery(" 가 ");
  assert.equal(filter, undefined);
  await fetchQuery(" 경기 창조 고 ");
  const dialect = new PgDialect();
  const { sql, params } = dialect.sqlToQuery(filter);
  assert.match(sql, /regexp_replace\("schools"\."name", '\[\[:space:\]\]\+'/);
  assert.match(sql, /regexp_replace\("schools"\."name_en"/);
  assert.deepEqual(params, ["%경기창조고%", "%경기창조고%"]);
  assert.deepEqual(dialect.sqlToQuery(rank).params, ["경기창조고", "경기창조고", "경기창조고등학교", "경기창조고%", "경기창조고%"]);
  await fetchQuery("A %_\\");
  assert.equal(dialect.sqlToQuery(filter).params[0], "%a\\%\\_\\\\%");
});

test("only an exact purchase search previews verified coverage for that same school", async () => {
  let coverage = { status: "active", school };
  let lookups = 0;
  const db = { select: () => ({ from: () => ({ where: () => ({ orderBy: () => ({ limit: async () => [school] }) }) }) }) };
  const get = moduleLoader({
    "@/db": { db }, "next/server": { NextResponse: Response },
    "@/lib/school-license": { resolveSchoolLicense: async () => { lookups++; return coverage; } },
  })("@/app/api/schools/search/route").GET;
  const preview = async (q, purpose = "personal_purchase") => {
    const response = await get({ nextUrl: new URL("https://example.test/?" + new URLSearchParams({ q, purpose })) });
    return (await response.json())[0]?.coveredBySchoolLicense;
  };
  assert.equal(await preview("경기", "personal_purchase"), undefined);
  assert.equal(await preview("경기창조고", "search"), undefined);
  assert.equal(lookups, 0);
  assert.equal(await preview("경기창조고"), true);
  coverage = { status: "active", school: { ...school, id: 2 } };
  assert.equal(await preview("경기창조고"), undefined);
  coverage = { status: "uncertain" };
  assert.equal(await preview("경기창조고"), undefined);
});
