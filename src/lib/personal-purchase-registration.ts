import { NextResponse } from "next/server";
import { resolveSchoolLicense } from "@/lib/school-license";
import { registerTeachers, registrationMailStatus, normalizedEmail, type TeacherRegistration } from "@/lib/registration";

// Cached purchase pages sent the applicant names in a small, fixed text format.
export function isLegacyPersonalForm(data: Record<string, unknown>) {
  return !data.channel && !data.applicantType && data.accountType === "teacher" && data.type === "upgrade"
    && typeof data.notes === "string" && /^\[INDIVIDUAL_PURCHASE(?:_BULK)?\]\n/.test(data.notes);
}

function legacyPurchaseTeachers(notes: unknown) {
  if (typeof notes !== "string" || !notes.startsWith("[INDIVIDUAL_PURCHASE]\n")) return undefined;
  return notes.split("\n").slice(1).map(line => {
    const match = /^Teacher \d+: (.*?) <([^<>]+)>(?: · (.*))?$/.exec(line);
    return match && { name: match[1], email: match[2], subject: match[3] };
  });
}

function purchaseTeachers(emails: string[], details: unknown): TeacherRegistration[] | null {
  if (details === undefined) {
    return emails.map(email => ({ email, name: email.split("@")[0], subject: null }));
  }
  if (!Array.isArray(details) || details.length !== emails.length) return null;

  const byEmail = new Map<string, TeacherRegistration>();
  for (const item of details) {
    const email = normalizedEmail(item?.email);
    if (!email || byEmail.has(email) || (item.name != null && typeof item.name !== "string")
      || (item.subject != null && typeof item.subject !== "string")) return null;
    const name = item.name?.trim() || email.split("@")[0];
    const subject = item.subject?.trim() || null;
    if (name.length > 80 || (subject && subject.length > 80)) return null;
    byEmail.set(email, { email, name, subject });
  }
  if (emails.some(email => !byEmail.has(email))) return null;
  return emails.map(email => byEmail.get(email)!);
}

type PurchaseDetails = { teachers?: unknown; notes?: unknown; expectedSchoolLicenseId?: unknown };

export async function registerCoveredPurchase(request: Request, schoolName: string, emails: string[], data: PurchaseDetails) {
  const expected = data.expectedSchoolLicenseId;
  if (expected !== undefined && (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected <= 0)) {
    return NextResponse.json({ error: "확인한 학교 정보가 올바르지 않습니다. 학교명을 다시 확인해 주세요." }, { status: 400 });
  }
  let coverage: Awaited<ReturnType<typeof resolveSchoolLicense>>;
  try {
    coverage = await resolveSchoolLicense(schoolName);
  } catch {
    return NextResponse.json({ error: "지금 학교 이용권을 확인할 수 없습니다. 잠시 후 다시 신청해 주세요." }, { status: 503 });
  }
  if (expected !== undefined && (coverage.status !== "active" || coverage.school.id !== expected)) {
    return NextResponse.json({ error: "신청 전에 확인한 학교 이용권 정보가 달라졌습니다. 학교명을 다시 확인해 주세요." }, { status: 409 });
  }
  if (coverage.status === "none") return null;
  if (coverage.status === "ambiguous") {
    return NextResponse.json({ error: "같은 이름의 학교가 여러 곳입니다. 학교 등록 링크나 학교 코드로 신청해 주세요." }, { status: 409 });
  }
  if (coverage.status !== "active") {
    return NextResponse.json({ error: "학교 이용권 확인이 필요합니다. 오늘배움 담당자에게 문의해 주세요." }, { status: 409 });
  }
  if (process.env.PUBLIC_REGISTRATION_ENABLED === "false") {
    return NextResponse.json({ error: "지금은 학교 교사 등록을 접수할 수 없습니다. 잠시 후 다시 신청해 주세요." }, { status: 503 });
  }

  const entries = purchaseTeachers(emails, data.teachers === undefined ? legacyPurchaseTeachers(data.notes) : data.teachers);
  if (!entries) return NextResponse.json({ error: "교사 정보와 신청 이메일을 확인해 주세요." }, { status: 400 });
  const enrolled = await registerTeachers(coverage.school.id, entries);
  const results = [];
  for (const [index, member] of enrolled.entries()) {
    let mailStatus: string;
    try {
      mailStatus = await registrationMailStatus(request, member.teacher);
    } catch {
      // The roster is already saved. Allow this address to retry verification.
      mailStatus = "unavailable";
    }
    results.push({ email: entries[index].email, mailStatus });
  }
  const registered = enrolled.filter(member => !member.duplicate).length;
  return NextResponse.json({
    success: true, registrationMode: "school", schoolId: coverage.school.id, schoolName: coverage.school.name,
    registered, duplicates: enrolled.length - registered, results,
  });
}
