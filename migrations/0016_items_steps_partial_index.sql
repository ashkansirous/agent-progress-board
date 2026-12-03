-- Slice 75 (Slice 60 check-2 #5): the step-list read (STEP_LISTS_SINCE) only wants live items that carry steps, so it
-- reads a partial index of just those rows instead of every item by update time.
CREATE INDEX idx_items_steps_updated ON items (updated_at) WHERE archived_at IS NULL AND steps IS NOT NULL;
