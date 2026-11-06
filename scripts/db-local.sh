#!/usr/bin/env bash
# 로컬 Postgres 16 클러스터를 띄우고 마이그레이션을 적용한다. 도커 없이 Supabase 의 표와 RLS 를 잰다.
#
#   scripts/db-local.sh          # 띄우고(이미 떠 있으면 그대로) 빈 DB 에 마이그레이션을 다시 적용한다
#   scripts/db-local.sh stop     # 내린다
#
# ⚠ 클러스터는 .sessions/pg 에 둔다(커밋하지 않는다). 포트는 이 저장소의 대역 5442x 의 DB 자리(54422)다.
# ⚠ Postgres 는 root 로 돌지 않아서 postgres 사용자로 띄운다.
# ⚠ 다 뜨면 붙을 주소 셋을 찍는다: 소유자(마이그레이션 · 스크립트 · 장부의 계약 테스트) DATABASE_URL, 창의 롤 SHELL_DATABASE_URL,
#    콘솔의 롤 CONSOLE_DATABASE_URL
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/.sessions/pg"
PORT="${DB_PORT:-54422}"
BIN="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"
DB="os_playground"
AS=(runuser -u postgres --)

if [ "${1:-}" = "stop" ]; then
    "${AS[@]}" "$BIN/pg_ctl" -D "$DATA" stop -m fast || true
    exit 0
fi

mkdir -p "$DATA"
chown -R postgres "$ROOT/.sessions/pg"

if [ ! -f "$DATA/PG_VERSION" ]; then
    "${AS[@]}" "$BIN/initdb" -D "$DATA" -U postgres --auth=trust >/dev/null
fi

if ! "${AS[@]}" "$BIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
    "${AS[@]}" "$BIN/pg_ctl" -D "$DATA" -o "-p $PORT -k /tmp -c listen_addresses=127.0.0.1" -l "$DATA/server.log" -w start >/dev/null
fi

PSQL=(psql -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
"${PSQL[@]}" -d "$DB" -f "$ROOT/supabase/local/supabase-stub.sql"
for file in "$ROOT"/supabase/migrations/*.sql; do
    "${PSQL[@]}" -d "$DB" -f "$file"
done

# 앱의 롤을 로컬에서만 붙을 수 있게 한다. 마이그레이션은 이름과 GRANT 만 만든다(20261106001100_app_roles.sql)
"${PSQL[@]}" -d "$DB" -c "alter role shell_app login password 'postgres' bypassrls" -c "alter role console_app login password 'postgres' bypassrls"

echo "DATABASE_URL=postgres://postgres@127.0.0.1:$PORT/$DB"
echo "SHELL_DATABASE_URL=postgres://shell_app:postgres@127.0.0.1:$PORT/$DB"
echo "CONSOLE_DATABASE_URL=postgres://console_app:postgres@127.0.0.1:$PORT/$DB"
