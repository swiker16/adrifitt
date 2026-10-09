-- The trainer orders the reviews shown on the landing and can feature one at the top.
-- display_order: 1, 2, 3… once ordered; 0 = not ordered yet (shown first, newest first).
ALTER TABLE testimonials ADD COLUMN display_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE testimonials ADD COLUMN pinned BOOLEAN NOT NULL DEFAULT FALSE;
