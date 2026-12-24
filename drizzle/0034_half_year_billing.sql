-- 0.5 is exactly representable. Keep the existing year-based API and defaults.
ALTER TABLE account_requests
  DROP CONSTRAINT account_requests_term_years_check,
  ALTER COLUMN term_years TYPE double precision,
  ADD CONSTRAINT account_requests_term_years_check CHECK (term_years IN (0.5, 1, 2));
ALTER TABLE billing_cycle_items
  DROP CONSTRAINT billing_cycle_items_term_years_check,
  ALTER COLUMN term_years TYPE double precision,
  ADD CONSTRAINT billing_cycle_items_term_years_check CHECK (term_years IN (0.5, 1, 2));
