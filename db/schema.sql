-- Current schema reference. Apply with npm run db:migrate, not by executing this file.
CREATE TABLE users (
  id text PRIMARY KEY,
  record_key text NOT NULL UNIQUE,
  email text NOT NULL CHECK (email = lower(email)),
  name text NOT NULL,
  password_hash text NOT NULL,
  credential_version integer CHECK (credential_version >= 0),
  revision integer NOT NULL CHECK (revision > 0),
  updated_at timestamptz NOT NULL,
  UNIQUE (email),
  UNIQUE (id, record_key)
);
CREATE TABLE sessions (
  token_key text PRIMARY KEY,
  user_id text NOT NULL,
  user_key text NOT NULL,
  credential_version integer CHECK (credential_version >= 0),
  expires_at timestamptz NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  updated_at timestamptz NOT NULL,
  FOREIGN KEY (user_id, user_key) REFERENCES users(id, record_key) ON DELETE CASCADE
);
CREATE INDEX sessions_user_id ON sessions(user_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE user_preferences (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  record_key text NOT NULL UNIQUE,
  preferences jsonb NOT NULL CHECK (jsonb_typeof(preferences) = 'object'),
  revision integer NOT NULL CHECK (revision > 0),
  updated_at timestamptz NOT NULL
);
CREATE TABLE plans (
  id text PRIMARY KEY,
  record_key text NOT NULL UNIQUE,
  owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  requirements jsonb NOT NULL CHECK (jsonb_typeof(requirements) = 'object'),
  itinerary jsonb NOT NULL CHECK (jsonb_typeof(itinerary) = 'object'),
  created_at timestamptz NOT NULL,
  plan_updated_at timestamptz NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  updated_at timestamptz NOT NULL,
  CHECK (NOT (itinerary ?| ARRAY['messages','proposal','requirements','id','version','createdAt','updatedAt']))
);
CREATE INDEX plans_owner_updated ON plans(owner_id, updated_at DESC);
CREATE INDEX plans_destination ON plans((requirements->>'destination'));
CREATE TABLE plan_messages (
  plan_id text NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  role text NOT NULL CHECK (role IN ('user','assistant')),
  content text NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (plan_id, position)
);
CREATE TABLE plan_proposals (
  id text PRIMARY KEY,
  plan_id text NOT NULL UNIQUE REFERENCES plans(id) ON DELETE CASCADE,
  base_version integer NOT NULL CHECK (base_version > 0),
  days jsonb NOT NULL CHECK (jsonb_typeof(days) = 'array'),
  explanation text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX plan_proposals_expiry ON plan_proposals(expires_at);
