-- Phase-3 F3: index for per-device latest metric lookups (latestOnValues / priorOn)
-- and drop redundant home_samples_home_ts (already covered by PRIMARY KEY (home_id, ts, device_id, metric)).
CREATE INDEX IF NOT EXISTS home_samples_metric_device_ts
  ON home_samples (home_id, metric, device_id, ts);

DROP INDEX IF EXISTS home_samples_home_ts;
