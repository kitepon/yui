using Xunit;
using Yui.Core;

public class ActionDraftTests
{
    private static Device Light(string id = "l1") => new(id, "灯り", "居間", "light", "live", true);
    private static Device Curtain() => new("c1", "カーテン", "居間", "curtain", "live", true);

    [Fact]
    public void SelectDeviceStartsFreshPatch()
    {
        var d = new ActionDraft { Brightness = 30, Mode = "cool" };
        d.SelectDevice(Curtain());
        Assert.Equal(100, d.Position);
        Assert.Null(d.Brightness);
        Assert.Null(d.Mode);
        Assert.True(d.On);
        Assert.Equal("c1", d.Match!.Id);
    }

    [Fact]
    public void ActionBodyHasOnlySetFields()
    {
        var d = ActionDraft.ForDevice(Light());
        d.Brightness = 40; d.SkipContinuous = true;
        var body = d.ToBody();
        Assert.Equal(d.Id, body["id"]);
        Assert.Equal("l1", body["deviceId"]);
        Assert.Equal(true, body["on"]);
        Assert.Equal(40.0, body["brightness"]);
        Assert.Equal(true, body["skipContinuous"]);
        Assert.DoesNotContain("targetTemp", body.Keys);
    }

    [Fact]
    public void FromActionRoundTripsKeepingId()
    {
        var a = new AutomationAction("a-1", "ac1", On: true, TargetTemp: 26, Mode: "cool", SkipContinuous: true);
        var body = ActionDraft.FromAction(a).ToBody();
        Assert.Equal("a-1", body["id"]);
        Assert.Equal(26.0, body["targetTemp"]);
        Assert.Equal("cool", body["mode"]);
        Assert.Equal(true, body["skipContinuous"]);
    }

    [Fact]
    public void SceneStepKeepsNonDeviceMatch()
    {
        var step = new SceneStep(new SceneMatch(Room: "居間", Kind: "light"), new DevicePatch(On: false));
        var body = ActionDraft.FromStep(step).ToSceneBody();
        var match = Assert.IsType<Dictionary<string, object?>>(body["match"]);
        Assert.Equal("居間", match["room"]);
        Assert.Equal("light", match["kind"]);
        Assert.DoesNotContain("id", match.Keys);
        Assert.Equal(false, Assert.IsType<Dictionary<string, object?>>(body["patch"])["on"]);
    }

    [Fact]
    public void AcOptionsFollowCapabilities()
    {
        var plain = new Device("ac", "エアコン", "居間", "ac", "live", true);
        Assert.DoesNotContain("humidify", ActionOptions.Modes(plain));
        Assert.Equal(17, ActionOptions.Temps(plain, "cool").Count);
        var daikin = plain with { Connector = "daikin", AcModes = new() { ["cool"] = ["24", "25"], ["humidify"] = [] } };
        Assert.Contains("humidify", ActionOptions.Modes(daikin));
        Assert.Equal([24.0, 25.0], ActionOptions.Temps(daikin, "cool"));
        Assert.True(ActionOptions.ShowFanSpeed(daikin, "cool"));
        Assert.False(ActionOptions.ShowFanSpeed(plain, "cool"));
        Assert.True(ActionOptions.ShowHumidity(daikin, "humidify"));
    }
}
