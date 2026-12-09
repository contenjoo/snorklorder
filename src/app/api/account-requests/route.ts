export const dynamic = "force-dynamic";
import { withAccountHistory } from "@/lib/account-history-db";
import { isLegacyPersonalForm, registerCoveredPurchase } from "@/lib/personal-purchase-registration";
import { NextRequest, NextResponse, after } from "next/server";
import { db } from "@/db";
import { accountRequests, billingCycleItems, billingCycles, marketOrderVoidFences } from "@/db/schema";
import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { checkAuth } from "@/lib/auth";
import { checkRateLimit, createRateLimitResponse, isValidEmail, normalizeText } from "@/lib/security";
import { sendAccountUpgradeCompletion } from "@/lib/email";
// 인보이스 필요 여부 기본값은 SSOT 한 곳에서만 정의한다 (미리보기/발송/저장이 갈라지지 않도록).
import { defaultNeedsInvoice, normalizeTermYears } from "@/lib/account-email-template";
import { extensionRequestError } from "@/lib/account-extension";
import {
  hydrateAccountRequestSchoolNames,
  resolveAccountRequestSchoolNameEn,
} from "@/lib/account-request-school-name";
import {
  MARKET_DRAFT_DELIVERY_MODE,
  classifyMarketReplay,
  containsMarketIdentity,
  hashMarketPayload,
  validateMarketEnvelope,
  validateMarketQuantity,
  type MarketEnvelope,
} from "@/lib/market-account-request";
import { shouldMarkInvoicedOnNumberEntry } from "@/lib/account-email-template";
import { authorizeMarketStatusRequest } from "@/lib/market-status";
import { isProcessingConfirmed } from "@/lib/account-processing";
import { processingConfirmationValues, pendingProcessingConfirmationCondition } from "@/lib/processing-confirmation-db";
import { claimAccountRequestSideEffects } from "@/lib/market-void-db";
import { getReceiverFulfillmentPausedResponse } from "@/lib/receiver-fulfillment-pause";
import { collectionWriteErrorCode } from "@/lib/market-account-collection";
import {
  hasMarketLegacyOrderNote,
  isMarketLegacyAuditRequest,
} from "@/lib/market-legacy-audit";

type ExistingMarketRequest = {
  id: number;
  status: string;
  externalSource: string | null;
  marketRequestId: string | null;
  marketOrderId: string | null;
  idempotencyKey: string | null;
  externalPayloadHash: string | null;
  marketVoidState: string;
};

function normalizeOptionalText(value: unknown, maxLength: number): string | null {
  return typeof value === "string" && value.trim() ? normalizeText(value, maxLength) : null;
}

function legacyMarketIdentityRequiredResponse() {
  return NextResponse.json({
    success: false,
    code: "MARKET_LEGACY_IDENTITY_REQUIRED",
    error: "Legacy Market order notes are no longer accepted without strict Market identity.",
  }, { status: 409 });
}

async function findExistingMarketRequest(envelope: MarketEnvelope): Promise<ExistingMarketRequest | null> {
  const rows = await db
    .select({
      id: accountRequests.id,
      status: accountRequests.status,
      externalSource: accountRequests.externalSource,
      marketRequestId: accountRequests.marketRequestId,
      marketOrderId: accountRequests.marketOrderId,
      idempotencyKey: accountRequests.idempotencyKey,
      externalPayloadHash: accountRequests.externalPayloadHash,
      marketVoidState: accountRequests.marketVoidState,
    })
    .from(accountRequests)
    .where(
      or(
        eq(accountRequests.idempotencyKey, envelope.idempotencyKey),
        and(
          eq(accountRequests.externalSource, envelope.externalSource),
          eq(accountRequests.marketRequestId, envelope.marketRequestId),
        ),
      ),
    )
    .limit(2);

  return rows.find((row) => row.idempotencyKey === envelope.idempotencyKey)
    ?? rows.find(
      (row) => row.externalSource === envelope.externalSource
        && row.marketRequestId === envelope.marketRequestId,
    )
    ?? null;
}

async function marketReplayResponse(
  existing: ExistingMarketRequest,
  envelope: MarketEnvelope,
  payloadHash: string,
) {
  const [fence] = existing.marketOrderId
    ? await db
        .select({ state: marketOrderVoidFences.state })
        .from(marketOrderVoidFences)
        .where(eq(marketOrderVoidFences.marketOrderId, existing.marketOrderId))
        .limit(1)
    : [];
  const voidState = fence?.state ?? existing.marketVoidState;
  if (voidState === "prepared") {
    return NextResponse.json({
      success: false,
      code: "MARKET_REQUEST_VOID_PREPARED",
      error: "This Market order is being cancelled.",
    }, { status: 409 });
  }
  if (voidState === "voided") {
    return NextResponse.json({
      success: false,
      code: "MARKET_REQUEST_VOIDED",
      error: "This Market order has been voided.",
    }, { status: 410 });
  }

  const sameIdentity = existing.externalSource === envelope.externalSource
    && existing.marketRequestId === envelope.marketRequestId
    && existing.idempotencyKey === envelope.idempotencyKey;
  const replay = sameIdentity
    ? classifyMarketReplay(existing.externalPayloadHash, payloadHash)
    : "conflict";

  if (replay === "conflict") {
    return NextResponse.json(
      { error: "Idempotency key or market request identity conflicts with an existing request" },
      { status: 409 },
    );
  }

  return NextResponse.json({
    success: true,
    requestId: existing.id,
    status: existing.status,
    created: false,
    duplicate: true,
    deliveryMode: MARKET_DRAFT_DELIVERY_MODE,
  });
}

export async function GET(req: NextRequest) {
  if (!(await checkAuth())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await db
    .select()
    .from(accountRequests)
    .where(req.nextUrl.searchParams.get("includeArchived") === "1" ? undefined : isNull(accountRequests.archivedAt))
    .orderBy(desc(accountRequests.createdAt));
  const marketOrderIds = [...new Set(
    result
      .filter((row) => row.externalSource === "market" && row.marketOrderId)
      .map((row) => row.marketOrderId as string),
  )];
  const fences = marketOrderIds.length > 0
    ? await db
        .select({ marketOrderId: marketOrderVoidFences.marketOrderId, state: marketOrderVoidFences.state })
        .from(marketOrderVoidFences)
        .where(inArray(marketOrderVoidFences.marketOrderId, marketOrderIds))
    : [];
  const fenceState = new Map(fences.map((fence) => [fence.marketOrderId, fence.state]));
  const cycleRows = result.length > 0
    ? await db.select({
      requestId: billingCycleItems.accountRequestId,
      cycleId: billingCycleItems.cycleId,
      cycleCode: billingCycles.code,
      cycleStatus: billingCycles.status,
    }).from(billingCycleItems)
      .innerJoin(billingCycles, eq(billingCycleItems.cycleId, billingCycles.id))
      .where(inArray(billingCycleItems.accountRequestId, result.map((row) => row.id)))
    : [];
  const cycleByRequest = new Map(cycleRows.map((row) => [row.requestId, row]));
  const hydrated = await hydrateAccountRequestSchoolNames(result);
  return NextResponse.json((await withAccountHistory(hydrated)).map((row) => ({
    ...row,
    billingCycleId: cycleByRequest.get(row.id)?.cycleId ?? null,
    billingCycleCode: cycleByRequest.get(row.id)?.cycleCode ?? null,
    billingCycleStatus: cycleByRequest.get(row.id)?.cycleStatus ?? null,
    marketVoidState: row.marketOrderId
      ? fenceState.get(row.marketOrderId) ?? row.marketVoidState
      : row.marketVoidState,
  })));
}

export async function POST(req: NextRequest) {
  try {
  const body = await req.json().catch(()=>null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({error:"Invalid JSON"},{status:400});
  const { action, id, ...data } = body;

  if (action === "create") {
    // API 키 인증은 market 전용 수신 계약이다. 잘못된 키를 공개 폼으로 강등하지 않는다.
    const apiKey = req.headers.get("x-api-key");
    const marketAuth = authorizeMarketStatusRequest(apiKey, process.env.INTEGRATION_API_KEY);
    const isApiKeyAuth = marketAuth.ok;
    if (apiKey !== null && !marketAuth.ok) {
      return NextResponse.json({ error: marketAuth.error }, { status: marketAuth.status });
    }

    // The public purchase form can also be used by a signed-in administrator.
    const isPersonalForm = data.registrationSource === "personal_purchase" || isLegacyPersonalForm(data);
    const isAuthenticated = isApiKeyAuth || (!isPersonalForm && await checkAuth());
    if (!isApiKeyAuth && containsMarketIdentity(data)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!isAuthenticated) {
      const rateLimit = await checkRateLimit({
        request: req,
        key: "public-account-request",
        limit: 5,
        windowMs: 10 * 60 * 1000,
      });

      if (!rateLimit.ok) {
        return createRateLimitResponse("Too many account requests. Please try again later.", rateLimit.retryAfter);
      }
    }

    if (typeof data.schoolName !== "string" || typeof data.emails !== "string" || !data.schoolName || !data.emails) {
      return NextResponse.json({ error: "schoolName and emails are required" }, { status: 400 });
    }

    let marketEnvelope: MarketEnvelope | null = null;

    // API-key caller는 market의 멱등 초안 생성 계약만 사용할 수 있다.
    if (isApiKeyAuth) {
      const VALID_APPLICANT_TYPES = ["school", "individual"] as const;
      const VALID_TYPES = ["upgrade", "email_change", "type_change", "extension"] as const;
      const VALID_ACCOUNT_TYPES = ["teacher", "admin"] as const;
      const VALID_CHANNELS = ["company", "school_store"] as const;

      if (data.applicantType !== undefined && !VALID_APPLICANT_TYPES.includes(data.applicantType)) {
        return NextResponse.json({ error: `Invalid applicantType: must be one of ${VALID_APPLICANT_TYPES.join(", ")}` }, { status: 400 });
      }
      if (data.type !== undefined && !VALID_TYPES.includes(data.type)) {
        return NextResponse.json({ error: `Invalid type: must be one of ${VALID_TYPES.join(", ")}` }, { status: 400 });
      }
      if (data.accountType !== undefined && !VALID_ACCOUNT_TYPES.includes(data.accountType)) {
        return NextResponse.json({ error: `Invalid accountType: must be one of ${VALID_ACCOUNT_TYPES.join(", ")}` }, { status: 400 });
      }
      if (data.channel !== undefined && !VALID_CHANNELS.includes(data.channel)) {
        return NextResponse.json({ error: `Invalid channel: must be one of ${VALID_CHANNELS.join(", ")}` }, { status: 400 });
      }
      if (data.quantity !== undefined) {
        const quantityResult = validateMarketQuantity(data.quantity);
        if (!quantityResult.ok) {
          return NextResponse.json({ error: quantityResult.error }, { status: 400 });
        }
        data.quantity = quantityResult.value;
      }
      if (data.needsInvoice !== undefined && typeof data.needsInvoice !== "boolean") {
        return NextResponse.json({ error: "Invalid needsInvoice: must be a boolean" }, { status: 400 });
      }

      if (!containsMarketIdentity(data)) {
        if (hasMarketLegacyOrderNote(data.notes)) {
          return legacyMarketIdentityRequiredResponse();
        }
        return NextResponse.json({
          error: "Strict Market identity envelope is required",
        }, { status: 400 });
      }
      const envelopeResult = validateMarketEnvelope(data);
      if (!envelopeResult.ok) {
        return NextResponse.json({ error: envelopeResult.error }, { status: 400 });
      }
      marketEnvelope = envelopeResult.value;
      if (req.headers.get("idempotency-key") !== marketEnvelope.idempotencyKey) {
        return NextResponse.json({
          error: "Idempotency-Key header must match idempotencyKey",
        }, { status: 400 });
      }
    }

    // 관리자 세션도 구 writer 표식으로 Market 요청을 우회 생성할 수 없다.
    // 공개 호출자의 notes는 아래에서 저장하지 않으므로 신뢰·판정 입력으로 쓰지 않는다.
    if (isAuthenticated && !marketEnvelope && hasMarketLegacyOrderNote(data.notes)) {
      return legacyMarketIdentityRequiredResponse();
    }

    const emailList = String(data.emails)
      .split(/[,;\n]+/)
      .map((email) => email.trim().toLowerCase())
      .filter((email) => email.length > 0);
    const uniqueValidEmails = [...new Set(emailList.filter((email) => isValidEmail(email)))];

    if (uniqueValidEmails.length === 0) {
      return NextResponse.json({ error: "At least one valid email is required" }, { status: 400 });
    }

    if (!isAuthenticated && uniqueValidEmails.length > 10) {
      return NextResponse.json({ error: "Public requests can include up to 10 emails" }, { status: 400 });
    }

    const normalizedSchoolName = normalizeText(String(data.schoolName), 120);
    const normalizedSchoolNameEn = normalizeOptionalText(data.schoolNameEn, 160);
    // notes는 관리자/API-key 전용이다. 공개 body의 notes는 저장하거나 신뢰하지 않는다.
    const normalizedNotes = isAuthenticated && typeof data.notes === "string"
      ? normalizeText(data.notes, 4000)
      : null;
    const normalizedOldEmail = isAuthenticated ? normalizeOptionalText(data.oldEmail, 254) : null;
    const normalizedFromType = isAuthenticated ? normalizeOptionalText(data.fromType, 80) : null;
    const normalizedExtensionDate = isAuthenticated ? normalizeOptionalText(data.extensionDate, 120) : null;

    if (!normalizedSchoolName) {
      return NextResponse.json({ error: "schoolName is required" }, { status: 400 });
    }

    if (!isAuthenticated) {
      if (String(data.schoolName).trim().length > 120 || emailList.some(email => !isValidEmail(email) || email.length > 254)) {
        return NextResponse.json({ error: "학교명과 신청 이메일을 확인해 주세요." }, { status: 400 });
      }
      const registration = await registerCoveredPurchase(req, normalizedSchoolName, uniqueValidEmails, data);
      if (registration) return registration;
    }

    const resolvedSchoolNameEn = await resolveAccountRequestSchoolNameEn(
      normalizedSchoolName,
      normalizedSchoolNameEn,
    );

    const insertedApplicantType = isAuthenticated ? (data.applicantType === "individual" ? "individual" : "school") : "school";
    const insertedType = isAuthenticated ? data.type || "upgrade" : "upgrade";
    const insertedAccountType = isAuthenticated ? data.accountType || "teacher" : "teacher";
    const insertedQuantity = isAuthenticated
      ? insertedType === "extension" ? (data.quantity ?? 1) : data.quantity || 1
      : uniqueValidEmails.length;
    const insertedChannel = isAuthenticated ? data.channel || "company" : "company";
    // 인보이스 필요 여부: 미지정 시 유형별 스마트 기본값.
    // 돈이 드는 유형(upgrade/extension)은 true, 단순 계정 정보 변경(email_change/type_change)은 false.
    const insertedNeedsInvoice =
      isAuthenticated && typeof data.needsInvoice === "boolean"
        ? data.needsInvoice
        : defaultNeedsInvoice(insertedType);
    // 결제 기간은 관리자 폼에서만 고른다. Market 주문은 payload hash 계약에 없으므로 기본 1년.
    const insertedTermYears = isAuthenticated && !marketEnvelope ? normalizeTermYears(data.termYears) : 1;

    const requestValues = {
      channel: insertedChannel,
      applicantType: insertedApplicantType,
      type: insertedType,
      schoolName: normalizedSchoolName,
      schoolNameEn: resolvedSchoolNameEn,
      emails: uniqueValidEmails.join(", "),
      accountType: insertedAccountType,
      quantity: insertedQuantity,
      oldEmail: normalizedOldEmail,
      fromType: normalizedFromType,
      extensionDate: normalizedExtensionDate,
      notes: normalizedNotes,
      needsInvoice: insertedNeedsInvoice,
      status: "draft",
    };

    const extensionError = extensionRequestError(requestValues);
    if (extensionError) return NextResponse.json({ error: extensionError }, { status: 400 });

    if (marketEnvelope) {
      const payloadHash = hashMarketPayload({
        ...requestValues,
        emails: [...uniqueValidEmails].sort(),
        externalSource: marketEnvelope.externalSource,
        marketRequestId: marketEnvelope.marketRequestId,
        marketOrderId: marketEnvelope.marketOrderId,
        orderNumber: marketEnvelope.orderNumber,
        draftOnly: true,
      });
      const existing = await findExistingMarketRequest(marketEnvelope);
      if (existing) return await marketReplayResponse(existing, marketEnvelope, payloadHash);

      try {
        const [item] = await db
          .insert(accountRequests)
          .values({
            ...requestValues,
            externalSource: marketEnvelope.externalSource,
            marketRequestId: marketEnvelope.marketRequestId,
            marketOrderId: marketEnvelope.marketOrderId,
            orderNumber: marketEnvelope.orderNumber,
            idempotencyKey: marketEnvelope.idempotencyKey,
            externalPayloadHash: payloadHash,
            draftOnly: true,
          })
          .returning({ id: accountRequests.id, status: accountRequests.status });

        if (!item) {
          return NextResponse.json({ error: "Failed to create account request" }, { status: 500 });
        }

        // 외부 주문 수신은 저장만 한다. Jon 메일은 기존 관리자 UI의 수동 발송만 허용한다.
        return NextResponse.json({
          success: true,
          requestId: item.id,
          status: item.status,
          created: true,
          duplicate: false,
          deliveryMode: MARKET_DRAFT_DELIVERY_MODE,
        });
      } catch (error) {
        const collectionCode = collectionWriteErrorCode(error);
        if (collectionCode) return NextResponse.json({ code: collectionCode, error: collectionCode }, { status: 409 });
        // 동시 재시도에서 unique 제약이 먼저 이긴 경우 동일 요청을 다시 찾아 멱등 응답한다.
        try {
          const raced = await findExistingMarketRequest(marketEnvelope);
          if (raced) return await marketReplayResponse(raced, marketEnvelope, payloadHash);
        } catch {
          // 개인정보나 SQL 오류 원문을 로그에 남기지 않고 일반 오류로 종료한다.
        }
        const [fence] = await db
          .select({ state: marketOrderVoidFences.state })
          .from(marketOrderVoidFences)
          .where(eq(marketOrderVoidFences.marketOrderId, marketEnvelope.marketOrderId))
          .limit(1)
          .catch(() => []);
        if (fence?.state === "prepared" || fence?.state === "voided") {
          return NextResponse.json({
            success: false,
            code: fence.state === "prepared" ? "MARKET_REQUEST_VOID_PREPARED" : "MARKET_REQUEST_VOIDED",
            error: fence.state === "prepared"
              ? "This Market order is being cancelled."
              : "This Market order has been voided.",
          }, { status: fence.state === "prepared" ? 409 : 410 });
        }
        return NextResponse.json({ error: "Failed to create account request" }, { status: 500 });
      }
    }

    const [item] = await db
      .insert(accountRequests)
      .values({ ...requestValues, termYears: insertedTermYears })
      .returning();

    // 자동 Jon 발송은 사용자 정책상 비활성. 정산 화면에서 수동으로 검토 후 발송.
    return NextResponse.json({
      success: true,
      requestId: item.id,
    });
  }

  if (!(await checkAuth())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (action === "update" && id) {
    const pausedResponse = getReceiverFulfillmentPausedResponse();
    if (pausedResponse) return pausedResponse;

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    const fields = ["channel", "applicantType", "type", "schoolName", "schoolNameEn", "emails", "accountType", "quantity", "oldEmail",
      "fromType", "extensionDate", "notes", "needsInvoice", "status", "invoiceNumber", "invoiceAmount",
      "invoiceDueDate", "paymentLink", "paymentDate", "paymentMethod"];
    for (const f of fields) {
      if (data[f] !== undefined) updates[f] = data[f];
    }
    if (data.termYears !== undefined) updates.termYears = normalizeTermYears(data.termYears);
    if (typeof updates.schoolName === "string") {
      updates.schoolNameEn = await resolveAccountRequestSchoolNameEn(
        updates.schoolName,
        typeof updates.schoolNameEn === "string" ? updates.schoolNameEn : null,
      );
    }
    // 완료 확인과 청구·결제 상태를 독립적으로 기록한다.
    const [prev] = await db.select({
      type: accountRequests.type,
      accountType: accountRequests.accountType,
      applicantType: accountRequests.applicantType,
      quantity: accountRequests.quantity,
      extensionDate: accountRequests.extensionDate,
      archivedAt: accountRequests.archivedAt,
      status: accountRequests.status,
      confirmedAt: accountRequests.confirmedAt,
      invoiceNumber: accountRequests.invoiceNumber,
      externalSource: accountRequests.externalSource,
      channel: accountRequests.channel,
      notes: accountRequests.notes,
      marketRequestId: accountRequests.marketRequestId,
      marketOrderId: accountRequests.marketOrderId,
      orderNumber: accountRequests.orderNumber,
      idempotencyKey: accountRequests.idempotencyKey,
      draftOnly: accountRequests.draftOnly,
      marketVoidState: accountRequests.marketVoidState,
      partnerLifecycleState: accountRequests.partnerLifecycleState,
    }).from(accountRequests).where(eq(accountRequests.id, id));
    if (!prev) return NextResponse.json({ error: "Account request not found" }, { status: 404 });
    if (prev.externalSource === "market_partner" && ["channel", "applicantType", "type", "schoolName", "schoolNameEn", "emails", "accountType", "quantity", "notes", "teacherName", "subject"].some((field) => data[field] !== undefined)) {
      return NextResponse.json({ error: "협력사 신청 묶음의 주문 수정·삭제에서 변경해 주세요." }, { status: 409 });
    }
    if (prev.archivedAt) return NextResponse.json({ error: "보관된 요청은 변경할 수 없습니다." }, { status: 409 });
    // 상태만 바꿔도 본사 화면에 새로 게시될 수 있다. 기존 청구·결제 상태 정리는 허용한다.
    const publishingExtension = (data.status === "sent" && prev.status !== "sent")
      || (prev.status === "draft" && ["processed", "invoiced"].includes(data.status));
    if (publishingExtension || ["type", "accountType", "applicantType", "quantity", "extensionDate"].some((field) => data[field] !== undefined)) {
      const extensionError = extensionRequestError({ ...prev, ...updates });
      if (extensionError) return NextResponse.json({ error: extensionError }, { status: 400 });
    }
    const nextChannel = typeof updates.channel === "string" ? updates.channel : prev.channel;
    const nextNotes = updates.notes !== undefined ? updates.notes : prev.notes;
    if (
      isMarketLegacyAuditRequest(prev)
      || isMarketLegacyAuditRequest({ ...prev, channel: nextChannel, notes: nextNotes })
    ) {
      return legacyMarketIdentityRequiredResponse();
    }
    // 인보이스 번호가 새로 채워지면 업무 상태도 함께 invoiced 로 넘긴다.
    // 번호만 채우고 status 를 두면 "청구 대기"(번호 없음 조건)에서도
    // "최근 청구"(status 조건)에서도 빠져 어느 화면에도 안 뜬다.
    // 명시적으로 status 를 보낸 요청은 그 뜻을 존중한다.
    if (shouldMarkInvoicedOnNumberEntry({
      prevStatus: prev.status,
      prevInvoiceNumber: prev.invoiceNumber,
      nextInvoiceNumber: typeof updates.invoiceNumber === "string" ? updates.invoiceNumber : null,
      explicitStatus: updates.status,
    })) {
      updates.status = "invoiced";
    }

    if (prev.externalSource === "market" && prev.marketOrderId) {
      const [fence] = await db
        .select({ state: marketOrderVoidFences.state })
        .from(marketOrderVoidFences)
        .where(eq(marketOrderVoidFences.marketOrderId, prev.marketOrderId));
      if (fence?.state === "prepared" || fence?.state === "voided") {
        return NextResponse.json({
          code: "MARKET_VOID_FENCED",
          error: "This Market order is being cancelled or has already been voided.",
        }, { status: 409 });
      }
    }
    const confirmingProcessing = data.status === "processed";
    if (confirmingProcessing) {
      if (isProcessingConfirmed(prev)) {
        const [request] = await db.select().from(accountRequests).where(eq(accountRequests.id, id));
        return NextResponse.json({ request });
      }
      // 취소된 파트너 주문은 처리완료로 넘길 수 없다 (account-email 가드와 동일 기준).
      if (prev.channel === "partner" && prev.partnerLifecycleState !== "active") {
        return NextResponse.json({
          code: "PARTNER_REQUEST_INACTIVE",
          error: "Cancelled partner request cannot be marked as processed.",
        }, { status: 409 });
      }
      if (!(await claimAccountRequestSideEffects([id]))) {
        return NextResponse.json({ code: "MARKET_VOID_FENCED", error: "취소 진행 중인 요청은 완료 처리할 수 없습니다." }, { status: 409 });
      }
      Object.assign(updates, processingConfirmationValues());
    }
    let item: typeof accountRequests.$inferSelect | undefined;
    try {
      [item] = await db
        .update(accountRequests)
        .set(updates)
        .where(and(isNull(accountRequests.archivedAt), eq(accountRequests.id, id), confirmingProcessing ? pendingProcessingConfirmationCondition() : undefined))
        .returning();
    } catch (error) {
      const collectionCode = collectionWriteErrorCode(error);
      if (collectionCode) return NextResponse.json({ code: collectionCode, error: collectionCode }, { status: 409 });
      // read 이후 prepare가 선점한 경우 DB trigger가 최종 차단한다.
      if (prev.externalSource === "market") {
        return NextResponse.json({
          code: "MARKET_VOID_FENCED",
          error: "This Market order changed concurrently and cannot be updated.",
        }, { status: 409 });
      }
      throw error;
    }
    // 아직 마감 전(collecting) 청구 묶음의 스냅샷에도 결제 기간을 반영한다. 마감 후 스냅샷은 불변.
    if (item && updates.termYears !== undefined) {
      await db.update(billingCycleItems)
        .set({ termYears: item.termYears })
        .where(and(
          eq(billingCycleItems.accountRequestId, id),
          inArray(
            billingCycleItems.cycleId,
            db.select({ id: billingCycles.id }).from(billingCycles).where(eq(billingCycles.status, "collecting")),
          ),
        ));
    }
    // 정산이 processed(Jon 처리완료)로 새로 전환된 교사 업그레이드 건 → 교사 본인에게 활성화 완료 메일 자동 발송
    // (Jon이 확인 링크로 처리하면 account-confirm 플로우가 이미 발송하므로, 여기선 대시보드 수동 전환 케이스를 커버)
    if (item && confirmingProcessing && item.type === "upgrade" && item.accountType === "teacher") {
      const completion = { emails: item.emails, schoolName: item.schoolName, schoolNameEn: item.schoolNameEn };
      after(() => sendAccountUpgradeCompletion(completion));
    }
    if (!item && confirmingProcessing) {
      [item] = await db.select().from(accountRequests).where(eq(accountRequests.id, id));
    }
    return NextResponse.json({ request: item });
  }

  if (action === "delete" && id) {
    const [existing] = await db
      .select({
        archivedAt: accountRequests.archivedAt,
        externalSource: accountRequests.externalSource,
        channel: accountRequests.channel,
        notes: accountRequests.notes,
        marketRequestId: accountRequests.marketRequestId,
        marketOrderId: accountRequests.marketOrderId,
        orderNumber: accountRequests.orderNumber,
        idempotencyKey: accountRequests.idempotencyKey,
        draftOnly: accountRequests.draftOnly,
      })
      .from(accountRequests)
      .where(eq(accountRequests.id, id));
    if (!existing) return NextResponse.json({ error: "Account request not found" }, { status: 404 });
    if (existing.archivedAt) return NextResponse.json({ error: "보관된 요청은 이력 보존을 위해 삭제할 수 없습니다." }, { status: 409 });
    if (existing.externalSource === "market_partner") {
      return NextResponse.json({ error: "협력사 신청 묶음의 주문 수정·삭제에서 삭제해 주세요." }, { status: 409 });
    }
    if (existing.externalSource === "market") {
      return NextResponse.json({
        code: "MARKET_REQUEST_DELETE_BLOCKED",
        error: "Market requests are retained for cancellation audit history.",
      }, { status: 409 });
    }
    if (isMarketLegacyAuditRequest(existing)) {
      return NextResponse.json({
        code: "MARKET_LEGACY_REQUEST_DELETE_BLOCKED",
        error: "Legacy Market requests are retained for cancellation audit history.",
      }, { status: 409 });
    }
    await db.delete(accountRequests).where(eq(accountRequests.id, id));
    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    const code = collectionWriteErrorCode(error);
    if (code) return NextResponse.json({ code, error: code }, { status: 409 });
    throw error;
  }
}
