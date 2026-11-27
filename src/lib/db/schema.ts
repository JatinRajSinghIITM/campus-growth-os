/**
 * Schema.
 *
 * src_*  : immutable historical source records imported from "Attendee Dataset.xlsx".
 *          Primary keys are the stable source IDs (exact import-retry duplicates removed).
 * ops_*  : editable operational records (campaign plans, budgets, targets, tasks, notes,
 *          non-historical performance entries, AI proposals, audit log).
 *          Every ops row carries data_origin = 'historical' | 'simulated' | 'user'.
 */
export const SCHEMA_VERSION = 3;

export const DDL = `
CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

-- ---------- Historical source (read-only after import) ----------
CREATE TABLE IF NOT EXISTS src_event (
  event_name TEXT PRIMARY KEY, history_start DATE, history_end DATE,
  event_starts_at TIMESTAMPTZ, event_ends_at TIMESTAMPTZ, timezone TEXT, currency TEXT, fictional BOOLEAN);

CREATE TABLE IF NOT EXISTS src_targets (
  target_version TEXT PRIMARY KEY, effective_at TIMESTAMPTZ NOT NULL,
  identified_external_people_goal INT, registration_goal INT, unique_external_visitors_goal INT, marketing_budget_inr INT);

CREATE TABLE IF NOT EXISTS src_campaigns (
  campaign_id TEXT PRIMARY KEY, campaign_name TEXT, channel TEXT, target_audience TEXT, objective TEXT,
  owner_id TEXT, owner_name TEXT, created_at TIMESTAMPTZ, planned_start_at TIMESTAMPTZ, planned_end_at TIMESTAMPTZ);

CREATE TABLE IF NOT EXISTS src_daily_marketing (
  activity_id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, owner_id TEXT, activity_date DATE NOT NULL,
  impressions INT, clicks INT, reported_reach INT, landing_page_sessions INT, registration_starts INT,
  marketing_spend_inr INT, platform TEXT);

CREATE TABLE IF NOT EXISTS src_people (
  person_id TEXT PRIMARY KEY, person_name TEXT, person_type TEXT NOT NULL, first_seen_at TIMESTAMPTZ NOT NULL,
  first_touch_source TEXT, first_campaign_id TEXT, owner_id TEXT);

CREATE TABLE IF NOT EXISTS src_interactions (
  interaction_id TEXT PRIMARY KEY, person_id TEXT NOT NULL, campaign_id TEXT, owner_id TEXT,
  occurred_at TIMESTAMPTZ NOT NULL, event_type TEXT NOT NULL, detail TEXT);

CREATE TABLE IF NOT EXISTS src_registrations (
  registration_id TEXT PRIMARY KEY, person_id TEXT NOT NULL, campaign_id TEXT, owner_id TEXT, registered_at TIMESTAMPTZ NOT NULL);

CREATE TABLE IF NOT EXISTS src_registration_history (
  history_id TEXT PRIMARY KEY, registration_id TEXT NOT NULL, person_id TEXT NOT NULL, campaign_id TEXT, owner_id TEXT,
  effective_at TIMESTAMPTZ NOT NULL, status TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS src_checkins (
  event_id TEXT PRIMARY KEY, person_id TEXT NOT NULL, registration_id TEXT, campaign_id TEXT, owner_id TEXT,
  occurred_at TIMESTAMPTZ NOT NULL, result TEXT NOT NULL, verification TEXT NOT NULL, source TEXT);

CREATE TABLE IF NOT EXISTS src_import_audit (
  table_name TEXT PRIMARY KEY, raw_rows INT, unique_rows INT, duplicates_removed INT, duplicate_ids TEXT, imported_at TIMESTAMPTZ DEFAULT now());

-- ---------- Operational (editable) ----------
CREATE TABLE IF NOT EXISTS ops_team_members (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT, data_origin TEXT NOT NULL DEFAULT 'historical');

CREATE TABLE IF NOT EXISTS ops_campaigns (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, channel TEXT NOT NULL, target_audience TEXT, objective TEXT,
  owner_id TEXT REFERENCES ops_team_members(id), status TEXT NOT NULL DEFAULT 'planned',
  budget_inr INT, budget_origin TEXT, start_date DATE, end_date DATE,
  target_cpa_inr INT, min_show_rate NUMERIC, data_origin TEXT NOT NULL DEFAULT 'user',
  created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());

CREATE TABLE IF NOT EXISTS ops_target_versions (
  id SERIAL PRIMARY KEY, label TEXT NOT NULL, effective_at TIMESTAMPTZ NOT NULL,
  identified_people_goal INT NOT NULL, registration_goal INT NOT NULL, visitors_goal INT NOT NULL, budget_inr INT NOT NULL,
  data_origin TEXT NOT NULL DEFAULT 'user', created_at TIMESTAMPTZ DEFAULT now());

CREATE TABLE IF NOT EXISTS ops_performance_entries (
  id SERIAL PRIMARY KEY, campaign_id TEXT NOT NULL REFERENCES ops_campaigns(id) ON DELETE CASCADE, entry_date DATE NOT NULL,
  spend_inr INT NOT NULL DEFAULT 0, impressions INT NOT NULL DEFAULT 0, clicks INT NOT NULL DEFAULT 0,
  sessions INT NOT NULL DEFAULT 0, registration_starts INT NOT NULL DEFAULT 0, identified_people INT NOT NULL DEFAULT 0,
  registrations INT NOT NULL DEFAULT 0, confirmed INT NOT NULL DEFAULT 0, attendees INT NOT NULL DEFAULT 0,
  note TEXT, data_origin TEXT NOT NULL DEFAULT 'user', created_at TIMESTAMPTZ DEFAULT now());

CREATE TABLE IF NOT EXISTS ops_tasks (
  id SERIAL PRIMARY KEY, campaign_id TEXT REFERENCES ops_campaigns(id) ON DELETE SET NULL,
  title TEXT NOT NULL, description TEXT, owner_id TEXT REFERENCES ops_team_members(id),
  due_date DATE, status TEXT NOT NULL DEFAULT 'todo', priority TEXT NOT NULL DEFAULT 'medium', progress INT NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT 'user', proposal_id INT, data_origin TEXT NOT NULL DEFAULT 'user',
  created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now(), completed_at TIMESTAMPTZ);

CREATE TABLE IF NOT EXISTS ops_notes (
  id SERIAL PRIMARY KEY, campaign_id TEXT REFERENCES ops_campaigns(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'note', body TEXT NOT NULL, done BOOLEAN NOT NULL DEFAULT false,
  owner_id TEXT REFERENCES ops_team_members(id), due_date DATE, data_origin TEXT NOT NULL DEFAULT 'user',
  created_at TIMESTAMPTZ DEFAULT now());

CREATE TABLE IF NOT EXISTS ops_ai_proposals (
  id SERIAL PRIMARY KEY, kind TEXT NOT NULL, payload JSONB NOT NULL, rationale TEXT,
  status TEXT NOT NULL DEFAULT 'pending', result JSONB, created_at TIMESTAMPTZ DEFAULT now(), resolved_at TIMESTAMPTZ);

CREATE TABLE IF NOT EXISTS ops_audit_log (
  id SERIAL PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT,
  before JSONB, after JSONB, created_at TIMESTAMPTZ DEFAULT now());

CREATE INDEX IF NOT EXISTS idx_rh_reg ON src_registration_history(registration_id, effective_at);
CREATE INDEX IF NOT EXISTS idx_tasks_campaign ON ops_tasks(campaign_id);
`;
