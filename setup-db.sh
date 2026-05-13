#!/bin/bash
# setup-db.sh — Sets up PostgreSQL using Docker (no sudo needed on Arch/Garuda)
# Run: bash setup-db.sh

set -e

DB_NAME=resilience_db
DB_USER=resilience_user
DB_PASS=resilience_pass_2024
DB_PORT=5432
CONTAINER=resilience-postgres
SCHEMA=/home/dictator/Desktop/RESILIENCE/backend/src/config/schema.sql

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Resilience Platform — DB Setup"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# Check Docker
if ! command -v docker &>/dev/null; then
  echo "❌ Docker not found. Install it with: sudo pacman -S docker"
  exit 1
fi

# Remove old container if exists
if docker ps -a --format '{{.Names}}' | grep -q "^${CONTAINER}$"; then
  echo "⚠️  Removing existing container..."
  docker rm -f $CONTAINER
fi

# Start PostgreSQL container
echo "🐘 Starting PostgreSQL 16..."
docker run -d \
  --name $CONTAINER \
  --restart unless-stopped \
  -e POSTGRES_DB=$DB_NAME \
  -e POSTGRES_USER=$DB_USER \
  -e POSTGRES_PASSWORD=$DB_PASS \
  -p $DB_PORT:5432 \
  -v resilience_pgdata:/var/lib/postgresql/data \
  postgres:16-alpine

# Wait for PostgreSQL to be ready
echo "⏳ Waiting for PostgreSQL to be ready..."
for i in $(seq 1 20); do
  if docker exec $CONTAINER pg_isready -U $DB_USER -d $DB_NAME &>/dev/null; then
    echo "✅ PostgreSQL is ready"
    break
  fi
  if [ $i -eq 20 ]; then
    echo "❌ PostgreSQL did not start in time"
    docker logs $CONTAINER
    exit 1
  fi
  sleep 1
done

# Apply schema
echo "📦 Applying schema..."
docker exec -i $CONTAINER psql -U $DB_USER -d $DB_NAME < $SCHEMA
echo "✅ Schema applied"

# Verify tables
echo ""
echo "📋 Tables created:"
docker exec $CONTAINER psql -U $DB_USER -d $DB_NAME -c "\dt" 2>/dev/null

# Verify seed data
echo ""
echo "👤 Seed users:"
docker exec $CONTAINER psql -U $DB_USER -d $DB_NAME \
  -c "SELECT name, email, role FROM users;" 2>/dev/null

echo ""
echo "🔧 Services seeded:"
docker exec $CONTAINER psql -U $DB_USER -d $DB_NAME \
  -c "SELECT name, status, region FROM services;" 2>/dev/null

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "✅ Database ready!"
echo "   Host:     localhost"
echo "   Port:     $DB_PORT"
echo "   Database: $DB_NAME"
echo "   User:     $DB_USER"
echo "   Password: $DB_PASS"
echo ""
echo "   Demo login: admin@resilience.io / password"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "Next: cd backend && npm run dev"
