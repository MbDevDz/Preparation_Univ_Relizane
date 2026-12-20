CREATE TABLE IF NOT EXISTS resources (
  href TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  programme TEXT NOT NULL,
  semester TEXT,
  module TEXT,
  resource_type TEXT,
  description TEXT,
  file_name TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS resources_programme_idx ON resources (programme, semester);
CREATE INDEX IF NOT EXISTS resources_category_idx ON resources (category);

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO schema_migrations (version)
VALUES ('002_resources')
ON CONFLICT (version) DO NOTHING;
