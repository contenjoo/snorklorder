-- Apply before deploying the code that claims an HQ nudge.
ALTER TABLE "email_logs" ADD COLUMN IF NOT EXISTS "dispatch_key" text;

CREATE UNIQUE INDEX IF NOT EXISTS "email_logs_dispatch_key_unique_idx"
  ON "email_logs" ("dispatch_key") WHERE "dispatch_key" IS NOT NULL;
