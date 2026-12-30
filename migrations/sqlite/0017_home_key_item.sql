-- The authentication module item that the home key is wrapped under (docs/home-key-contract.md).
ALTER TABLE home_key ADD COLUMN item TEXT NOT NULL DEFAULT 'yui-home';
