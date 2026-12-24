using Xunit;
using Yui.Core;

public class AutomationDraftTests
{
    private static readonly Device Light = new("l1", "灯り", "居間", "light", "live", true, Connector: "switchbot");
    private static readonly Device Sensor = new("s1", "温湿度計", "居間", "sensor", "live", true, Temperature: 25, Humidity: 40);
    private static readonly Device Ir = new("ir1", "リモコン", "居間", "ir", "live", true);
    private static readonly HomeScene Scene = new("sc1", "おやすみ");
    private static readonly Device[] Devices = [Light, Sensor, Ir];

    [Fact]
    public void TriggerSummaries()
    {
        Assert.Equal("毎日 07:05", AutomationSummary.Trigger(new("time", Repeat: "daily", Hour: 7, Minute: 5), Devices, [Scene]));
        Assert.Equal("3 時間おき", AutomationSummary.Trigger(new("time", Repeat: "interval", EveryHours: 3), Devices, []));
        Assert.Equal("月水 18:00", AutomationSummary.Trigger(new("time", Repeat: "weekly", Hour: 18, Minute: 0, Days: [1, 3, 9]), Devices, []));
        Assert.Equal("灯り が切ったとき", AutomationSummary.Trigger(new("device", DeviceId: "l1", DeviceOn: false), Devices, []));
        Assert.Equal("場面「おやすみ」", AutomationSummary.Trigger(new("scene", SceneId: "sc1"), Devices, [Scene]));
        Assert.Equal("温湿度計 気温28.0以上（戻り幅0.5）", AutomationSummary.Trigger(new("sensor", DeviceId: "s1", Metric: "temperature", Op: "gte", Value: 28, Hysteresis: 0.5), Devices, []));
        Assert.Equal("温湿度計 湿度 30.0〜60.5の範囲", AutomationSummary.Trigger(new("sensor", DeviceId: "s1", Metric: "humidity", Op: "between", Value: 30, ValueMax: 60.5), Devices, []));
    }

    [Fact]
    public void ActionAndLineSummaries()
    {
        var action = new AutomationAction("a", "l1", On: true, Brightness: 70, SkipContinuous: true);
        Assert.Equal("灯り 入 明るさ70% 連続省略", AutomationSummary.Action(action, Devices));
        var automation = new HomeAutomation("x", "n", true, new("scene", SceneId: "sc1"), [action], StopOnMatch: true);
        Assert.Equal("場面「おやすみ」: 灯り 入 明るさ70% 連続省略 · 条件成立で下を打ち切る", AutomationSummary.Line(automation, Devices, [Scene]));
    }

    private static AutomationDraft Draft(Action<TriggerDraft> trigger)
    {
        var d = new AutomationDraft { Actions = [ActionDraft.ForDevice(Light)] };
        trigger(d.Trigger);
        return d;
    }

    [Fact]
    public void ValidatesLikeTheServer()
    {
        Assert.Equal("機器の操作を一つ以上追加してください", new AutomationDraft().Validate(Devices, [Scene]));
        Assert.Equal("曜日を選んでください", Draft(t => { t.Repeat = "weekly"; t.Days.Clear(); }).Validate(Devices, []));
        Assert.Equal("下限は上限以下にしてください", Draft(t => { t.Type = "sensor"; t.DeviceId = "s1"; t.Op = "between"; t.ValueText = "31"; t.ValueMaxText = "30"; }).Validate(Devices, []));
        Assert.Equal("戻り幅は0〜100、小数点第一位までで入力してください", Draft(t => { t.Type = "sensor"; t.DeviceId = "s1"; t.HysteresisText = "0.25"; }).Validate(Devices, []));
        Assert.Equal("条件の場面を選んでください", Draft(t => t.Type = "scene").Validate(Devices, [Scene]));
        Assert.Null(Draft(t => { t.Type = "sensor"; t.DeviceId = "s1"; t.HysteresisText = "０．５"; }).Validate(Devices, []));
    }

    [Fact]
    public void BetweenOnlyDrivesDevicesThatReportState()
    {
        var d = Draft(t => { t.Type = "sensor"; t.DeviceId = "s1"; t.Op = "between"; });
        Assert.Null(d.Validate(Devices, []));
        d.Actions.Add(ActionDraft.ForDevice(Ir));
        Assert.Equal("条件で使える機器を選んでください", d.Validate(Devices, []));
        Assert.Equal(["l1"], d.ActionDevices(Devices).Select(x => x.Id));
    }

    [Fact]
    public void BodyMatchesParseNativeAutomation()
    {
        var d = Draft(t => { t.Type = "sensor"; t.DeviceId = "s1"; t.Op = "between"; t.ValueText = "20"; t.ValueMaxText = "26"; t.HysteresisText = "0.5"; });
        d.Name = "  ";
        var body = d.ToBody();
        Assert.Equal("オートメーション", body["name"]);
        var trigger = Assert.IsType<Dictionary<string, object?>>(body["trigger"]);
        Assert.Equal(20.0, trigger["value"]);
        Assert.Equal(26.0, trigger["valueMax"]);
        Assert.Equal(0.5, trigger["hysteresis"]);
        Assert.Single(Assert.IsType<List<Dictionary<string, object?>>>(body["actions"]));

        var weekly = new TriggerDraft { Repeat = "weekly", Days = [6, 1] }.ToBody();
        Assert.Equal([1, 6], Assert.IsType<List<int>>(weekly["days"]));
        Assert.DoesNotContain("hour", new TriggerDraft { Repeat = "interval" }.ToBody().Keys);
    }
}
