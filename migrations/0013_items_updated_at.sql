-- Slice 60: STEP_LISTS_SINCE (src/infrastructure/d1Repository.ts) filters on updated_at and orders by it, newest first,
-- capped at 1000 rows. The index lets it seek the range and stop at the cap instead of sorting every item with steps.
CREATE INDEX idx_items_updated_at ON items (updated_at);
