-- Track per-entry last-accepted-request date (JST YYYY-MM-DD) so idle unpaid entries have keyholes rows purged after 180 days alongside homes.
ALTER TABLE keyholes ADD COLUMN last_used_date TEXT;
UPDATE keyholes SET last_used_date = strftime('%Y-%m-%d', 'now', '+9 hours') WHERE last_used_date IS NULL;
