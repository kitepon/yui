import Foundation

/// The words of the app in 43 languages: i18n/app-messages/<locale>.json, contract docs/i18n-app-contract.md.
func L(_ key: String, _ params: [String: String] = [:]) -> String {
    AppStrings.fill(AppStrings.words[key] ?? AppStrings.english[key] ?? key, params)
}

enum AppStrings {
    static let localeIds = [
        "ja", "en", "zh-Hans", "zh-Hant", "ko", "es", "es-419", "fr", "fr-CA", "de", "it",
        "pt-BR", "pt-PT", "nl", "ru", "uk", "pl", "tr", "vi", "th", "id", "ms",
        "hi", "bn", "ta", "te", "mr", "gu", "kn", "ml", "pa", "ca", "cs",
        "da", "el", "fi", "hr", "hu", "nb", "ro", "sk", "sl", "sv",
    ]

    /// Read once: the system restarts the app when its language changes. `-yuiLocale <id>` arrives through UserDefaults.
    static let localeId = resolve(Locale.preferredLanguages, override: UserDefaults.standard.string(forKey: "yuiLocale"))
    static let words = load(localeId)
    static let english = load("en")

    /// Dates, times and numbers: the device's own regional format when it speaks the app's language.
    static let formatLocale = resolve([Locale.current.identifier]) == localeId ? Locale.current : Locale(identifier: localeId)

    static func resolve(_ preferred: [String], override: String? = nil) -> String {
        if let override, let id = exact(override) { return id }
        return preferred.lazy.compactMap(match).first ?? "en"
    }

    private static func exact(_ tag: String) -> String? {
        let tag = tag.replacingOccurrences(of: "_", with: "-")
        return localeIds.first { $0.caseInsensitiveCompare(tag) == .orderedSame }
    }

    private static func match(_ tag: String) -> String? {
        if let id = exact(tag) { return id }
        let parts = tag.replacingOccurrences(of: "_", with: "-").lowercased().split(separator: "-").map(String.init)
        func has(_ subtags: Set<String>) -> Bool { !subtags.isDisjoint(with: parts.dropFirst()) }
        switch parts.first ?? "" {
        case "zh": return has(["hant"]) || (!has(["hans"]) && has(["tw", "hk", "mo"])) ? "zh-Hant" : "zh-Hans"
        case "pt": return has(["pt"]) ? "pt-PT" : "pt-BR"
        case "fr": return has(["ca"]) ? "fr-CA" : "fr"
        case "es": return has(latinAmerica) ? "es-419" : "es"
        case "no": return "nb"
        case let base: return exact(base)
        }
    }

    private static let latinAmerica: Set = [
        "419", "mx", "ar", "co", "cl", "pe", "ve", "ec", "gt", "cu", "bo", "do", "hn", "py", "sv", "ni", "cr", "pa", "uy", "pr", "us",
    ]

    /// An unreadable file leaves the English words, then the keys; YuiLocaleTests reads all 43 from the built app.
    static func load(_ id: String) -> [String: String] {
        guard let url = Bundle.main.url(forResource: id, withExtension: "json", subdirectory: "app-messages"),
              let data = try? Data(contentsOf: url) else { return [:] }
        return (try? JSONDecoder().decode([String: String].self, from: data)) ?? [:]
    }

    /// One pass, so a device named "{count}" stays as typed.
    static func fill(_ text: String, _ params: [String: String]) -> String {
        params.isEmpty ? text : text.replacing(#/\{(\w+)\}/#) { params[String($0.1)] ?? String($0.0) }
    }

    static func date(_ date: Date, _ day: Date.FormatStyle.DateStyle, _ time: Date.FormatStyle.TimeStyle) -> String {
        date.formatted(Date.FormatStyle(date: day, time: time, locale: formatLocale))
    }

    static var list: ListFormatStyle<StringStyle, [String]> {
        ListFormatStyle.list(type: .and, width: .narrow).locale(formatLocale)
    }

    /// The server writes these sentences in Japanese only; the other languages get the catalog's general words.
    static func serverSentence(_ text: String, else key: String) -> String { localeId == "ja" ? text : L(key) }

    /// Only these pages exist per language on the site.
    static func webURL(_ path: String) -> URL {
        let localized = localeId != "ja" && ["/terms", "/privacy", "/support"].contains(path)
        return URL(string: "https://yuihome.kitepon.dev\(localized ? "/\(localeId)" : "")\(path)")!
    }
}
