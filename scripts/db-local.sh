#!/usr/bin/env bash
# 로컬 Postgres 16 클러스터를 실행하고 마이그레이션을 적용한다. 도커 없이 Supabase 의 표와 RLS 를 테스트한다.
#
#   scripts/db-local.sh          # 실행하고(이미 실행 중이면 그대로) 빈 DB 에 마이그레이션을 다시 적용한다
#   scripts/db-local.sh stop     # 내린다
#
# ⚠ 클러스터는 .sessions/pg 에 둔다(커밋하지 않는다). `PG_DATA` 로 바꿀 수 있다. CI 러너는 홈 폴더가 750 이라
#    postgres 사용자가 작업 폴더에 닿지 못하므로 워크플로가 /tmp 아래를 준다. 포트는 이 저장소의 대역 5442x 의 DB 포트(54422)다.
# ⚠ Postgres 는 root 로 실행되지 않아서 postgres 사용자로 실행한다.
# ⚠ 접속 상한은 300 이다(`DB_MAX_CONNECTIONS`). store 와 kernel 의 계약을 한 DB 에 함께 실행하면 기본 100 으로는 `too many clients` 로 깨진다.
#    이미 실행 중인 클러스터는 stop 하고 다시 실행해야 새 상한을 받는다.
# ⚠ 다 실행되면 붙을 주소를 찍는다: DATABASE_URL=postgres://postgres@127.0.0.1:54422/os_playground
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="${PG_DATA:-$ROOT/.sessions/pg}"
PORT="${DB_PORT:-54422}"
BIN="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"
DB="os_playground"
AS=(runuser -u postgres --)

if [ "${1:-}" = "stop" ]; then
    "${AS[@]}" "$BIN/pg_ctl" -D "$DATA" stop -m fast || true
    exit 0
fi

mkdir -p "$DATA"
chown -R postgres "$DATA"

if [ ! -f "$DATA/PG_VERSION" ]; then
    "${AS[@]}" "$BIN/initdb" -D "$DATA" -U postgres --auth=trust >/dev/null
fi

if ! "${AS[@]}" "$BIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
    "${AS[@]}" "$BIN/pg_ctl" -D "$DATA" -o "-p $PORT -k /tmp -c listen_addresses=127.0.0.1 -c max_connections=${DB_MAX_CONNECTIONS:-300}" -l "$DATA/server.log" -w start >/dev/null
fi

PSQL=(psql -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
"${PSQL[@]}" -d "$DB" -f "$ROOT/supabase/local/supabase-stub.sql"
for file in "$ROOT"/supabase/migrations/*.sql; do
    "${PSQL[@]}" -d "$DB" -f "$file"
done

echo "DATABASE_URL=postgres://postgres@127.0.0.1:$PORT/$DB"
