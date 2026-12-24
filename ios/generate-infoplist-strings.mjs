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
  .map((name) => name.slice(0, -5))
  .sort()
  .map((id) => [id, JSON.parse(readFileSync(new URL(`${id}.json`, messages), "utf8"))]);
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
// Xcode adds this entry by itself at every build.
strings.CFBundleName = {
  comment: "Bundle name",
  extractionState: "extracted_with_value",
  localizations: { en: { stringUnit: { state: "new", value: "Yui" } } },
};
writeFileSync(
  new URL("Yui/InfoPlist.xcstrings", import.meta.url),
  // Xcode's own layout, so a build leaves the file unchanged
  JSON.stringify({ sourceLanguage: "en", strings: Object.fromEntries(Object.entries(strings).sort()), version: "1.0" }, null, 2).replace(/^( *"\w[^"]*"):/gm, "$1 :"),
);
