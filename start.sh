#!/bin/bash
# Resilience Platform — Quick Start Script

set -e

echo "🚀 Starting Resilience Platform..."

# Check if PostgreSQL is running
if ! pg_isready -h localhost -p 5432 -U postgres &>/dev/null; then
  echo "⚠️  PostgreSQL not detected. Starting with Docker..."
  docker run -d --name resilience-postgres \
    -e POSTGRES_DB=resilience_db \
    -e POSTGRES_USER=postgres \
    -e POSTGRES_PASSWORD=postgres \
    -p 5432:5432 \
    postgres:16-alpine
  echo "⏳ Waiting for PostgreSQL..."
  sleep 5
fi

# Apply schema
echo "📦 Applying database schema..."
PGPASSWORD=postgres psql -h localhost -U postgres -d resilience_db -f backend/src/config/schema.sql 2>/dev/null || true

# Start backend
echo "🔧 Starting backend..."
cd backend && npm install --silent && npm run dev &
BACKEND_PID=$!
cd ..

# Start frontend
echo "🎨 Starting frontend..."
cd frontend && npm install --silent && npm start &
FRONTEND_PID=$!
cd ..

echo ""
echo "✅ Resilience Platform is starting!"
echo "   Frontend: http://localhost:3000"
echo "   Backend:  http://localhost:5000"
echo "   API Docs: http://localhost:5000/api/health"
echo ""
echo "   Demo login: admin@resilience.io / password"
echo ""
echo "Press Ctrl+C to stop all services"

trap "kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; exit" INT TERM
wait
