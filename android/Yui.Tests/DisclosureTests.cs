using Xunit;
using Yui.Core;

public class DisclosureTests
{
    [Fact]
    public void PriceLineIsPolisWordingForBothVariants()
    {
        Assert.Equal("初回無料体験あり・その後は月額 ¥100（自動更新）／年額プランは「接続」から選択可", Disclosure.PriceLine("¥100", true));
        Assert.Equal("月額 ¥100（1か月ごとに自動更新）／年額プランは「接続」から選択可", Disclosure.PriceLine("¥100", false));
    }
}
