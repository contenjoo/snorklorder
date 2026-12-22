import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * 본사 화면(/partner)에서 완료한 교사를 교사 묶음(upgrade_batches)에도 기록한다.
 * 관리자 홈의 "이번 달 업그레이드"·"Jon 확인 내역"이 이 기록으로 집계된다.
 * 같은 교사가 여러 번 게시됐으면 가장 최근 묶음에만 남긴다. 일부만 완료해도 확정으로 두고
 * 첫 완료 시각을 유지하는 것은 확인 링크(confirm_teacher_batch)와 같다.
 * 집계용이므로 실패해도 본사의 완료 처리를 막지 않는다.
 */
export async function recordBatchUpgrades(teacherIds: number[], confirmedAt: Date) {
  if (teacherIds.length === 0) return;
  try {
    await db.execute(sql`
      WITH done AS (
        SELECT DISTINCT value::integer AS teacher_id
        FROM jsonb_array_elements_text(${JSON.stringify(teacherIds)}::jsonb)
      ), latest AS (
        SELECT DISTINCT ON (d.teacher_id) d.teacher_id, b.id
        FROM done d JOIN upgrade_batches b ON b.teacher_ids::jsonb @> to_jsonb(d.teacher_id)
        ORDER BY d.teacher_id, b.id DESC
      ), grouped AS (
        SELECT id, jsonb_agg(teacher_id) AS ids FROM latest GROUP BY id
      )
      UPDATE upgrade_batches b SET
        confirmed_ids = (SELECT jsonb_agg(DISTINCT v)::text
          FROM jsonb_array_elements(coalesce(b.confirmed_ids, '[]')::jsonb || g.ids) v),
        status = 'confirmed',
        confirmed_at = coalesce(b.confirmed_at, ${confirmedAt.toISOString()}::timestamptz AT TIME ZONE 'UTC')
      FROM grouped g WHERE b.id = g.id`);
  } catch (err) {
    console.error("[partner] batch record failed:", err);
  }
}
