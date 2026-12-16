#!/usr/bin/env bash
set -euo pipefail
[[ $# == 1 ]] || exit 64
image=$1
prefix=pricetoken-smoke-$$
network=$prefix
cleanup() {
  result=$?
  trap - EXIT
  docker rm -fv "$prefix-web" "$prefix-postgres" "$prefix-redis" > /dev/null 2>&1 || true
  docker network rm "$network" > /dev/null 2>&1 || true
  exit "$result"
}
trap cleanup EXIT
docker network create --internal "$network" > /dev/null
docker run --init -d --name "$prefix-postgres" --network "$network" --network-alias postgres \
  -e POSTGRES_PASSWORD=smoke -e POSTGRES_USER=smoke -e POSTGRES_DB=smoke postgres:16-alpine@sha256:38fc304aa5b136f221507ef048367b45c83eb46f171b72bb944de128966a79d6 > /dev/null
docker run --init -d --name "$prefix-redis" --network "$network" --network-alias redis redis:7-alpine@sha256:02f2cc4882f8bf87c79a220ac958f58c700bdec0dfb9b9ea61b62fb0e8f1bfcf > /dev/null
for attempt in $(seq 1 60); do
  if docker exec "$prefix-postgres" pg_isready -U smoke -q; then break; fi
  ((attempt < 60)) || exit 1
  sleep 2
done
env_args=(-e DATABASE_URL=postgresql://smoke:smoke@postgres:5432/smoke -e REDIS_URL=redis://redis:6379)
docker run --init --rm --network "$network" "${env_args[@]}" "$image" \
  node runtime-tools/node_modules/prisma/build/index.js db push --skip-generate --schema=apps/web/prisma/schema.prisma
docker exec -i "$prefix-postgres" psql -X -v ON_ERROR_STOP=1 -U smoke -d smoke <<'SQL'
INSERT INTO "ApiKey" (id,name,"keyHash","keyPrefix","rateLimit")
VALUES ('smoke','fixture',encode(sha256('pt_smoke_test'::bytea),'hex'),'pt_smoke',2);
SQL
for seed in seed seed-video seed-avatar seed-tts seed-stt seed-music; do
  docker run --init --rm --network "$network" "${env_args[@]}" "$image" node "runtime-tools/scripts/$seed.cjs"
done
docker run --init --rm --network "$network" "${env_args[@]}" --workdir /app/apps/web "$image" node -e '
  const db = new (require("better-sqlite3"))(":memory:");
  if (db.prepare("select 42 as answer").get().answer !== 42) process.exit(1);
  if (!require("geoip-lite").lookup("8.8.8.8")) throw Error("GeoIP data missing");
  (async () => {
    const browser = await require("puppeteer-core").launch({executablePath: process.env.CHROME_PATH, args:["--no-sandbox"]});
    try {
      const page = await browser.newPage();
      await page.setContent("<h1>PriceToken smoke</h1>");
      const pdf = await page.pdf();
      if (Buffer.from(pdf).subarray(0,5).toString() !== "%PDF-") throw Error("PDF generation failed");
    } finally { await browser.close(); }
  })().catch(error => {console.error(error); process.exit(1)});
'
docker run --init --rm "$image" claude --version
docker run --init -d --name "$prefix-web" --network "$network" "${env_args[@]}" \
  --memory 1536m --memory-swap 2048m --cpus 2 --pids-limit 512 \
  -e PRICETOKEN_BROWSER_MEMORY_GUARD=1 -e CRON_SECRET=smoke "$image" > /dev/null
for attempt in $(seq 1 60); do
  if docker exec "$prefix-web" node -e 'fetch("http://127.0.0.1:3001/api/health").then(async r=>{const h=await r.json(); if(!r.ok || h.database!=="connected" || h.redis!=="connected") process.exit(1)}).catch(()=>process.exit(1))'; then
    docker exec -i "$prefix-web" node - <<'JS'
const assert = require('node:assert/strict');
async function probe(token) {
  return fetch('http://127.0.0.1:3001/api/cron/browser-guard', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { authorization: 'Bearer ' + token }
  });
}
(async () => {
  assert.equal((await probe('invalid')).status, 401);
  const ready = await probe('smoke');
  assert.equal(ready.status, 204);
  assert.equal(ready.headers.get('x-browser-guard'), 'v1');
  console.log('Compiled browser guard verified');
  const url='http://127.0.0.1:3001/api/v1/text';
  const first=await fetch(url);
  const second=await fetch(url);
  const denied=await fetch(url,{headers:{authorization:'Bearer pt_fixture_invalid'}});
  console.log('API responses',first.status,second.status,denied.status,
    first.headers.get('x-ratelimit-limit'),first.headers.get('x-ratelimit-remaining'),
    second.headers.get('x-ratelimit-remaining'));
  assert.equal(first.status,200);
  assert.equal(denied.status,401);
  assert.equal(first.headers.get('x-ratelimit-limit'),'30');
  assert.equal(Number(second.headers.get('x-ratelimit-remaining')),Number(first.headers.get('x-ratelimit-remaining'))-1);
  for(const expected of [200,200,429]){
    const response=await fetch(url,{headers:{authorization:'Bearer pt_smoke_test'}});
    assert.equal(response.status,expected);
    assert.equal(response.headers.get('x-ratelimit-limit'),'2');
    await response.arrayBuffer();
  }
  console.log('Public rate headers, invalid API key and authenticated quota verified');
})().catch(error => { console.error(error); process.exit(1); });
JS
    exit 0
  fi
  if ((attempt == 60)); then docker logs "$prefix-web"; exit 1; fi
  sleep 2
done
