-- Client reviews no longer go straight to the landing: they are created hidden and wait for the
-- trainer, who publishes or hides them. reviewed_at = last time the trainer did so (null = pending).
-- Reviews written before this version were published at once: they count as already decided and
-- keep their current visibility.
ALTER TABLE testimonials ADD COLUMN reviewed_at TIMESTAMP WITH TIME ZONE;
UPDATE testimonials SET reviewed_at = created_at;
ALTER TABLE testimonials ALTER COLUMN visible SET DEFAULT FALSE;
