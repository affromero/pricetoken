\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10s';
SET LOCAL TIME ZONE 'UTC';
\if :{?monitor_day}
SELECT :'monitor_day'::date::text AS run_start \gset
\set lookback 1
\else
\set lookback 0
\endif
\if :{?run_start}
\else
SELECT CURRENT_DATE::text AS run_start \gset
\endif
WITH expected(category) AS (
  VALUES ('text'), ('avatar'), ('image'), ('video'), ('stt'), ('tts'), ('music')
), snapshots(category, stamp) AS (
  SELECT 'text', "createdAt" FROM "ModelPricingSnapshot" WHERE source='verified'
  UNION ALL
  SELECT 'avatar', "createdAt" FROM "AvatarPricingSnapshot" WHERE source='verified'
  UNION ALL
  SELECT 'image', "createdAt" FROM "ImagePricingSnapshot" WHERE source='verified'
  UNION ALL
  SELECT 'video', "createdAt" FROM "VideoPricingSnapshot" WHERE source='verified'
  UNION ALL
  SELECT 'stt', "createdAt" FROM "SttPricingSnapshot" WHERE source='verified'
  UNION ALL
  SELECT 'tts', "createdAt" FROM "TtsPricingSnapshot" WHERE source='verified'
  UNION ALL
  SELECT 'music', "createdAt" FROM "MusicPricingSnapshot" WHERE source='verified'
), checks AS (
  SELECT e.category,
    CASE
      WHEN r.status IS NULL THEN 'missing'
      WHEN r.ties <> 1 THEN 'ambiguous'
      WHEN r.status <> 'success' THEN 'unsuccessful'
      WHEN r."providersRun" IS NULL OR r."providersRun" <= 0 THEN 'no-providers'
      WHEN r."modelsVerified" IS NULL OR r."modelsVerified" <= 0 THEN 'empty'
      WHEN r."modelsFlagged" IS DISTINCT FROM 0 THEN 'flagged'
      WHEN cardinality(r.errors) IS DISTINCT FROM 0 THEN 'errors'
      WHEN NOT EXISTS (
        SELECT 1 FROM snapshots s WHERE s.category=e.category
          AND s.stamp >= :'run_start'::date AND s.stamp <= r."createdAt"
      ) THEN 'no-verified-snapshot'
      ELSE 'ok'
    END AS result
  FROM expected e
  LEFT JOIN LATERAL (
    SELECT status, "providersRun", "modelsVerified", "modelsFlagged", errors, "createdAt",
           count(*) OVER (PARTITION BY "createdAt") AS ties
    FROM "FetchRunSummary"
    WHERE category = e.category
      AND "createdAt" >= CURRENT_DATE - :lookback
      AND "createdAt" >= :'run_start'::timestamp
      AND "createdAt" < :'run_start'::date + 1
      AND "createdAt" <= CURRENT_TIMESTAMP
    ORDER BY "createdAt" DESC LIMIT 1
  ) r ON true
)
SELECT bool_and(result = 'ok') AS healthy,
       string_agg(category || '=' || result, ', ' ORDER BY category) AS report
FROM checks
\gset
\echo :report
\if :healthy
COMMIT;
\else
DO $$ BEGIN RAISE EXCEPTION 'PriceToken daily verification incomplete'; END $$;
\endif
