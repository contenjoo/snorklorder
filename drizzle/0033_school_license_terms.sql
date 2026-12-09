-- School-wide coverage agreed outside the normal order and renewal process.
CREATE TABLE IF NOT EXISTS public.school_license_terms (
  school_id integer NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  starts_on date NOT NULL,
  ends_on date NOT NULL CHECK (ends_on >= starts_on),
  source_reference text NOT NULL CHECK (btrim(source_reference) <> ''),
  PRIMARY KEY (school_id, source_reference)
);
--> statement-breakpoint
-- A verified order identity for legacy school names that differ between services.
-- Payment, cancellation and expiry are still read from the referenced order.
CREATE TABLE IF NOT EXISTS public.school_license_order_links (
  market_order_id text PRIMARY KEY CHECK (btrim(market_order_id) <> ''),
  school_id integer NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  order_school_name text NOT NULL CHECK (btrim(order_school_name) <> '')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS school_license_order_links_school_idx ON public.school_license_order_links(school_id);
