# PriceToken

PriceToken checks provider prices weekly. The website and REST API use stored snapshots.
The TypeScript and Python SDKs also include generated static pricing data.

## Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | Next.js 15+ (App Router), TypeScript, CSS Modules |
| Database | PostgreSQL 16 + Prisma ORM |
| Cache | Redis 7 (rate limiting + response caching) |
| AI | Sidedoor uses the extraction, verification and arbitration models selected in admin settings |
| Hosting | ARM64 Docker Compose behind Caddy and Cloudflare Tunnel |

## Monorepo

npm workspaces: `@pricetoken/web` (`apps/web/`), `pricetoken` (`packages/sdk/`).
Root `package.json` proxies to `@pricetoken/web`.

## Environment Variables

Use the existing Infisical commands in the root package scripts for development.
Keep database credentials, Redis URLs and provider tokens out of files and logs.
Check that the selected environment is dev before running a seed or schema command.

## Production checks

After CI passes, the deploy workflow publishes an ARM64 image tagged with the
commit SHA. The host updater checks for new images every 15 minutes. Verify
the running revision and digest against the workflow before reporting success.
Keep the Sidedoor socket and token mount read-only and provider API keys empty
in the running web container.

Use `/api/health` to check the app, PostgreSQL and Redis. The text pricing
endpoint has a shared rate limit. Reserve it for data and deployment checks.
Review the latest weekly result for each category separately. If a provider
fails, test its source in isolation and preserve the last verified prices.
Keep the partial result visible until a verified refresh succeeds.

## Build Commands

```bash
npm ci                         # All workspaces
docker compose up -d           # PostgreSQL + Redis
npx prisma db push --schema=apps/web/prisma/schema.prisma
npx prisma generate --schema=apps/web/prisma/schema.prisma
npm run dev                    # Web app on :3001 via Infisical
npm run ci                     # lint + typecheck + test + build
npm run seed                   # Seed DB from static pricing data
npm run fetch-pricing          # Run pricing scraper
```

## File Index

### `apps/web/src/app/` — Pages & API routes

| Path | Purpose |
|------|---------|
| `page.tsx` | Landing page — hero, pricing table, cost calculator |
| `layout.tsx` | Root layout — fonts, metadata, ThemeToggle |
| `calculator/page.tsx` | Standalone cost calculator page |
| `compare/page.tsx` | Model comparison page |
| `docs/page.tsx` | API documentation page |
| `history/page.tsx` | Price history chart page |
| `robots.ts` | Robots.txt generation |
| `sitemap.ts` | Sitemap generation |
| `api/health/route.ts` | Health check endpoint |
| `api/v1/text/route.ts` | `GET /api/v1/text` — all text models |
| `api/v1/text/[modelId]/route.ts` | `GET /api/v1/text/:modelId` — single model |
| `api/v1/text/cheapest/route.ts` | `GET /api/v1/text/cheapest` |
| `api/v1/text/compare/route.ts` | `GET /api/v1/text/compare` |
| `api/v1/text/history/route.ts` | `GET /api/v1/text/history` |
| `api/v1/text/providers/route.ts` | `GET /api/v1/text/providers` |
| `api/v1/avatar/route.ts` | `GET /api/v1/avatar` — all avatar models |
| `api/v1/avatar/[modelId]/route.ts` | `GET /api/v1/avatar/:modelId` — single avatar model |
| `api/v1/avatar/cheapest/route.ts` | `GET /api/v1/avatar/cheapest` |
| `api/v1/avatar/compare/route.ts` | `GET /api/v1/avatar/compare` |
| `api/v1/avatar/history/route.ts` | `GET /api/v1/avatar/history` |
| `api/v1/avatar/providers/route.ts` | `GET /api/v1/avatar/providers` |
| `avatar/page.tsx` | Avatar pricing page — table + non-API providers |
| `avatar/calculator/page.tsx` | Avatar cost calculator |
| `avatar/compare/page.tsx` | Avatar model comparison |
| `avatar/history/page.tsx` | Avatar price history |
| `api/v1/music/route.ts` | `GET /api/v1/music` — all music models |
| `api/v1/music/[modelId]/route.ts` | `GET /api/v1/music/:modelId` — single music model |
| `api/v1/music/cheapest/route.ts` | `GET /api/v1/music/cheapest` |
| `api/v1/music/compare/route.ts` | `GET /api/v1/music/compare` |
| `api/v1/music/history/route.ts` | `GET /api/v1/music/history` |
| `api/v1/music/providers/route.ts` | `GET /api/v1/music/providers` |
| `music/page.tsx` | Music pricing page — table with official/unofficial badges |
| `music/calculator/page.tsx` | Music cost calculator |
| `music/compare/page.tsx` | Music model comparison |
| `music/history/page.tsx` | Music price history |

### `apps/web/src/components/` — UI components

| Component | Purpose |
|-----------|---------|
| `PricingTable/` | Main pricing data table with provider filtering |
| `CostCalculator/` | Token cost calculator |
| `ModelCompare/` | Side-by-side model comparison |
| `PriceHistoryChart/` | Recharts-based price history chart |
| `Navigation/` | Top navigation bar |
| `Footer/` | Page footer |
| `CodeBlock/` | Syntax-highlighted code blocks |
| `AvatarPricingTable/` | Avatar pricing table with avatarType column |
| `AvatarCostCalculator/` | Avatar cost calculator |
| `AvatarModelCompare/` | Avatar model comparison |
| `AvatarPriceHistoryChart/` | Avatar price history chart |
| `NonApiProviderCards/` | Non-API provider directory cards |
| `MusicPricingTable/` | Music pricing table with pricingNote tooltips |
| `MusicCostCalculator/` | Music cost calculator |
| `MusicModelCompare/` | Music model comparison |
| `MusicPriceHistoryChart/` | Music price history chart |

### `apps/web/src/lib/` — Core logic

| File | Purpose |
|------|---------|
| `prisma.ts` | Prisma client singleton |
| `redis.ts` | Redis client + cache helpers |
| `api-response.ts` | `apiSuccess()`/`apiError()` response helpers |
| `api-key.ts` | API key validation + rate limiting |
| `pricing-queries.ts` | Shared pricing query logic for API routes |
| `avatar-pricing-queries.ts` | Avatar pricing query logic |
| `avatar-non-api-providers.ts` | Static config for non-API avatar providers |
| `music-pricing-queries.ts` | Music pricing query logic |

### `apps/web/src/lib/fetcher/` — Pricing scraper pipeline

Pipeline: `providers.ts` → `scraper.ts` → `extractor.ts` → `store.ts` → `run-fetch.ts`

| File | Purpose |
|------|---------|
| `providers.ts` | Provider registry (URLs, selectors) |
| `scraper.ts` | Puppeteer page scraping |
| `extractor.ts` | AI-powered pricing extraction (Claude) |
| `system-prompt.ts` | System prompt for AI extraction |
| `store.ts` | Save/read pricing snapshots to DB |
| `run-fetch.ts` | Orchestrates full fetch run |
| `avatar-providers.ts` | Avatar provider registry (HeyGen, FAL, Runway) |
| `avatar-extractor.ts` | AI-powered avatar pricing extraction |
| `avatar-store.ts` | Save/read avatar pricing snapshots |
| `run-avatar-fetch.ts` | Orchestrates avatar fetch pipeline |
| `music-providers.ts` | Music provider registry (ElevenLabs, Soundverse, SunoAPI) |
| `music-store.ts` | Save/read music pricing snapshots |

### `registry/` — YAML model registry (single source of truth)

| File | Purpose |
|------|---------|
| `text.yaml` | Text/LLM model pricing |
| `tts.yaml` | Text-to-Speech model pricing |
| `stt.yaml` | Speech-to-Text model pricing |
| `avatar.yaml` | Avatar video model pricing |
| `image.yaml` | Image generation model pricing |
| `video.yaml` | Video generation model pricing |
| `music.yaml` | Music generation model pricing |

### `scripts/` — Build & generation scripts

| File | Purpose |
|------|---------|
| `lib/formatters.ts` | Shared TS/Python formatter functions for static file generation |
| `generate-static.ts` | Generates 14 static files from `registry/*.yaml` (`--check` for CI) |
| `bootstrap-registry.ts` | One-time: bootstrapped YAML from existing TS static files |
| `update-static.ts` | Fetches pricing from live API → writes static files |

### `packages/sdk/` — npm package (`pricetoken`)

| File | Purpose |
|------|---------|
| `src/client.ts` | `PriceTokenClient` — typed HTTP client |
| `src/types.ts` | `PriceTokenResponse<T>`, `ModelPricing`, etc. |
| `src/cost.ts` | `calculateModelCost()` — offline cost calculation |
| `src/static.ts` | Static pricing data array (generated — do not hand-edit) |
| `src/index.ts` | Public exports |
| `src/avatar-static.ts` | Static avatar pricing data (generated — do not hand-edit) |
| `src/avatar-cost.ts` | `calculateAvatarCost()` — offline avatar cost calculation |
| `src/music-static.ts` | Static music pricing data (generated — do not hand-edit) |
| `src/music-cost.ts` | `calculateMusicCost()` — offline music cost calculation |

## Prisma Schema

Models: `ModelPricingSnapshot` (pricing data), `AvatarPricingSnapshot` (avatar pricing), `MusicPricingSnapshot` (music pricing), `ApiKey` (API key management).

## Design System: "Developer Dark"

Background: `#0a0a0a`. Surface: `#141414`. Accent: `#22c55e` (green).
Fonts: Inter (body), JetBrains Mono (code).

## Engineering Patterns

- **Component**: `Name.tsx` + `Name.module.css`. Named export, `styles.root`.
- **API Route**: Zod validate → query → `NextResponse.json()` with `PriceTokenResponse<T>` shape.
- **API helpers**: Use `apiSuccess(data, meta)` and `apiError(message, status)` from `@/lib/api-response.ts`.
- **SDK**: Zero runtime deps, native `fetch`, tsup build (CJS + ESM + `.d.ts`).

## Adding a New Model or Provider

When adding a new model or provider to **any** category (text, tts, stt, avatar, image, video, music), complete **all** of these steps:

1. **Registry** — add the model entry to `registry/<category>.yaml`
2. **Generate static** — `npm run generate-static` (regenerates both TS + Python SDK files)
3. **Update model count** — fix the assertion in `scripts/__tests__/generate-static.test.ts`
4. **Scraper pipeline** — if this is a new **provider** (not just a new model from an existing provider):
   - Add provider config to the category's `*-providers.ts` (e.g. `avatar-providers.ts`, `providers.ts`)
   - Add model IDs + conversion rules to the category's `*-system-prompt.ts`
5. **CI** — `npm run ci` (lint + typecheck + test + build + python tests)
6. **Deploy + seed** — after deploy, run the category seed script (e.g. `seed-avatar.ts`) to insert new models into the DB

## DO

- **Add/update models via `registry/*.yaml`** — edit the YAML, run `npm run generate-static`, commit the results. The generator keeps both SDKs in sync automatically.
- Use CSS Modules for all styling
- Use TypeScript strict mode
- Use Server Components by default
- Return proper HTTP status codes
- Set CORS headers on all API routes
- Cache API responses in Redis (5min TTL)

## DON'T

- Use Tailwind, inline styles, or styled-components
- Use `any` type
- Hardcode model names in the SDK — use static data array
- Hand-edit generated static files (`*-static.ts`, `*_static.py`) — they are auto-generated from `registry/*.yaml`
- Add runtime dependencies to the SDK package
