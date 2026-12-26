#!/usr/bin/env bash
# Rebuilds an isolated PostgreSQL test database from the repository migrations.
# All data, socket and logs live under /tmp; no Cloud connection or GTI HTTP call is used.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Run the real PostgreSQL binaries, not a symlink, so that the server finds its own libraries.
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
WORK="$(mktemp -d /tmp/pos-sql-test.XXXXXX)"
SOCK="$WORK/socket"
mkdir -p "$SOCK"
chown -R nobody:nogroup "$WORK"
runuser -u nobody -- initdb -D "$WORK/db" -A trust -U pos_test >/dev/null
runuser -u nobody -- pg_ctl -D "$WORK/db" -o "-k $SOCK -p 55439 -h ''" -l "$WORK/server.log" start >/dev/null
trap 'runuser -u nobody -- pg_ctl -D "$WORK/db" stop -m immediate >/dev/null' EXIT
psql_local() { psql -X -v ON_ERROR_STOP=1 -h "$SOCK" -p 55439 -U pos_test -d postgres "$@"; }
psql_local <<'SQL' >/dev/null
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE SCHEMA extensions;
-- Stub only. No real auth user or token is created in this isolated test database.
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,service_role;
SQL
# The local auth stub stays empty: remove auth FK references in the test copy only.
# App-owned schema/functions/policies otherwise run byte-for-byte from the repository.
for f in "$ROOT"/supabase/migrations/*.sql "$ROOT"/drizzle/migrations/*.sql; do
  sed -E 's/REFERENCES auth\.users\(id\)( ON DELETE (CASCADE|SET NULL|RESTRICT))?//Ig' "$f" > "$WORK/migration.sql"
  psql_local -q -f "$WORK/migration.sql" >/dev/null 2>"$WORK/migration.log" || { cat "$WORK/migration.log"; exit 1; }
done
# Optional: a not-yet-applied migration can be rehearsed here before it reaches Cloud.
if [ -n "${POS_TEST_EXTRA_SQL:-}" ]; then psql_local -q -f "$POS_TEST_EXTRA_SQL" >/dev/null; fi
psql_local -q -f "$ROOT/scripts/pos-local-fixtures.sql" >/dev/null
export POS_TEST_SOCKET="$SOCK"
python3 "$ROOT/scripts/test-pos-local.py"
