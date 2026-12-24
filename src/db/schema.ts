import { boolean, check, date, doublePrecision, index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

export const schools = pgTable("schools", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  code: text("code").notNull().unique(),
  nameEn: text("name_en"),
  domain: text("domain"),
  allowedDomains: text("allowed_domains"), // 콤마 구분 다중 도메인 (domain 보강) — 자동 승인 판정용
  region: text("region"),
  team: text("team"),
  // 신규 학교(결제 필요) 첫 승인 때 만든 학교 계정·청구 요청. 학교당 1회 — 값이 있으면 이후 교사는 일반 발송.
  billingAccountRequestId: integer("billing_account_request_id").references(() => accountRequests.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("schools_team_idx").on(table.team),
  index("schools_region_idx").on(table.region),
  uniqueIndex("schools_billing_account_request_unique_idx")
    .on(table.billingAccountRequestId)
    .where(sql`${table.billingAccountRequestId} is not null`),
]);

export const teachers = pgTable("teachers", {
  id: serial("id").primaryKey(),
  schoolId: integer("school_id")
    .notNull()
    .references(() => schools.id),
  name: text("name").notNull(),
  email: text("email").notNull(),
  subject: text("subject"),
  status: text("status").notNull().default("pending"), // pending | sent | upgraded
  notifiedAt: timestamp("notified_at"),
  // 검증 파이프라인: unverified → email_verified → approved | rejected
  verificationStatus: text("verification_status").notNull().default("unverified"),
  emailVerifiedAt: timestamp("email_verified_at"), // OTP 확인 시각 = 승인 큐 진입 시각
  approvedAt: timestamp("approved_at"),
  approvedBy: text("approved_by"), // domain | school_admin:<email> | hq | legacy
  rejectedReason: text("rejected_reason"),
  escalatedAt: timestamp("escalated_at"), // 본사 큐로 이관된 시각 (null=미이관)
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("teachers_school_id_idx").on(table.schoolId),
  uniqueIndex("teachers_school_email_unique_idx").on(table.schoolId, table.email),
  index("teachers_status_idx").on(table.status),
  index("teachers_created_at_idx").on(table.createdAt),
  index("teachers_school_vstatus_idx").on(table.schoolId, table.verificationStatus),
]);

export const schoolRequests = pgTable("school_requests", {
  id: serial("id").primaryKey(),
  channel: text("channel").notNull().default("company"), // company | school_store | partner
  name: text("name").notNull(),
  nameEn: text("name_en"),
  region: text("region"),
  domain: text("domain"),
  contactName: text("contact_name").notNull(),
  contactEmail: text("contact_email").notNull(),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  rejectReason: text("reject_reason"),
  // 학교 등록 승인 후 관리자가 명시적으로 생성한 학교 계정·청구 요청.
  // DB FK가 정합성을 보장하며, nullable이므로 기존 학교 요청은 영향을 받지 않는다.
  accountRequestId: integer("account_request_id"),
  billingRequestCreatedAt: timestamp("billing_request_created_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  reviewedAt: timestamp("reviewed_at"),
}, (table) => [
  index("school_requests_status_created_at_idx").on(table.status, table.createdAt),
  uniqueIndex("school_requests_account_request_unique_idx")
    .on(table.accountRequestId)
    .where(sql`${table.accountRequestId} is not null`),
]);

export const accountRequests = pgTable("account_requests", {
  tokenExpiresAt: timestamp("token_expires_at").default(sql`(now() AT TIME ZONE 'UTC') + interval '30 days'`),
  id: serial("id").primaryKey(),
  channel: text("channel").notNull().default("company"), // company | school_store
  applicantType: text("applicant_type").notNull().default("school"), // school | individual
  type: text("type").notNull().default("upgrade"), // upgrade | email_change | type_change | extension
  schoolName: text("school_name").notNull(),
  schoolNameEn: text("school_name_en"),
  emails: text("emails").notNull(),
  accountType: text("account_type").default("teacher"),
  quantity: integer("quantity").default(1),
  oldEmail: text("old_email"),
  fromType: text("from_type"),
  extensionDate: text("extension_date"),
  // 결제 기간(년) — 0.5, 1 또는 2. 연장 날짜만으로는 몇 년치 청구인지 알 수 없다.
  termYears: doublePrecision("term_years").notNull().default(1),
  notes: text("notes"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  archiveReason: text("archive_reason"),
  status: text("status").notNull().default("draft"), // draft | sent | processed | invoiced | paid
  // 인보이스가 필요한 요청인지 — true 일 때만 본사 정산 담당(Cailie)을 CC 에 포함한다.
  // 기본값 true: 빠뜨렸을 때 인보이스 누락 손실 > 메일 한 통 더 가는 비용.
  needsInvoice: boolean("needs_invoice").notNull().default(true),
  invoiceNumber: text("invoice_number"),
  invoiceAmount: text("invoice_amount"),
  invoiceDueDate: date("invoice_due_date"), // 'YYYY-MM-DD' 문자열로 직렬화
  paymentLink: text("payment_link"),
  paymentDate: date("payment_date"), // 'YYYY-MM-DD' 문자열로 직렬화
  paymentMethod: text("payment_method"),
  // Gmail 메시지 단위 선점키. thread는 인보이스와 영수증이 같을 수 있으므로 고유하지 않다.
  invoiceGmailMessageId: text("invoice_gmail_message_id"),
  invoiceGmailThreadId: text("invoice_gmail_thread_id"),
  receiptGmailMessageId: text("receipt_gmail_message_id"),
  receiptGmailThreadId: text("receipt_gmail_thread_id"),
  // 본사 메일 2단계 발송 원장. Jon 성공 후 Cailie 실패를 durable partial success로 보존한다.
  processingEmailSendStartedAt: timestamp("processing_email_send_started_at"),
  processingEmailSentAt: timestamp("processing_email_sent_at"),
  invoiceEmailSendStartedAt: timestamp("invoice_email_send_started_at"),
  invoiceEmailSentAt: timestamp("invoice_email_sent_at"),
  invoiceEmailLastError: text("invoice_email_last_error"),
  confirmToken: text("confirm_token").unique(),
  confirmedAt: timestamp("confirmed_at"),
  // 협력사 신청의 부모·항목 식별자. 협력사 이메일은 이 DB에 저장하지 않는다.
  partnerRequestId: text("partner_request_id"),
  partnerItemId: text("partner_item_id"),
  partnerRevision: integer("partner_revision"),
  partnerPayloadHash: text("partner_payload_hash"),
  teacherName: text("teacher_name"),
  subject: text("subject"),
  partnerLifecycleState: text("partner_lifecycle_state").notNull().default("active"), // active | cancelled
  partnerNotificationOperationId: text("partner_notification_operation_id"),
  partnerNotificationSentAt: timestamp("partner_notification_sent_at"),
  // market 주문 수신 추적. 기존 수동/공개 요청은 모두 null이며 market API 수신 건만 채운다.
  externalSource: text("external_source"),
  marketRequestId: text("market_request_id"),
  marketOrderId: text("market_order_id"),
  orderNumber: text("order_number"),
  idempotencyKey: text("idempotency_key"),
  externalPayloadHash: text("external_payload_hash"),
  draftOnly: boolean("draft_only").notNull().default(false),
  // 계정정보 최종 제출 소속. 다른 collection으로 바꾸거나 삭제하지 않는다.
  marketCollectionId: text("market_collection_id"),
  // Market 주문 취소 saga 상태. 실제 경합 차단의 SSOT는 market_order_void_fences이며,
  // 이 컬럼들은 개별 요청의 감사 추적·UI/상태 되읽기용이다.
  marketVoidState: text("market_void_state").notNull().default("active"), // active | non_voidable | prepared | voided
  marketVoidOperationId: text("market_void_operation_id"),
  marketVoidPreparedAt: timestamp("market_void_prepared_at"),
  marketVoidedAt: timestamp("market_voided_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("account_requests_status_created_at_idx").on(table.status, table.createdAt),
  index("account_requests_created_at_idx").on(table.createdAt),
  uniqueIndex("account_requests_invoice_gmail_message_id_unique_idx").on(table.invoiceGmailMessageId),
  uniqueIndex("account_requests_receipt_gmail_message_id_unique_idx").on(table.receiptGmailMessageId),
  uniqueIndex("account_requests_idempotency_key_unique_idx").on(table.idempotencyKey),
  uniqueIndex("account_requests_external_request_unique_idx").on(table.externalSource, table.marketRequestId),
  index("account_requests_market_order_id_idx").on(table.marketOrderId),
  index("account_requests_market_collection_id_idx").on(table.marketCollectionId),
  index("account_requests_partner_request_idx").on(table.partnerRequestId, table.partnerRevision),
  uniqueIndex("account_requests_partner_item_unique_idx").on(table.partnerRequestId, table.partnerItemId),
  index("account_requests_order_number_idx").on(table.orderNumber),
  index("account_requests_market_void_state_idx").on(table.marketVoidState),
  check("account_requests_term_years_check", sql`${table.termYears} in (0.5, 1, 2)`),
  check(
    "account_requests_market_void_state_check",
    sql`${table.marketVoidState} in ('active', 'non_voidable', 'prepared', 'voided')`,
  ),
]);

/** Market 계정정보의 한 번 제출과 그 결과 요청 ID를 영구 보존한다. */
export const marketAccountCollectionSync = pgTable("market_account_collection_sync", {
  collectionId: text("collection_id").primaryKey(),
  submissionHash: text("submission_hash").notNull(),
  payloadHash: text("payload_hash").notNull(),
  sourceKind: text("source_kind").notNull(),
  marketOrderId: text("market_order_id"),
  orderNumber: text("order_number"),
  requestIds: jsonb("request_ids").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index("market_account_collection_sync_requests_idx").using('gin', table.requestIds),
  check("market_account_collection_sync_hash_check", sql`${table.submissionHash} ~ '^[a-f0-9]{64}$' AND ${table.payloadHash} ~ '^[a-f0-9]{64}$'`),
  check("market_account_collection_sync_source_check", sql`(${table.sourceKind} = 'order' AND ${table.marketOrderId} IS NOT NULL AND ${table.orderNumber} IS NOT NULL) OR (${table.sourceKind} = 'external' AND ${table.marketOrderId} IS NULL AND ${table.orderNumber} IS NULL)`),
  check("market_account_collection_sync_requests_check", sql`jsonb_typeof(${table.requestIds}) = 'array' AND jsonb_array_length(${table.requestIds}) BETWEEN 1 AND 30`),
]);

/** 월 2회 본사 청구 목록의 불변 원장. */
export const billingCycles = pgTable("billing_cycles", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  kind: text("kind").notNull().default("regular"), // regular | backlog
  status: text("status").notNull().default("collecting"),
  periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
  periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  sendStartedAt: timestamp("send_started_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  requestGmailMessageId: text("request_gmail_message_id"),
  invoiceNumber: text("invoice_number"),
  invoiceGmailMessageId: text("invoice_gmail_message_id"),
  receiptGmailMessageId: text("receipt_gmail_message_id"),
  invoiceReceivedAt: timestamp("invoice_received_at", { withTimezone: true }),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("billing_cycles_status_period_end_idx").on(table.status, table.periodEnd),
  uniqueIndex("billing_cycles_invoice_gmail_message_id_unique_idx").on(table.invoiceGmailMessageId),
  uniqueIndex("billing_cycles_request_gmail_message_id_unique_idx").on(table.requestGmailMessageId),
  uniqueIndex("billing_cycles_receipt_gmail_message_id_unique_idx").on(table.receiptGmailMessageId),
  check("billing_cycles_kind_check", sql`${table.kind} in ('regular', 'backlog')`),
  check(
    "billing_cycles_status_check",
    sql`${table.status} in ('collecting', 'ready', 'sending', 'sent', 'send_unknown', 'invoice_mismatch', 'invoiced', 'payment_mismatch', 'paid', 'empty')`,
  ),
  check("billing_cycles_period_check", sql`${table.periodEnd} > ${table.periodStart}`),
]);

/** 주기 마감 후에도 바뀌지 않는 요청별 청구 스냅샷. */
export const billingCycleItems = pgTable("billing_cycle_items", {
  id: serial("id").primaryKey(),
  cycleId: integer("cycle_id")
    .notNull()
    .references(() => billingCycles.id, { onDelete: "restrict" }),
  accountRequestId: integer("account_request_id")
    .notNull()
    .references(() => accountRequests.id, { onDelete: "restrict" }),
  schoolNameEn: text("school_name_en").notNull(),
  requestType: text("request_type").notNull(),
  accountType: text("account_type"),
  quantity: integer("quantity").notNull().default(1),
  extensionDate: text("extension_date"),
  termYears: doublePrecision("term_years").notNull().default(1),
  includedAt: timestamp("included_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("billing_cycle_items_cycle_id_idx").on(table.cycleId),
  uniqueIndex("billing_cycle_items_account_request_unique_idx").on(table.accountRequestId),
  check("billing_cycle_items_quantity_check", sql`${table.quantity} > 0`),
  check("billing_cycle_items_term_years_check", sql`${table.termYears} in (0.5, 1, 2)`),
]);

/** 협력사 신청 배치의 멱등 원장. 응답 유실 후 같은 operation은 결과를 재사용한다. */
export const partnerRequestOperations = pgTable("partner_request_operations", {
  operationId: text("operation_id").primaryKey(),
  partnerRequestId: text("partner_request_id").notNull(),
  revision: integer("revision").notNull(),
  mode: text("mode").notNull(),
  payloadHash: text("payload_hash").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("partner_request_operations_request_idx").on(table.partnerRequestId, table.revision),
  check("partner_request_operations_mode_check", sql`${table.mode} in ('upsert', 'cancel')`),
]);

/**
 * Market 주문 단위 취소 fence.
 *
 * 같은 주문에 여러 account_request가 있거나 아직 원격 create가 도착하지 않았어도
 * 한 행의 조건부 UPDATE로 발송 선점(non_voidable)과 취소 선점(prepared)을 직렬화한다.
 */
export const marketOrderVoidFences = pgTable("market_order_void_fences", {
  marketOrderId: text("market_order_id").primaryKey(),
  orderNumber: text("order_number").notNull(),
  state: text("state").notNull().default("active"), // active | non_voidable | prepared | voided
  operationId: text("operation_id"),
  reasonCode: text("reason_code"),
  requestFingerprint: text("request_fingerprint"),
  version: integer("version").notNull().default(0),
  preparedAt: timestamp("prepared_at"),
  voidedAt: timestamp("voided_at"),
  abortedAt: timestamp("aborted_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("market_order_void_fences_state_idx").on(table.state),
  index("market_order_void_fences_operation_id_idx").on(table.operationId),
  uniqueIndex("market_order_void_fences_operation_id_unique_idx")
    .on(table.operationId)
    .where(sql`${table.operationId} is not null`),
  check(
    "market_order_void_fences_state_check",
    sql`${table.state} in ('active', 'non_voidable', 'prepared', 'voided')`,
  ),
]);

/** abort/commit 이전 operationId까지 영구 보존하는 ABA 방지 원장. */
export const marketOrderVoidOperations = pgTable("market_order_void_operations", {
  operationId: text("operation_id").primaryKey(),
  marketOrderId: text("market_order_id")
    .notNull()
    .references(() => marketOrderVoidFences.marketOrderId, { onDelete: "restrict" }),
  orderNumber: text("order_number").notNull(),
  requestFingerprint: text("request_fingerprint").notNull(),
  state: text("state").notNull(), // prepared | aborted | voided
  preparedAt: timestamp("prepared_at").defaultNow().notNull(),
  abortedAt: timestamp("aborted_at"),
  voidedAt: timestamp("voided_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("market_order_void_operations_order_id_idx").on(table.marketOrderId),
  check(
    "market_order_void_operations_state_check",
    sql`${table.state} in ('prepared', 'aborted', 'voided')`,
  ),
]);

export const upgradeBatches = pgTable("upgrade_batches", {
  tokenExpiresAt: timestamp("token_expires_at").default(sql`(now() AT TIME ZONE 'UTC') + interval '30 days'`),
  id: serial("id").primaryKey(),
  token: text("token").notNull().unique(),
  teacherIds: text("teacher_ids").notNull(), // JSON array of teacher IDs
  confirmedIds: text("confirmed_ids"), // JSON array of confirmed teacher IDs
  status: text("status").notNull().default("pending"), // pending | confirmed
  createdAt: timestamp("created_at").defaultNow().notNull(),
  confirmedAt: timestamp("confirmed_at"),
});

export const domainRequests = pgTable("domain_requests", {
  tokenExpiresAt: timestamp("token_expires_at").default(sql`(now() AT TIME ZONE 'UTC') + interval '30 days'`),
  id: serial("id").primaryKey(),
  schoolName: text("school_name").notNull(),
  schoolNameEn: text("school_name_en"),
  domain: text("domain").notNull(),
  team: text("team"),
  note: text("note"),
  status: text("status").notNull().default("pending"), // pending | done | invoiced | paid
  confirmToken: text("confirm_token").notNull().unique(),
  confirmedAt: timestamp("confirmed_at"),
  invoiceNumber: text("invoice_number").default(""),
  invoiceAmount: text("invoice_amount").default(""),
  invoiceDueDate: text("invoice_due_date").default(""),
  paymentLink: text("payment_link").default(""),
  paymentDate: text("payment_date").default(""),
  paymentMethod: text("payment_method").default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("domain_requests_status_idx").on(table.status),
  index("domain_requests_created_at_idx").on(table.createdAt),
]);

export const teams = pgTable("teams", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(), // "서울1팀", "경기7팀", "취소" 등 — schools.team 과 동일 문자열
  labelEn: text("label_en"),
  colorPalette: text("color_palette"), // tailwind color name e.g. "blue", "rose"
  isActive: integer("is_active").notNull().default(1), // 1=active, 0=deactivated
  kind: text("kind").notNull().default("group"), // group | individual | system (취소 등)
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("teams_code_idx").on(table.code),
]);

export const emailLogs = pgTable("email_logs", {
  id: serial("id").primaryKey(),
  toEmail: text("to_email").notNull(),
  subject: text("subject").notNull(),
  kind: text("kind").notNull(), // batch_notification | teacher_upgraded | account_confirm | account_email | stale_reminder | daily_digest | school_code | admin_request
  status: text("status").notNull(), // sending | success | failed | skipped
  errorMessage: text("error_message"),
  relatedType: text("related_type"), // teacher | account_request | upgrade_batch | school_request
  relatedId: integer("related_id"),
  dispatchKey: text("dispatch_key"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("email_logs_created_at_idx").on(table.createdAt),
  index("email_logs_status_idx").on(table.status),
  index("email_logs_kind_idx").on(table.kind),
  uniqueIndex("email_logs_dispatch_key_unique_idx")
    .on(table.dispatchKey)
    .where(sql`${table.dispatchKey} is not null`),
]);

// 학교 관리자 (공동구매 총무) — 한 학교에 복수 허용. 매직링크 로그인 대상.
export const schoolAdmins = pgTable("school_admins", {
  id: serial("id").primaryKey(),
  schoolId: integer("school_id")
    .notNull()
    .references(() => schools.id),
  email: text("email").notNull(),
  role: text("role").notNull().default("admin"), // admin
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("school_admins_email_idx").on(table.email),
  uniqueIndex("school_admins_school_email_unique_idx").on(table.schoolId, table.email),
]);

// 교사 이메일 소유 증명 (OTP 6자리 + 매직링크 토큰)
export const emailVerificationTokens = pgTable("email_verification_tokens", {
  id: serial("id").primaryKey(),
  teacherId: integer("teacher_id")
    .notNull()
    .references(() => teachers.id),
  code: text("code").notNull(), // 6자리 OTP
  token: text("token").notNull().unique(), // 매직링크용 토큰
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("email_verification_tokens_teacher_idx").on(table.teacherId),
  index("email_verification_tokens_token_idx").on(table.token),
]);

// 학교 관리자 매직링크 로그인 토큰
export const schoolLoginTokens = pgTable("school_login_tokens", {
  browserHash: text("browser_hash"),
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  schoolId: integer("school_id")
    .notNull()
    .references(() => schools.id),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("school_login_tokens_token_idx").on(table.token),
]);

/** 학교장터 계정 입력용 서명 링크를 짧은 코드로 찾는 별도 원장. */
export const schoolStoreInputLinks = pgTable("school_store_input_links", {
  codeHash: text("code_hash").primaryKey(),
  signedToken: text("signed_token").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("school_store_input_links_expires_at_idx").on(table.expiresAt),
  check("school_store_input_links_code_hash_check", sql`${table.codeHash} ~ '^[a-f0-9]{64}$'`),
  check("school_store_input_links_token_length_check", sql`length(${table.signedToken}) between 1 and 4096`),
  check("school_store_input_links_expiry_check", sql`${table.expiresAt} > ${table.createdAt}`),
]);

export const schoolsRelations = relations(schools, ({ many }) => ({
  teachers: many(teachers),
  admins: many(schoolAdmins),
}));

export const schoolAdminsRelations = relations(schoolAdmins, ({ one }) => ({
  school: one(schools, {
    fields: [schoolAdmins.schoolId],
    references: [schools.id],
  }),
}));

export const teachersRelations = relations(teachers, ({ one }) => ({
  school: one(schools, {
    fields: [teachers.schoolId],
    references: [schools.id],
  }),
}));
