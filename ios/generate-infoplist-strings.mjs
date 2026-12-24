// Writes Yui/InfoPlist.xcstrings from i18n/app-messages (run by `xcodegen generate`).
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const messages = new URL("../i18n/app-messages/", import.meta.url);
const keys = {
  CFBundleDisplayName: "app.displayName",
  NSCameraUsageDescription: "ios.cameraUsage",
  NSLocalNetworkUsageDescription: "ios.localNetworkUsage",
};
const locales = readdirSync(messages)
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name) => [name.slice(0, -5), JSON.parse(readFileSync(new URL(name, messages), "utf8"))]);
const strings = Object.fromEntries(
  Object.entries(keys).map(([plistKey, key]) => [
    plistKey,
    {
      extractionState: "manual",
      localizations: Object.fromEntries(
        locales.map(([id, words]) => [id, { stringUnit: { state: "translated", value: words[key] } }]),
      ),
    },
  ]),
);
writeFileSync(
  new URL("Yui/InfoPlist.xcstrings", import.meta.url),
  JSON.stringify({ sourceLanguage: "en", strings, version: "1.0" }, null, 2) + "\n",
);
