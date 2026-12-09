import { randomBytes, createHash } from "node:crypto";
import { db } from "@/db";
import { teachers, schools, emailVerificationTokens } from "@/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { checkEmailSendLimit, isValidEmail } from "@/lib/security";
import { getTransporter, BASE_URL, escapeHtml, logEmail } from "@/lib/email";

export function hashVerificationToken(token:string) { return `sha256:${createHash("sha256").update(token).digest("hex")}`; }
export async function findRegistrationSchool(body:Record<string,unknown>) {
 if(Number.isSafeInteger(body.schoolId)&&Number(body.schoolId)>0) {
  const [school]=await db.select().from(schools).where(eq(schools.id,Number(body.schoolId))); return school;
 }
 if(typeof body.schoolCode==='string'&&body.schoolCode.trim()) {
  const [school]=await db.select().from(schools).where(eq(schools.code,body.schoolCode.trim().toUpperCase())); return school;
 }
 return null;
}
// 취소 학교는 화면(검색·코드·/j 링크)뿐 아니라 서버에서도 신규 등록을 받지 않는다.
export const CANCELLED_SCHOOL_ERROR='취소된 학교입니다. 학교 단체구매 신청이 종료되었어요.';
export function isCancelledSchool(school:{team:string|null}) { return school.team==='취소'; }
export async function sendVerification(request:Request, teacher:{id:number;email:string}) {
 const limited=await checkEmailSendLimit(request,teacher.email);
 if(limited) return {status:limited.status===503?'unavailable':'limited'};
 const token=randomBytes(32).toString('hex');
 await db.insert(emailVerificationTokens).values({teacherId:teacher.id,code:'disabled',token:hashVerificationToken(token),expiresAt:new Date(Date.now()+30*60*1000)});
 const subject='Snorkl 이메일 확인';
 try {
  const transporter=getTransporter(); if(!transporter) throw new Error('Mail transport unavailable');
  await transporter.sendMail({from:process.env.GMAIL_USER,to:teacher.email,subject,html:`<p>Snorkl 등록을 완료하려면 이메일을 확인해 주세요.</p><p><a href="${escapeHtml(BASE_URL)}/register/verify/${token}">이메일 확인</a></p><p>30분 안에 확인해 주세요. 신청한 적이 없다면 이 메일을 무시해 주세요.</p>`});
  await logEmail({to:teacher.email,subject,kind:'teacher_verification',status:'success'});
  return {status:'sent'};
 } catch(error) {
  console.error('[verification-mail] failed',error);
  await logEmail({to:teacher.email,subject,kind:'teacher_verification',status:'failed'});
  return {status:'failed'};
 }
}
const registrationFields = {
  id: teachers.id,
  email: teachers.email,
  verificationStatus: teachers.verificationStatus,
  approvedBy: teachers.approvedBy,
  status: teachers.status,
};

export type TeacherRegistration = { name: string; email: string; subject: string | null };

// Write missing members together. Retrying a partially delivered verification batch
// reuses the same teacher rows and keeps each existing registration's approval state.
export async function registerTeachers(schoolId: number, entries: TeacherRegistration[]) {
  const matches = (emails: string[]) => and(eq(teachers.schoolId, schoolId), inArray(teachers.email, emails));
  const existing = await db.select(registrationFields).from(teachers)
    .where(matches(entries.map(entry => entry.email)));
  const byEmail = new Map(existing.map(teacher => [teacher.email, teacher]));
  const missing = entries.filter(entry => !byEmail.has(entry.email)).sort((a, b) => a.email.localeCompare(b.email));
  const inserted = missing.length ? await db.insert(teachers)
    .values(missing.map(entry => ({
      ...entry, schoolId, verificationStatus: 'unverified', status: 'pending', emailVerifiedAt: null,
    })))
    .onConflictDoNothing().returning(registrationFields) : [];
  for (const teacher of inserted) byEmail.set(teacher.email, teacher);
  const insertedEmails = new Set(inserted.map(teacher => teacher.email));

  // A concurrent submission can win the unique-key race. Recover the special
  // receipt in that case without requesting a second ordinary verification email.
  const raced = missing.filter(entry => !byEmail.has(entry.email)).map(entry => entry.email);
  if (raced.length) {
    const prior = await db.select(registrationFields).from(teachers)
      .where(and(matches(raced), eq(teachers.approvedBy, 'prior_dispatch')));
    for (const teacher of prior) byEmail.set(teacher.email, teacher);
  }
  return entries.map(entry => ({ teacher: byEmail.get(entry.email), duplicate: !insertedEmails.has(entry.email) }));
}

export async function registerTeacher(schoolId: number, name: string, email: string, subject: string | null) {
  const [result] = await registerTeachers(schoolId, [{ name, email, subject }]);
  return result;
}

export async function registrationMailStatus(request: Request, teacher: Awaited<ReturnType<typeof registerTeacher>>['teacher']) {
  if (teacher?.verificationStatus === 'approved' && teacher.approvedBy === 'prior_dispatch'
      && (teacher.status === 'sent' || teacher.status === 'upgraded')) return 'prior_dispatch';
  if (teacher?.verificationStatus === 'unverified') return (await sendVerification(request, teacher)).status;
  return 'already_registered';
}
export function normalizedEmail(value:unknown) {return typeof value==='string'&&value.trim().length<=254&&isValidEmail(value.trim())?value.trim().toLowerCase():null;}
