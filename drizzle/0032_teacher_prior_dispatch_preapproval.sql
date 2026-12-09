-- The operator can explicitly preapprove a specific recipient of a prior request.
ALTER TABLE public.teacher_prior_dispatches
  ADD COLUMN IF NOT EXISTS preapproved boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.apply_teacher_prior_dispatch()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  dispatch public.teacher_prior_dispatches%ROWTYPE;
BEGIN
  SELECT d.* INTO dispatch
  FROM public.teacher_prior_dispatches d
  JOIN public.schools s ON s.id = d.school_id AND s.code = d.school_code
  WHERE d.school_id = NEW.school_id AND d.email = lower(btrim(NEW.email))
    AND CURRENT_TIMESTAMP < d.valid_until
    AND (NEW.created_at AT TIME ZONE 'UTC') < d.valid_until;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF dispatch.preapproved THEN
    IF NEW.verification_status <> 'approved' OR TG_OP = 'INSERT' THEN
      NEW.approved_by := 'prior_dispatch';
    END IF;
    NEW.verification_status := 'approved';
    NEW.approved_at := coalesce(NEW.approved_at, CURRENT_TIMESTAMP AT TIME ZONE 'UTC');
    NEW.escalated_at := NULL;
  ELSIF NEW.verification_status <> 'approved' THEN
    RETURN NEW;
  END IF;

  -- Approval comes from the recorded dispatch. Keep email_verified_at as received.
  NEW.status := 'sent';
  NEW.notified_at := dispatch.sent_at AT TIME ZONE 'UTC';
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER apply_teacher_prior_dispatch
BEFORE INSERT OR UPDATE OF verification_status, status, notified_at ON public.teachers
FOR EACH ROW
WHEN (NEW.verification_status IN ('unverified', 'email_verified', 'approved')
      AND NEW.status IN ('pending', 'sent'))
EXECUTE FUNCTION public.apply_teacher_prior_dispatch();
