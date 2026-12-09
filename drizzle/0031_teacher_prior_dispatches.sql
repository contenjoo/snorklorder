-- Prior requests sent outside the dashboard apply to one school enrollment period.
-- Keep their evidence separately so the roster only contains actual registrations.
CREATE TABLE IF NOT EXISTS public.teacher_prior_dispatches (
  school_id integer NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  school_code text NOT NULL,
  email text NOT NULL CHECK (email <> '' AND email = lower(btrim(email))),
  source_message_id text NOT NULL CHECK (btrim(source_message_id) <> ''),
  sent_at timestamptz NOT NULL,
  valid_until timestamptz NOT NULL CHECK (valid_until > sent_at),
  PRIMARY KEY (school_id, school_code, email)
);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.apply_teacher_prior_dispatch()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous_send timestamptz;
BEGIN
  SELECT d.sent_at INTO previous_send
  FROM public.teacher_prior_dispatches d
  JOIN public.schools s ON s.id = d.school_id AND s.code = d.school_code
  WHERE d.school_id = NEW.school_id AND d.email = lower(btrim(NEW.email))
    AND CURRENT_TIMESTAMP < d.valid_until
    AND (NEW.created_at AT TIME ZONE 'UTC') < d.valid_until;

  IF FOUND THEN
    NEW.status := 'sent';
    NEW.notified_at := previous_send AT TIME ZONE 'UTC';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- Applies both to approvals of existing applicants and to approved school-admin uploads.
CREATE OR REPLACE TRIGGER apply_teacher_prior_dispatch
BEFORE INSERT OR UPDATE OF verification_status, status, notified_at ON public.teachers
FOR EACH ROW
WHEN (NEW.verification_status = 'approved' AND NEW.status IN ('pending', 'sent'))
EXECUTE FUNCTION public.apply_teacher_prior_dispatch();
