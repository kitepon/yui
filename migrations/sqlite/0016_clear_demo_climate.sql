-- 新しい家に、見本の室温・湿度・照度を実測のように保存していた。見本の値のままの家だけを未計測へ戻す。
-- updated_at は GET /api/home の ETag の元なので進める。
UPDATE homes
SET body_json = json_set(body_json, '$.climate', json('{"temperature":null,"humidity":null,"lux":null}')),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE json_extract(body_json, '$.climate.temperature') = 26.4
  AND json_extract(body_json, '$.climate.humidity') = 48
  AND json_extract(body_json, '$.climate.lux') = 120
  AND json_extract(body_json, '$.climate.label') = 'リビング · Remo';
