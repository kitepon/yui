using System.Runtime.CompilerServices;
using System.Text.Json;
using Xunit;
using Yui.Core;

// The catalog is process-wide state: the tests that switch locale must not overlap the ones that read Japanese.
[assembly: CollectionBehavior(DisableTestParallelization = true)]

namespace Yui.Tests;

public class AppStringsTests
{
    private static Stream Open(string path) => File.OpenRead(Path.Combine(AppContext.BaseDirectory, path));

    [ModuleInitializer]
    internal static void Japanese() => AppStrings.Use("ja", Open);

    [Theory]
    [InlineData("ja-JP", "ja")]
    [InlineData("en-GB", "en")]
    [InlineData("de-AT", "de")]
    [InlineData("zh-TW", "zh-Hant")]
    [InlineData("zh-Hant-HK", "zh-Hant")]
    [InlineData("zh-CN", "zh-Hans")]
    [InlineData("zh-Hans-TW", "zh-Hans")]
    [InlineData("pt", "pt-BR")]
    [InlineData("pt-PT", "pt-PT")]
    [InlineData("fr-CA", "fr-CA")]
    [InlineData("fr-BE", "fr")]
    [InlineData("es-ES", "es")]
    [InlineData("es-MX", "es-419")]
    [InlineData("es-US", "es-419")]
    [InlineData("no-NO", "nb")]
    [InlineData("NB_no", "nb")]
    [InlineData("fil-PH", "en")]
    [InlineData("ar-EG", "en")]
    public void ResolvesAPreferredTag(string tag, string expected) => Assert.Equal(expected, AppStrings.Resolve([tag]));

    [Fact]
    public void TheOverrideWinsAndAnUnknownFirstLanguageFallsToTheNext()
    {
        Assert.Equal("th", AppStrings.Resolve(["ja-JP"], "th"));
        Assert.Equal("ja", AppStrings.Resolve(["ja-JP"], "xx"));
        Assert.Equal("de", AppStrings.Resolve(["ar", "de-DE"]));
    }

    [Fact]
    public void EveryLocaleLoadsWithEveryKeyAndSubstitutesParameters()
    {
        using var english = Open("i18n/app-messages/en.json");
        var keys = JsonSerializer.Deserialize<Dictionary<string, string>>(english)!.Keys;
        Assert.Equal(43, AppStrings.Locales.Count);
        try
        {
            foreach (var locale in AppStrings.Locales)
            {
                AppStrings.Use(locale, Open);
                Assert.All(keys, key => Assert.NotEqual(key, AppStrings.T(key)));
                var line = AppStrings.T("start.playPriceRegular", ("price", "¥100"));
                Assert.Contains("¥100", line);
                Assert.DoesNotContain("{price}", line);
            }
        }
        finally { Japanese(); }
    }

    [Fact]
    public void AMissingKeyIsShownAsItself() => Assert.Equal("no.such.key", AppStrings.T("no.such.key"));
}
