namespace Yui.Core;

/// <summary>Poli's canonical Layer-1 wording (yui-106-legal-ruling-2026-12-17), verbatim. Shown strictly below the two Layer-1 buttons.</summary>
public static class Disclosure
{
    public static string Tagline => AppStrings.T("start.subtitle");
    public static string Renewal => AppStrings.T("start.playDisclosureSub");
    public static string ZeroPii => AppStrings.T("start.playDisclosurePrivacy");

    /// <summary>The free-phase variant when the monthly offer has a free phase, else the standard Play subscription line.</summary>
    public static string PriceLine(string formattedPrice, bool freePhase) =>
        AppStrings.T(freePhase ? "start.playPriceTrial" : "start.playPriceRegular", ("price", formattedPrice));
}
