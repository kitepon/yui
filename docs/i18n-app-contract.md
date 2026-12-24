# Yui 43-LTR-Locale App UI Contract (Apple, Android, Web)

Owner: Little Mermaid (`bot-f39f4ec8`).
Canonical 43-LTR-locale spec: `/srv/bellteam/shared/tools/kitepon-43-locale/SKILL.md` and `src/lib/i18n/locales.ts`.

## 1. Single Source of Truth

All user-facing app UI strings across **Apple (iOS/iPadOS/macOS)**, **Android (MAUI)**, and **Authenticated Web** live in:

```
i18n/app-messages/<locale>.json
```

There are exactly **43** JSON files matching `LOCALES` in `src/lib/i18n/locales.ts`:

`ja`, `en`, `zh-Hans`, `zh-Hant`, `ko`, `es`, `es-419`, `fr`, `fr-CA`, `de`, `it`, `pt-BR`, `pt-PT`, `nl`, `ru`, `uk`, `pl`, `tr`, `vi`, `th`, `id`, `ms`, `hi`, `bn`, `ta`, `te`, `mr`, `gu`, `kn`, `ml`, `pa`, `ca`, `cs`, `da`, `el`, `fi`, `hr`, `hu`, `nb`, `ro`, `sk`, `sl`, `sv`.

- Flat key-value JSON object (`Record<string, string>`), UTF-8, sorted or grouped identically across all 43 files.
- Named placeholders use `{name}` syntax (e.g. `{count}`, `{price}`, `{name}`). Never use positional printf tokens (`%@`, `%1$@`, `%s`, `{0}`).
- Zero arrow glyphs (`→`, `←`, `↗`, `↘`, `↖`, `↙`, `↑`, `↓`).
- Legal body texts on `/terms`, `/privacy`, `/support`, `/delete-account` are owned by Poli and are NOT in this catalog.

## 2. Do-Not-Translate Glossary

Keep these brand/product/protocol terms intact across all non-Japanese locales (`ja` may keep existing katakana `ダイキン` / `オーデリック` / `結`):

- `Yui` (app name: `結` in `ja`, `Yui` in all other locales unless `zh-Hans`/`zh-Hant` uses `Yui`)
- `Nature Remo`, `SwitchBot`, `Smart Life`, `Tuya`, `Daikin`, `Odelic`
- `Alexa`, `Amazon`, `Apple`, `Google`, `App Store`, `Google Play`
- `LAN`, `QR`, `UID`, `Access ID`, `Access Secret`, `Client ID`, `Smart Home`, `Smart Home Basic Service`
- `Western America`, `Central Europe`, `Japan` (Tuya data center names)
- `iot.tuya.com`, `home.nature.global`

## 3. Deterministic Locale Resolution (All Platforms)

Given an ordered list of preferred BCP-47 language tags from the OS/browser (e.g., `Locale.preferredLanguages` on Apple, `CultureInfo.CurrentUICulture` / `LocaleList.Default` on Android, `navigator.languages` or URL path on Web):

1. Check QA/test override first (if present and in the 43-locale set):
   - **Apple**: launch argument `-yuiLocale <id>` or `UserDefaults.standard.string(forKey: "yuiLocale")`
   - **Android**: intent extra `yui_locale` (e.g. `adb shell am start ... --es yui_locale de`) or test override property
   - **Web**: URL `/<locale>/...` or `?lang=<id>` or stored `yui-locale` preference
2. For each preferred tag (normalized `-` separator, case-insensitive matching):
   - Exact match against the 43 IDs -> return it.
   - Script/region canonical mapping:
     - `zh-HK`, `zh-TW`, `zh-MO`, `zh-Hant-*` -> `zh-Hant`; any other `zh*` -> `zh-Hans`
     - `pt-PT` -> `pt-PT`; any other `pt*` -> `pt-BR`
     - `fr-CA` -> `fr-CA`; any other `fr*` -> `fr`
     - `es-ES` -> `es`; `es-419` or Latin American `es-*` (`MX`, `AR`, `CO`, `CL`, `PE`, `VE`, `EC`, `GT`, `CU`, `BO`, `DO`, `HN`, `PY`, `SV`, `NI`, `CR`, `PA`, `UY`, `PR`, `US`) -> `es-419`; other `es*` -> `es`
     - `no`, `nb-*` -> `nb`
     - `fil`, `tl` -> fallback `en` (not in 43-locale list)
     - Base language match (first subtag matches a 43-locale base ID like `de-AT` -> `de`, `en-GB` -> `en`, `ja-JP` -> `ja`) -> return that base ID.
3. Fallback: `"en"` (or `"ja"` only if no preferred tag matched and OS default is `ja`).

All 43 locales are **LTR** (`dir="ltr"`). Never flip layout to RTL.

## 4. Platform Integration Contract

### Apple (`ios/`)
- Bundle `../i18n/app-messages` (all 43 `.json` files) in `ios/project.yml` as resources (same pattern as `../src/lib/alexa-skill.json`).
- Load the resolved locale JSON once in a lightweight `AppStrings` helper (`L(_ key: String, _ params: [String: String] = [:]) -> String`), falling back to `en.json` if a key is ever missing.
- Localize OS-level `Info.plist` keys (`CFBundleDisplayName`, `NSLocalNetworkUsageDescription`, `NSCameraUsageDescription`) via `InfoPlist.xcstrings` (or `.lproj/InfoPlist.strings`) generated from `app.displayName`, `ios.localNetworkUsage`, `ios.cameraUsage` across all 43 locales, and list all 43 locales in `knownRegions` so iOS/macOS App Settings exposes all 43 per-app languages.
- Bump `MARKETING_VERSION: "1.1.0"`, iOS `CURRENT_PROJECT_VERSION: "47"`, macOS `CURRENT_PROJECT_VERSION[sdk=macosx*]: "48"`.

### Android (`android/`)
- Include `../../i18n/app-messages/*.json` as `MauiAsset` (`LogicalName="i18n/app-messages/%(Filename)%(Extension)"`) in `android/Yui/Yui.csproj`.
- Load the resolved locale JSON in `Core/AppStrings.cs` (`AppStrings.T(string key, ...)`), with `{param}` substitution and `en.json` fallback.
- Add `Platforms/Android/Resources/xml/locales_config.xml` listing all 43 exact BCP-47 tags and reference `android:localeConfig="@xml/locales_config"` in `AndroidManifest.xml` so Android 13+ per-app language settings list all 43 locales.
- Localize `app_name` in `values/strings.xml` (`Yui`) and `values-ja/strings.xml` (`結`).
- Bump `ApplicationDisplayVersion` to `1.1.0` and `ApplicationVersion` to `16`.

### Authenticated Web (`src/`)
- Load `i18n/app-messages/<locale>.json` via `src/lib/i18n/app-i18n.ts` using the active `LocaleId` (`src/lib/i18n/locales.ts`), synchronized with the public `LanguageSwitcher` and `<html lang dir="ltr">`.
- Keep all script-specific Google Noto fonts (`Noto Sans Tamil`, `Noto Sans Thai`, `Noto Sans Devanagari`, `Noto Sans Bengali`, `Noto Sans Telugu`, `Noto Sans Gujarati`, `Noto Sans Kannada`, `Noto Sans Malayalam`, `Noto Sans Gurmukhi`, `Noto Sans JP/KR/SC/TC`) loaded for the active locale so zero tofu occurs.
- Bump displayed Web version string to `1.1.0`.

## 5. Automated CI Verification

`src/lib/i18n/app-i18n.test.ts` runs as part of `npm test` and blocks merge on any violation of:
- Exact 43 locale files matching `LOCALE_IDS`
- 100% key parity across all 43 files
- Non-empty string values
- Exact `{placeholder}` parity with `en.json`
- Zero arrow glyphs
- Zero Japanese kana/kanji leaks in non-`ja`/`zh-*` files
- Zero untranslated English leaks (for strings outside the explicit short-brand allowlist)
- Genuine regional variant distinction (`es`/`es-419`, `fr`/`fr-CA`, `pt-BR`/`pt-PT`, `zh-Hans`/`zh-Hant`)
