# Resilience Platform

> Cloud resilience and incident understanding for humans.

AI-powered cloud resilience platform that explains failures in plain English, shows business impact, and guides recovery — designed for everyone, not just engineers.

---

## Quick Start

### Option 1 — Docker (Recommended)
```bash
docker-compose up --build
```
- Frontend: http://localhost:3000
- Backend: http://localhost:5000

### Option 2 — Local Development
```bash
# 1. Start PostgreSQL (or use Docker)
docker run -d -e POSTGRES_DB=resilience_db -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16-alpine

# 2. Apply schema
PGPASSWORD=postgres psql -h localhost -U postgres -d resilience_db -f backend/src/config/schema.sql

# 3. Start backend
cd backend && npm install && npm run dev

# 4. Start frontend (new terminal)
cd frontend && npm install && npm start
```

### Demo Login
- Email: `admin@resilience.io`
- Password: `password`

---

## Platform Pages

| Page | Path | Description |
|------|------|-------------|
| Landing | `/` | Marketing page with live demo |
| Login | `/login` | Authentication |
| Dashboard | `/dashboard` | Executive overview |
| Incidents | `/incidents` | Incident management |
| Service Health | `/services` | Real-time service status |
| Business Impact | `/business-impact` | Non-technical impact view |
| AI Assistant | `/ai-assistant` | Conversational AI |
| Infrastructure Map | `/infrastructure` | Dependency visualization |
| Resilience Score | `/resilience` | Scoring & recommendations |
| Alerts | `/alerts` | Smart alert management |
| Disaster Lab | `/simulation` | Chaos engineering |
| Reports | `/reports` | Downloadable reports |
| Audit Logs | `/audit` | Activity history |
| Integrations | `/integrations` | Third-party connections |
| Cloud | `/cloud` | Cloud provider setup |
| Monitoring Config | `/monitoring-config` | Alert thresholds |
| Users | `/users` | Team management |
| Settings | `/settings` | Preferences & themes |

---

## Architecture

```
RESILIENCE/
├── frontend/          # React + Tailwind + Framer Motion
│   ├── src/
│   │   ├── components/
│   │   │   ├── ui/        # Reusable UI components
│   │   │   ├── layout/    # Sidebar, Topbar, AppLayout
│   │   │   └── ai/        # AI Assistant chat widget
│   │   ├── pages/         # All 18 pages
│   │   ├── store/         # Zustand global state
│   │   └── utils/         # API client, helpers
├── backend/           # Node.js + Express + Socket.IO
│   └── src/
│       ├── controllers/   # Business logic
│       ├── routes/        # API endpoints
│       ├── middleware/     # Auth, rate limiting
│       ├── config/        # DB + schema
│       └── utils/         # JWT helpers
├── docker-compose.yml
└── start.sh
```

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/auth/login` | Login |
| POST | `/api/auth/register` | Register |
| GET | `/api/incidents` | List incidents |
| POST | `/api/incidents` | Create incident |
| GET | `/api/services/health` | Service health |
| GET | `/api/alerts` | List alerts |
| POST | `/api/ai/chat` | AI assistant |
| GET | `/api/resilience/score` | Resilience score |
| GET | `/api/metrics` | Infrastructure metrics |
| GET | `/api/audit` | Audit logs |

## Key Features

- **Human Explanation Engine** — Every technical error translated to plain English
- **Business Impact Mode** — Incidents explained in customer-facing language
- **AI Assistant** — Rule-based conversational assistant for incident Q&A
- **Real-Time Updates** — Socket.IO live metrics and alert streaming
- **Resilience Scoring** — 6-dimension scoring with actionable recommendations
- **Dependency Mapping** — Visual blast radius analysis
- **Disaster Simulation** — Safe chaos engineering sandbox
- **Dual Themes** — Earthy Beige and Clean White
- **Role-Based Access** — Admin, Manager, Engineer, Viewer roles
