import { neon } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { compactSchoolName, expandSchoolAbbreviation } from "./school-search";

type Evidence = "active" | "none" | "uncertain";
export type SchoolLicenseResolution =
  | { status: "active"; school: { id: number; name: string } }
  | { status: "none" | "ambiguous" | "uncertain" };

type DirectorySchool = {
  id: number;
  name: string;
  team: string | null;
  aliases: string[];
  billingId: number | null;
  manualTerm: boolean;
  ownOrderIds: string[];
  foreignOrderIds: string[];
};

type MarketOrder = {
  id: string;
  nameKey: string;
  status: string;
  paidAt: Date | string | null;
  renewalDate: Date | string | null;
  items: unknown;
  cancelled: boolean;
};

function key(value: string) {
  return compactSchoolName(value.normalize("NFKC"));
}

function nameColumn(column: ReturnType<typeof sql>) {
  return sql`lower(regexp_replace(normalize(${column}, NFKC), '[[:space:]]+', '', 'g'))`;
}

// Match the master first. Only aliases unique to that master may identify its orders.
async function directoryMatch(names: string[]): Promise<DirectorySchool[]> {
  const result = await db.execute(sql`
    WITH directory AS (
      SELECT id, name, team, billing_account_request_id,
             ${nameColumn(sql`name`)} AS ko, ${nameColumn(sql`name_en`)} AS en
      FROM schools
    ), roster_names AS (
      SELECT id, unnest(ARRAY[ko,en,
        CASE WHEN ko ~ '(초등학교|고등학교)$' THEN left(ko,-3)
             WHEN ko LIKE '%중학교' THEN left(ko,-2)
             WHEN ko ~ '(초|고)$' THEN ko || '등학교'
             WHEN ko LIKE '%중' THEN ko || '학교' END]) AS alias FROM directory
    ), links AS (
      SELECT school_id AS id, market_order_id, ${nameColumn(sql`order_school_name`)} AS alias
      FROM public.school_license_order_links
    ), identities AS (
      SELECT id, alias FROM roster_names UNION SELECT id, alias FROM links
    )
    SELECT s.id, s.name, s.team, s.billing_account_request_id AS "billingId",
           ARRAY(SELECT DISTINCT n.alias FROM roster_names n
                 WHERE n.id=s.id AND n.alias<>'' AND NOT EXISTS
                   (SELECT 1 FROM identities other WHERE other.id<>s.id AND other.alias=n.alias)) AS aliases,
           ARRAY(SELECT market_order_id FROM links l WHERE l.id=s.id) AS "ownOrderIds",
           ARRAY(SELECT market_order_id FROM links l WHERE l.id<>s.id AND
              (l.alias=ANY(${sql.param(names)}::text[]) OR EXISTS
                (SELECT 1 FROM roster_names n WHERE n.id=s.id AND right(n.alias,length(l.alias))=l.alias)))
              AS "foreignOrderIds",
           EXISTS (SELECT 1 FROM public.school_license_terms t WHERE t.school_id=s.id
             AND (now() AT TIME ZONE 'Asia/Seoul')::date BETWEEN t.starts_on AND t.ends_on) AS "manualTerm"
    FROM directory s WHERE EXISTS (SELECT 1 FROM identities i WHERE i.id=s.id AND i.alias=ANY(${sql.param(names)}::text[]))
    LIMIT 2
  `);
  return result.rows as DirectorySchool[];
}

function parseItems(value: unknown): unknown[] {
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return []; }
  }
  if (value && typeof value === "object" && "items" in value) value = value.items;
  return Array.isArray(value) ? value : [];
}

function hasSchoolItem(items: unknown): boolean {
  return parseItems(items).some(item => {
    if (!item || typeof item !== "object") return false;
    const { name, planName, productId, quantity } = item as Record<string, unknown>;
    if (quantity != null && Number(quantity) <= 0) return false;
    const product = String(name ?? "").trim();
    // Historical product IDs were reassigned. A named product must itself be Snorkl.
    if (product ? !/\bsnorkl\b|스노클/i.test(product) : Number(productId) !== 8) return false;
    const plan = String(planName ?? "").trim();
    // The original per-school group-purchase product predates the School plan label.
    if (key(product) === "snorkl지역공동구매" && (!plan || plan === "직접 입력")) return true;
    return /^(?:school(?:\s+(?:annual|plan))?|학교(?:\s*플랜)?|pilot\s+학교\s+1년)$/i.test(plan)
      || ((!plan || plan === "직접 입력") && /\(학교(?:\s*플랜)?\)\s*$/.test(product));
  });
}

export function marketOrderEvidence(order: MarketOrder, now: Date): Evidence {
  if (order.cancelled || !["PAID", "CONFIRMED", "SHIPPED", "DELIVERED", "WON", "LOST"].includes(order.status)
      || !order.paidAt || !hasSchoolItem(order.items)) return "none";
  const paid = new Date(order.paidAt).getTime();
  if (!Number.isFinite(paid) || paid > now.getTime()) return "none";
  if (!order.renewalDate) return "uncertain";
  const end = new Date(order.renewalDate).getTime();
  if (!Number.isFinite(end)) return "uncertain";
  return end > now.getTime() ? "active" : "none";
}

type MarketHistory = { evidence: Evidence; lastClosedAt: number; cancelledOrders: Set<string> };

async function marketEvidence(aliases: string[], searchKeys: string[], school: DirectorySchool | undefined,
  requests: Record<string, unknown>[], now: Date): Promise<MarketHistory> {
  const ownOrders = new Set(school?.ownOrderIds ?? []);
  const foreignOrders = new Set(school?.foreignOrderIds ?? []);
  const linkedIds = [...ownOrders, ...requests.flatMap(row => typeof row.market_order_id === "string" ? [row.market_order_id] : [])];
  const url = process.env.MARKET_DATABASE_URL;
  if (!url) throw new Error("School license lookup unavailable");
  const market = neon(url);
  // Name/plan only: the legacy { formData, items } format can include contact details.
  const orders = await market`
    WITH named AS (
      SELECT id, lower(regexp_replace(normalize("schoolName", NFKC), '[[:space:]]+', '', 'g')) AS name_key,
             status, "paidAt", "renewalDate", "orderItemsJson",
             ("isDeleted" OR status::text='CANCELLED' OR "snorklCancellationStatus" IS DISTINCT FROM 'none') AS cancelled
      FROM "Order" WHERE "paidAt" IS NOT NULL OR id=ANY(${linkedIds}::text[])
    ), matched AS (
      SELECT *, CASE WHEN jsonb_typeof("orderItemsJson") = 'string'
                   AND pg_input_is_valid("orderItemsJson"#>>'{}','jsonb')
                 THEN ("orderItemsJson"#>>'{}')::jsonb ELSE "orderItemsJson" END AS payload
      FROM named WHERE id=ANY(${linkedIds}::text[]) OR name_key=ANY(${searchKeys}::text[])
        OR (length(name_key)>=4 AND name_key ~ '(초등|중|고등)학교$'
            AND EXISTS (SELECT 1 FROM unnest(${searchKeys}::text[]) a WHERE right(a,length(name_key))=name_key))
    )
    SELECT id, name_key AS "nameKey", status::text, "paidAt", "renewalDate", cancelled,
           (SELECT jsonb_agg(jsonb_build_object('name',item->>'name','planName',item->>'planName',
                   'productId',item->>'productId','quantity',item->>'quantity'))
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(payload)='array' THEN payload
                                        WHEN jsonb_typeof(payload->'items')='array' THEN payload->'items'
                                        ELSE '[]'::jsonb END) item) AS items
    FROM matched
  ` as MarketOrder[];
  let evidence: Evidence = "none";
  let lastClosedAt = 0;
  const cancelledOrders = new Set<string>();
  for (const order of orders) {
    if (order.cancelled) cancelledOrders.add(order.id);
    if (foreignOrders.has(order.id)) continue;
    const state = marketOrderEvidence(order, now);
    if (ownOrders.has(order.id) || aliases.includes(order.nameKey)) {
      if (state === "active") return { evidence: "active", lastClosedAt: 0, cancelledOrders };
      if (hasSchoolItem(order.items) && order.paidAt) {
        const end = order.renewalDate && new Date(order.renewalDate).getTime();
        if (order.cancelled) lastClosedAt = Math.max(lastClosedAt, Math.min(end || now.getTime(), now.getTime()));
        else if (end && end <= now.getTime()) lastClosedAt = Math.max(lastClosedAt, end);
      }
    }
    // E.g. the order uses 장곡중학교 and the master includes the city prefix.
    // A possible same-name purchase must be resolved before raising a new charge.
    if (state !== "none") evidence = "uncertain";
  }
  return { evidence, lastClosedAt, cancelledOrders };
}

async function hqRequests(aliases: string[], school: DirectorySchool | undefined) {
  const result = await db.execute(sql`
    SELECT a.type, a.extension_date, a.market_order_id,
      extract(epoch FROM (a.confirmed_at AT TIME ZONE 'UTC')) * 1000 AS started_ms,
      CASE WHEN a.confirmed_at IS NOT NULL AND a.term_years IN (0.5,1,2)
        THEN (a.confirmed_at AT TIME ZONE 'UTC') + make_interval(months => (a.term_years * 12)::int) > now()
        ELSE NULL END AS current_term,
      (now() AT TIME ZONE 'Asia/Seoul')::date::text AS today
    FROM account_requests a WHERE a.account_type='school' AND a.applicant_type='school'
      AND a.type IN ('upgrade','extension') AND a.status IN ('processed','invoiced','paid')
      AND a.archived_at IS NULL AND a.market_void_state NOT IN ('prepared','voided')
      AND a.partner_lifecycle_state='active'
      AND (a.confirmed_at IS NULL OR a.confirmed_at <= now() AT TIME ZONE 'UTC')
      AND (a.id=${school?.billingId ?? null}::int OR
        ((${nameColumn(sql`a.school_name`)}=ANY(${sql.param(aliases)}::text[]) OR ${nameColumn(sql`a.school_name_en`)}=ANY(${sql.param(aliases)}::text[]))
          AND NOT EXISTS (SELECT 1 FROM schools owner WHERE owner.billing_account_request_id=a.id
                          AND owner.id IS DISTINCT FROM ${school?.id ?? null}::int)))
  `);
  return result.rows;
}

function hqEvidence(requests: Record<string, unknown>[], market: MarketHistory): Evidence {
  let evidence: Evidence = "none";
  for (const row of requests) {
    if (typeof row.market_order_id === "string" && market.cancelledOrders.has(row.market_order_id)) continue;
    if (row.type === "extension") {
      const expiry = String(row.extension_date ?? "");
      if (/^\d{4}-\d{2}-\d{2}$/.test(expiry) && !isNaN(Date.parse(expiry)) && new Date(expiry).toISOString().slice(0, 10) === expiry) {
        if (expiry >= String(row.today)) return "active";
      } else evidence = "uncertain";
    } else {
      // A delayed activation must not extend the known end of a domestic license.
      if (market.lastClosedAt && Number(row.started_ms || 0) <= market.lastClosedAt) continue;
      if (row.current_term === true) return "active";
      if (row.current_term == null) evidence = "uncertain";
    }
  }
  return evidence;
}

export async function resolveSchoolLicense(schoolName: string): Promise<SchoolLicenseResolution> {
  const name = key(schoolName.trim());
  if (name.length < 2) return { status: "none" };
  const keys = [...new Set([name, expandSchoolAbbreviation(name)])];
  const matches = await directoryMatch(keys);
  if (matches.length > 1) return { status: "ambiguous" };
  const school = matches[0];
  if (school?.team === "취소") return { status: "none" };
  const active = (): SchoolLicenseResolution => school
    ? { status: "active", school: { id: school.id, name: school.name } } : { status: "uncertain" };
  if (school?.manualTerm) return active();
  const aliases = school?.aliases ?? keys;
  const requests = await hqRequests(aliases, school);
  const market = await marketEvidence(aliases, [...new Set([...keys, ...aliases])], school, requests, new Date());
  const hq = hqEvidence(requests, market);
  if (market.evidence === "active" || hq === "active") return active();
  return { status: market.evidence === "uncertain" || hq === "uncertain" ? "uncertain" : "none" };
}
