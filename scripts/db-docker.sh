#!/usr/bin/env bash
# 도커로 로컬 Postgres 17 을 실행하고 마이그레이션을 적용한다. db-local.sh 의 맥 · 윈도판이다.
#
#   scripts/db-docker.sh          # 실행하고(이미 실행 중이면 그대로) 빈 DB 에 마이그레이션을 다시 적용한다
#   scripts/db-docker.sh stop     # 내린다(데이터는 볼륨에 남는다)
#   scripts/db-docker.sh reset    # 내리고 볼륨까지 삭제한다
#
# ⚠ 포트는 DB_PORT 로 바꾼다(기본 54422). 다 실행되면 붙을 주소를 찍는다.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${DB_PORT:-54422}"
DB="os_playground"
COMPOSE=(docker compose -f "$ROOT/compose.yaml")

case "${1:-up}" in
    stop)
        "${COMPOSE[@]}" stop
        exit 0
        ;;
    reset)
        "${COMPOSE[@]}" down -v
        exit 0
        ;;
esac

"${COMPOSE[@]}" up -d --wait db

psql_in()
{
    "${COMPOSE[@]}" exec -T db psql -U postgres -v ON_ERROR_STOP=1 -q "$@"
}

psql_in -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
psql_in -d "$DB" < "$ROOT/supabase/local/supabase-stub.sql"
for file in "$ROOT"/supabase/migrations/*.sql; do
    psql_in -d "$DB" < "$file"
done

echo "DATABASE_URL=postgres://postgres@127.0.0.1:$PORT/$DB"
