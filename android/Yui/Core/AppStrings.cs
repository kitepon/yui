using System.Globalization;
using System.Text.Json;

namespace Yui.Core;

/// <summary>Every UI word of the app, from the shared 43-locale catalog i18n/app-messages/&lt;locale&gt;.json (docs/i18n-app-contract.md). The platform calls <see cref="Use"/> before the first screen.</summary>
public static class AppStrings
{
    public static readonly IReadOnlyList<string> Locales =
    [
        "ja", "en", "zh-Hans", "zh-Hant", "ko", "es", "es-419", "fr", "fr-CA", "de", "it", "pt-BR", "pt-PT", "nl", "ru", "uk", "pl", "tr", "vi", "th", "id", "ms",
        "hi", "bn", "ta", "te", "mr", "gu", "kn", "ml", "pa", "ca", "cs", "da", "el", "fi", "hr", "hu", "nb", "ro", "sk", "sl", "sv",
    ];

    private static readonly HashSet<string> LatinAmerica = new(StringComparer.OrdinalIgnoreCase)
        { "419", "MX", "AR", "CO", "CL", "PE", "VE", "EC", "GT", "CU", "BO", "DO", "HN", "PY", "SV", "NI", "CR", "PA", "UY", "PR", "US" };

    private static Dictionary<string, string> words = [];
    private static Dictionary<string, string> english = [];

    public static string Locale { get; private set; } = "en";
    public static CultureInfo Culture { get; private set; } = CultureInfo.InvariantCulture;

    /// <summary>Japanese and Chinese join without spaces.</summary>
    public static bool Cjk => Locale is "ja" or "zh-Hans" or "zh-Hant";

    /// <summary>The test override when it is one of the 43, else the first preferred tag that maps to one, else English.</summary>
    public static string Resolve(IEnumerable<string> preferred, string? overrideId = null)
    {
        if (Find(overrideId) is { } forced) return forced;
        foreach (var tag in preferred)
        {
            var parts = tag.Replace('_', '-').Split('-');
            if (Find(string.Join('-', parts)) is { } exact) return exact;
            var region = parts.Length > 1 ? parts[^1].ToUpperInvariant() : "";
            switch (parts[0].ToLowerInvariant())
            {
                case "zh" when parts.Contains("Hans", StringComparer.OrdinalIgnoreCase): return "zh-Hans";
                case "zh": return region is "HK" or "TW" or "MO" || parts.Contains("Hant", StringComparer.OrdinalIgnoreCase) ? "zh-Hant" : "zh-Hans";
                case "pt": return region == "PT" ? "pt-PT" : "pt-BR";
                case "fr": return region == "CA" ? "fr-CA" : "fr";
                case "es": return LatinAmerica.Contains(region) ? "es-419" : "es";
                case "no" or "nb": return "nb";
                case "fil" or "tl": return "en";
                case var language when Find(language) is { } byLanguage: return byLanguage;
            }
        }
        return "en";
    }

    private static string? Find(string? id) => Locales.FirstOrDefault(l => string.Equals(l, id, StringComparison.OrdinalIgnoreCase));

    /// <summary><paramref name="open"/> opens a packaged file by its path, "i18n/app-messages/&lt;locale&gt;.json".</summary>
    public static void Use(string locale, Func<string, Stream> open)
    {
        Dictionary<string, string> Read(string id)
        {
            using var stream = open($"i18n/app-messages/{id}.json");
            return JsonSerializer.Deserialize<Dictionary<string, string>>(stream)!;
        }
        english = Read("en");
        words = locale == "en" ? english : Read(locale);
        Locale = locale;
        Culture = CultureInfo.GetCultureInfo(locale);
    }

    /// <summary>The word in the current locale, else English, else the key itself.</summary>
    public static string T(string key, params (string Name, object Value)[] args)
    {
        var text = words.GetValueOrDefault(key) ?? english.GetValueOrDefault(key) ?? key;
        foreach (var (name, value) in args) text = text.Replace("{" + name + "}", value.ToString(), StringComparison.Ordinal);
        return text;
    }

    public static string ListJoin(IEnumerable<string> items) => string.Join(Cjk ? "、" : ", ", items);

    /// <summary>What sits between two clauses inside one sentence.</summary>
    public static string ClauseBreak => Cjk ? "。" : "; ";

    /// <summary>Month, day and time in the locale's own order ("10月11日 21:31").</summary>
    public static string DayTime(DateTimeOffset t, string time = "H:mm") => t.ToLocalTime().ToString(Culture.DateTimeFormat.MonthDayPattern + " " + time, Culture);
}
