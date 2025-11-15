-- sql/schema.sql
-- events table: store raw events with indexes for fast aggregation by site_id + date + path + user_id
CREATE TABLE IF NOT EXISTS events (
  id BIGSERIAL PRIMARY KEY,
  site_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  path TEXT,
  user_id TEXT,
  occurred_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index to speed up queries by site and date
CREATE INDEX IF NOT EXISTS idx_events_site_date ON events (site_id, (date(occurred_at)));

-- Index for top path aggregations (site + date + path)
CREATE INDEX IF NOT EXISTS idx_events_site_date_path ON events (site_id, (date(occurred_at)), path);

-- Index on user for unique user counts
CREATE INDEX IF NOT EXISTS idx_events_site_date_user ON events (site_id, (date(occurred_at)), user_id);
