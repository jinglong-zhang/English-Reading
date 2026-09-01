PRAGMA foreign_keys = ON;

-- Delete only genuinely commercial catalog entries. Imported bookshelf articles
-- remain because discovery_item_id uses ON DELETE SET NULL.
DELETE FROM discovery_items
WHERE (',' || topics || ',') LIKE '%,business,%'
  AND (
    lower(' ' || title || ' ' || summary || ' ') LIKE '% business %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% businesses %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% economy %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% economic %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% macroeconomic %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% finance %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% financial %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% stock market %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% corporate %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% companies %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% market %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% inflation %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% central bank %'
  );

-- The legacy OWID default marked every item as business. Strip that stale tag
-- from the non-commercial records so their discovery links remain stable.
UPDATE discovery_items
SET topics = trim(replace(',' || topics || ',', ',business,', ','), ',')
WHERE (',' || topics || ',') LIKE '%,business,%';

UPDATE discovery_items
SET topics = 'health,lifestyle'
WHERE source_key = 'voa-health-lifestyle';

UPDATE discovery_items
SET topics = topics || ',health'
WHERE (',' || topics || ',') NOT LIKE '%,health,%'
  AND (
    lower(' ' || title || ' ' || summary || ' ') LIKE '% health %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% medical %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% medicine %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% disease %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% cancer %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% nutrition %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% mental health %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% mortality %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% life expectancy %'
  );

UPDATE discovery_items
SET topics = topics || ',environment'
WHERE (',' || topics || ',') NOT LIKE '%,environment,%'
  AND (
    lower(' ' || title || ' ' || summary || ' ') LIKE '% climate %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% environment %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% pollution %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% carbon %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% emission%'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% energy %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% deforestation %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% biodiversity %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% ecosystem %'
    OR lower(' ' || title || ' ' || summary || ' ') LIKE '% renewable %'
  );

PRAGMA optimize;
