#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${CRON_SECRET:?Missing cron secret}"
[[ $CRON_SECRET != *$'\n'* && $CRON_SECRET != *$'\r'* ]] || exit 64
sql=$(dirname "$0")/check-daily.sql
[[ -s $sql ]] || exit 66
pg=pricetoken-postgres-1
db() {
  docker exec -i "$pg" sh -ec 'exec psql -XqAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh "$@"
}
start=$(db <<'SQL'
SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US');
SQL
)
[[ $start =~ ^[0-9-]{10}\ [0-9:]{8}\.[0-9]{6}$ ]] || exit 65

request() {
  local code
  code=$(printf 'Authorization: Bearer %s\n' "$CRON_SECRET" |
    curl -q --silent --show-error --noproxy '*' --max-time "$2" \
      --output /dev/null --write-out '%{http_code}' --header @- \
      "http://localhost:3001/api/cron/$1") || {
    echo "$1 request failed" >&2
    return 1
  }
  echo "$1 HTTP $code"
  [[ $code == 200 ]]
}

CATEGORIES=(
  "fetch-pricing"
  "fetch-avatar-pricing"
  "fetch-image-pricing"
  "fetch-video-pricing"
  "fetch-stt-pricing"
  "fetch-tts-pricing"
  "fetch-music-pricing"
)
for category in "${CATEGORIES[@]}"; do
  request "$category" 300 || echo "$category needs verification after retry" >&2
done
sleep 60
retry=0
request retry 1800 || retry=1
db -v "run_start=$start" <"$sql"
exit "$retry"
