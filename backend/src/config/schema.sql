-- RESILIENCE PLATFORM — PostgreSQL Schema

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- USERS
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) DEFAULT 'user' CHECK (role IN ('admin','manager','user','viewer')),
  avatar_url TEXT,
  is_active BOOLEAN DEFAULT true,
  last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- SERVICES
CREATE TABLE IF NOT EXISTS services (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(100) NOT NULL,
  description TEXT,
  category VARCHAR(50),
  status VARCHAR(20) DEFAULT 'healthy' CHECK (status IN ('healthy','degraded','down','unknown')),
  uptime_percent NUMERIC(5,2) DEFAULT 100.00,
  dependencies UUID[],
  region VARCHAR(50),
  owner_team VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- INCIDENTS
CREATE TABLE IF NOT EXISTS incidents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title VARCHAR(200) NOT NULL,
  description TEXT,
  plain_english_summary TEXT,
  business_impact TEXT,
  severity VARCHAR(20) DEFAULT 'medium' CHECK (severity IN ('critical','high','medium','low','info')),
  status VARCHAR(20) DEFAULT 'open' CHECK (status IN ('open','investigating','resolved','closed')),
  affected_services UUID[],
  affected_users_count INTEGER DEFAULT 0,
  root_cause TEXT,
  resolution TEXT,
  started_at TIMESTAMPTZ DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- INCIDENT TIMELINE EVENTS
CREATE TABLE IF NOT EXISTS incident_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  incident_id UUID REFERENCES incidents(id) ON DELETE CASCADE,
  event_type VARCHAR(50),
  message TEXT NOT NULL,
  plain_english TEXT,
  metadata JSONB,
  occurred_at TIMESTAMPTZ DEFAULT NOW()
);

-- METRICS
CREATE TABLE IF NOT EXISTS metrics (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  service_id UUID REFERENCES services(id) ON DELETE CASCADE,
  cpu_percent NUMERIC(5,2),
  memory_percent NUMERIC(5,2),
  disk_percent NUMERIC(5,2),
  network_latency_ms NUMERIC(8,2),
  api_response_ms NUMERIC(8,2),
  error_rate NUMERIC(5,2),
  requests_per_min INTEGER,
  recorded_at TIMESTAMPTZ DEFAULT NOW()
);

-- ALERTS
CREATE TABLE IF NOT EXISTS alerts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  service_id UUID REFERENCES services(id),
  incident_id UUID REFERENCES incidents(id),
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  plain_english TEXT,
  business_impact TEXT,
  severity VARCHAR(20) DEFAULT 'medium',
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active','acknowledged','resolved','suppressed')),
  ai_priority_score INTEGER DEFAULT 50,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  acknowledged_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ
);

-- RESILIENCE SCORES
CREATE TABLE IF NOT EXISTS resilience_scores (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  overall_score INTEGER,
  backup_readiness INTEGER,
  failover_readiness INTEGER,
  monitoring_quality INTEGER,
  recovery_speed INTEGER,
  redundancy_level INTEGER,
  sla_health INTEGER,
  recommendations JSONB,
  recorded_at TIMESTAMPTZ DEFAULT NOW()
);

-- AI CONVERSATIONS
CREATE TABLE IF NOT EXISTS ai_conversations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(id),
  incident_id UUID REFERENCES incidents(id),
  role VARCHAR(10) CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- AUDIT LOGS
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(id),
  action VARCHAR(100) NOT NULL,
  resource_type VARCHAR(50),
  resource_id UUID,
  details JSONB,
  ip_address INET,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- CLOUD INTEGRATIONS
CREATE TABLE IF NOT EXISTS cloud_integrations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  provider VARCHAR(50) UNIQUE CHECK (provider IN ('aws','gcp','azure','custom')),
  name VARCHAR(100),
  config JSONB,
  is_active BOOLEAN DEFAULT true,
  last_sync TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- UNIQUE CONSTRAINTS (needed for cloud upserts)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'services_name_unique') THEN
    ALTER TABLE services ADD CONSTRAINT services_name_unique UNIQUE (name);
  END IF;
END $$;

-- INDEXES
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_incidents_severity ON incidents(severity);
CREATE INDEX IF NOT EXISTS idx_metrics_service_id ON metrics(service_id);
CREATE INDEX IF NOT EXISTS idx_metrics_recorded_at ON metrics(recorded_at);
CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_ai_conversations_user_id ON ai_conversations(user_id);

-- SEED: Default admin user (password: Admin@123)
INSERT INTO users (name, email, password_hash, role) VALUES
('Admin User', 'admin@resilience.io', '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'admin')
ON CONFLICT (email) DO NOTHING;

-- SEED: Sample services
INSERT INTO services (name, description, category, status, uptime_percent, region, owner_team) VALUES
('Authentication API', 'Handles user login and session management', 'auth', 'healthy', 99.98, 'us-east-1', 'Platform Team'),
('Payment Service', 'Processes all payment transactions', 'payments', 'degraded', 98.50, 'us-east-1', 'Payments Team'),
('Database Cluster', 'Primary PostgreSQL cluster', 'database', 'healthy', 99.99, 'us-east-1', 'Infrastructure'),
('Redis Cache', 'In-memory caching layer', 'cache', 'healthy', 99.95, 'us-east-1', 'Infrastructure'),
('Frontend CDN', 'Static asset delivery', 'cdn', 'healthy', 100.00, 'global', 'Platform Team'),
('Notification Service', 'Email and push notifications', 'messaging', 'down', 95.20, 'us-east-1', 'Platform Team'),
('Analytics Engine', 'User behavior analytics', 'analytics', 'healthy', 99.80, 'us-west-2', 'Data Team'),
('File Storage', 'S3-compatible object storage', 'storage', 'healthy', 99.99, 'us-east-1', 'Infrastructure')
ON CONFLICT DO NOTHING;
