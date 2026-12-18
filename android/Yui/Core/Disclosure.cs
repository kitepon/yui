namespace Yui.Core;

/// <summary>Poli's canonical Layer-1 wording (yui-106-legal-ruling-2026-12-17), verbatim. Shown strictly below the two Layer-1 buttons.</summary>
public static class Disclosure
{
    public const string Tagline = "家の照明やエアコンをまとめて操作";
    public const string Renewal = "購読で家の家電操作・自動化・複数端末同期を利用できます。更新前に Google Play の「定期購入」から解約しない限り自動更新されます。";
    public const string ZeroPii = "運営サーバーに個人を特定できる情報は保存しません。登録端末をすべて失うと家のデータは復元できません（購読は Google Play で管理・復元できます）。";

    /// <summary>The free-phase variant when the monthly offer has a free phase, else the standard Play subscription line.</summary>
    public static string PriceLine(string formattedPrice, bool freePhase) => freePhase
        ? $"初回無料体験あり・その後は月額 {formattedPrice}（自動更新）／年額プランは「接続」から選択可"
        : $"月額 {formattedPrice}（1か月ごとに自動更新）／年額プランは「接続」から選択可";
}
