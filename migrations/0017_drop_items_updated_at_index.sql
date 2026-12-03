-- Slice 77 (Slice 75 follow-up): idx_items_updated_at (0013) is read by no query since STEP_LISTS_SINCE moved to the
-- partial idx_items_steps_updated (0016); the full index only costs a write on every item change.
DROP INDEX IF EXISTS idx_items_updated_at;
