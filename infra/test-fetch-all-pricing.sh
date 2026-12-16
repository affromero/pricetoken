#!/usr/bin/env bash
set -euo pipefail
dir=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'find "$tmp" -depth -delete' EXIT
cd "$tmp"
export PATH="$tmp:$PATH" CRON_SECRET=synthetic
cat >docker <<'SH'
#!/bin/bash
set -eu
if [[ ${!#} == sh ]]; then
  grep -q clock_timestamp
  echo '2026-12-15 06:00:00.123456'
  exit
fi
[[ ${!#} == 'run_start=2026-12-15 06:00:00.123456' ]]
cat >received.sql
if [[ $scenario == incomplete ]]; then exit 3; fi
SH
cat >curl <<'SH'
#!/bin/bash
set -eu
grep -Fxq 'Authorization: Bearer synthetic'
echo "${!#}" >>calls
case "$scenario:${!#}" in
  timeout:*/retry) exit 28 ;;
  failure:*/retry|recovered:*/fetch-pricing) echo 500 ;;
  *) echo 200 ;;
esac
SH
cat >./sleep <<'SH'
#!/bin/bash
[[ $1 == 60 ]]
SH
chmod 700 docker curl sleep
for scenario in healthy recovered incomplete timeout failure; do
  export scenario
  : >calls
  : >received.sql
  rc=0
  bash "$dir/fetch-all-pricing.sh" >log 2>&1 || rc=$?
  cmp "$dir/check-daily.sql" received.sql
  [[ $(sort -u calls | wc -l) -eq 8 && $(wc -l <calls) -eq 8 ]]
  [[ $(tail -1 calls) == */retry ]]
  if grep -q synthetic log; then exit 1; fi
  case "$scenario" in
    healthy|recovered) [[ $rc == 0 ]] ;;
    incomplete) [[ $rc == 3 ]] ;;
    timeout|failure) [[ $rc == 1 ]] ;;
  esac
  echo "Passed $scenario"
done
