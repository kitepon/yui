using System.Globalization;
using System.Text.RegularExpressions;

namespace Yui.Core;

/// <summary>What a trigger or an action can be offered on, as the server decides it (src/lib/home/types.ts, device-patch.ts).</summary>
public static class AutomationRules
{
    public static bool IsSensorSource(Device d) => d.Kind == "sensor" || d.Kind == "ac" && (d.Temperature != null || d.OutdoorTemp != null);

    public static List<string> SensorMetrics(Device? d)
    {
        if (d is null) return ["temperature"];
        var list = new List<string>();
        if (d.Temperature != null) list.Add("temperature");
        if (d.Humidity != null) list.Add("humidity");
        if (d.Lux != null) list.Add("lux");
        if (d.OutdoorTemp != null) list.Add("outdoorTemp");
        return list.Count > 0 ? list : ["temperature"];
    }

    public static string MetricLabel(string metric) => metric switch
    {
        "temperature" => "気温", "humidity" => "湿度", "lux" => "照度", "outdoorTemp" => "外気温", _ => metric,
    };

    public static string MetricUnit(string metric) => metric switch { "temperature" or "outdoorTemp" => "℃", "humidity" => "%", "lux" => "lx", _ => "" };

    /// <summary>A "between" trigger may only drive devices whose current setting can be read back.</summary>
    public static bool ReportsActuatorState(Device d)
    {
        if (d.Kind is "sensor" or "ir" or "other" || d.Id.StartsWith("switchbot-ir:", StringComparison.Ordinal) || d.Connector == "odelec") return false;
        if (d.Source == "demo") return true;
        if (d.Connector is "daikin" or "smartlife" or "switchbot") return true;
        return d.Connector == "nature" && d.Kind is "ac" or "light" or "plug";
    }
}

/// <summary>The one-line words of an automation row (HomeAutomation / AutomationTrigger / AutomationAction summaries of ios/Yui/Models.swift).</summary>
public static class AutomationSummary
{
    private static readonly string[] Weekdays = ["日", "月", "火", "水", "木", "金", "土"];

    /// <summary>Swift's Double description: 28 is "28.0".</summary>
    private static string Num(double v) => v == Math.Floor(v) && Math.Abs(v) < 1e15 ? v.ToString("0.0", CultureInfo.InvariantCulture) : v.ToString("R", CultureInfo.InvariantCulture);

    public static string Trigger(AutomationTrigger? t, IReadOnlyList<Device> devices, IReadOnlyList<HomeScene> scenes)
    {
        if (t is null) return "条件";
        switch (t.Type)
        {
            case "time":
                if (t.Repeat == "interval") return $"{t.EveryHours ?? 2}時間おき";
                var clock = $"{(t.Hour ?? 7):00}:{(t.Minute ?? 0):00}";
                if (t.Repeat == "weekly") return $"{string.Concat((t.Days ?? []).Where(d => d is >= 0 and < 7).Select(d => Weekdays[d]))} {clock}";
                return $"毎日 {clock}";
            case "device":
                return $"{devices.FirstOrDefault(d => d.Id == t.DeviceId)?.Name ?? "機器"} が{(t.DeviceOn == false ? "切" : "入")}";
            case "scene":
                return $"場面「{scenes.FirstOrDefault(s => s.Id == t.SceneId)?.Name ?? "場面"}」";
            case "sensor":
                var name = devices.FirstOrDefault(d => d.Id == t.DeviceId)?.Name ?? "センサー";
                var label = t.Metric is { } metric && AutomationRules.MetricLabel(metric) != metric ? AutomationRules.MetricLabel(metric) : "値";
                var width = (t.Hysteresis ?? 0) > 0 ? $"（戻り幅{t.Hysteresis!.Value.ToString("0.#", CultureInfo.InvariantCulture)}）" : "";
                if (t.Op == "between") return $"{name} {label}{Num(t.Value ?? 0)}〜{Num(t.ValueMax ?? 0)}の範囲{width}";
                return $"{name} {label}{Num(t.Value ?? 0)}{(t.Op == "lte" ? "以下" : "以上")}{width}";
            default: return "条件";
        }
    }

    public static string Action(AutomationAction a, IReadOnlyList<Device> devices)
    {
        var parts = new List<string> { devices.FirstOrDefault(d => d.Id == a.DeviceId)?.Name ?? "機器" };
        if (a.On is { } on) parts.Add(on ? "入" : "切");
        if (a.Mode is { } m && ActionOptions.ModeLabel(m) is var ml && ml != m) parts.Add(ml);
        if (a.TargetTemp is { } t) parts.Add($"{(int)t}°");
        if (a.TargetHumidity is { } h) parts.Add($"{(int)h}%");
        if (a.Brightness is { } b) parts.Add($"明るさ{(int)b}%");
        if (a.Position is { } p) parts.Add($"開き{(int)p}%");
        if (a.SkipContinuous == true) parts.Add("連続省略");
        return string.Join(" ", parts);
    }

    public static string Line(HomeAutomation a, IReadOnlyList<Device> devices, IReadOnlyList<HomeScene> scenes) =>
        $"{Trigger(a.Trigger, devices, scenes)} → {string.Join("、", (a.Actions ?? []).Select(x => Action(x, devices)))}{(a.StopOnMatch == true ? " · 下を打ち切る" : "")}";
}

/// <summary>The trigger being edited; numbers are kept as typed so a half-typed value is not lost (ios AutomationTriggerDraft).</summary>
public sealed class TriggerDraft
{
    private static readonly Regex HysteresisShape = new(@"^(?:[0-9]+(?:\.[0-9]?)?|\.[0-9])$");

    public string Type { get; set; } = "time";
    public string Repeat { get; set; } = "daily";
    public int Hour { get; set; } = 7;
    public int Minute { get; set; }
    public int EveryHours { get; set; } = 2;
    public HashSet<int> Days { get; set; } = [0, 6];
    public string DeviceId { get; set; } = "";
    public bool DeviceOn { get; set; } = true;
    public string SceneId { get; set; } = "";
    public string Metric { get; set; } = "temperature";
    public string Op { get; set; } = "gte";
    public string ValueText { get; set; } = "28";
    public string ValueMaxText { get; set; } = "30";
    public string HysteresisText { get; set; } = "0";

    public static TriggerDraft From(AutomationTrigger? t)
    {
        var d = new TriggerDraft();
        if (t is null) return d;
        d.Type = t.Type; d.Repeat = t.Repeat ?? "daily"; d.Hour = t.Hour ?? 7; d.Minute = t.Minute ?? 0; d.EveryHours = t.EveryHours ?? 2;
        d.Days = [.. t.Days ?? [0, 6]];
        d.DeviceId = t.DeviceId ?? ""; d.DeviceOn = t.DeviceOn ?? true; d.SceneId = t.SceneId ?? "";
        d.Metric = t.Metric ?? "temperature"; d.Op = t.Op ?? "gte";
        d.ValueText = Fmt(t.Value ?? 28); d.ValueMaxText = Fmt(t.ValueMax ?? 30); d.HysteresisText = Fmt(t.Hysteresis ?? 0);
        return d;
    }

    private static string Fmt(double v) => v.ToString("R", CultureInfo.InvariantCulture);

    /// <summary>Full-width digits and signs (U+FF01..U+FF5E) to ASCII, then trimmed.</summary>
    private static string Normalize(string text) => new string(text.Trim().Select(c => c is >= '\uFF01' and <= '\uFF5E' ? (char)(c - 0xFEE0) : c).ToArray());

    public static bool TryNumber(string text, out double value) => double.TryParse(Normalize(text), NumberStyles.Float, CultureInfo.InvariantCulture, out value) && double.IsFinite(value);

    /// <summary>0 to 100 with at most one decimal place, or null.</summary>
    public double? Hysteresis =>
        HysteresisShape.IsMatch(Normalize(HysteresisText)) && double.TryParse(Normalize(HysteresisText), NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && v is >= 0 and <= 100 ? v : null;

    /// <summary>The trigger as parseNativeAutomation reads it. Call after the draft validates.</summary>
    public Dictionary<string, object?> ToBody()
    {
        switch (Type)
        {
            case "time":
                if (Repeat == "interval") return new() { ["type"] = "time", ["repeat"] = Repeat, ["everyHours"] = EveryHours };
                var time = new Dictionary<string, object?> { ["type"] = "time", ["repeat"] = Repeat, ["hour"] = Hour, ["minute"] = Minute };
                if (Repeat == "weekly") time["days"] = Days.Order().ToList();
                return time;
            case "device": return new() { ["type"] = "device", ["deviceId"] = DeviceId, ["deviceOn"] = DeviceOn };
            case "scene": return new() { ["type"] = "scene", ["sceneId"] = SceneId };
            default:
                TryNumber(ValueText, out var value);
                var body = new Dictionary<string, object?>
                {
                    ["type"] = "sensor", ["deviceId"] = DeviceId, ["metric"] = Metric, ["op"] = Op, ["value"] = value,
                    ["hysteresis"] = Hysteresis ?? throw new InvalidOperationException("hysteresis"),
                };
                if (Op == "between") { TryNumber(ValueMaxText, out var max); body["valueMax"] = max; }
                return body;
        }
    }
}

/// <summary>The whole automation being edited, with the checks the server makes (parseNativeAutomation) so the message shows beside the button.</summary>
public sealed class AutomationDraft
{
    public string Name { get; set; } = "";
    public bool Enabled { get; set; } = true;
    public bool StopOnMatch { get; set; }
    public TriggerDraft Trigger { get; set; } = new();
    public List<ActionDraft> Actions { get; set; } = [];

    public static AutomationDraft From(HomeAutomation? a) => a is null ? new() : new()
    {
        Name = a.Name, Enabled = a.Enabled, StopOnMatch = a.StopOnMatch == true, Trigger = TriggerDraft.From(a.Trigger),
        Actions = (a.Actions ?? []).Select(ActionDraft.FromAction).ToList(),
    };

    /// <summary>Devices an action may target: no sensors, and under a "between" trigger only those whose state can be read back.</summary>
    public IReadOnlyList<Device> ActionDevices(IReadOnlyList<Device> live) =>
        live.Where(d => d.Kind != "sensor" && !(Trigger.Type == "sensor" && Trigger.Op == "between" && !AutomationRules.ReportsActuatorState(d))).ToList();

    public static IReadOnlyList<Device> Sensors(IReadOnlyList<Device> live) => live.Where(AutomationRules.IsSensorSource).ToList();

    /// <summary>The message to show, or null when the draft can be saved.</summary>
    public string? Validate(IReadOnlyList<Device> live, IReadOnlyList<HomeScene> scenes)
    {
        var t = Trigger;
        if (Actions.Count == 0) return "機器の操作を一つ以上追加してください";
        switch (t.Type)
        {
            case "time" when t.Repeat == "weekly" && t.Days.Count == 0: return "曜日を選んでください";
            case "device" when !live.Any(d => d.Id == t.DeviceId && d.Kind != "sensor"): return "条件の機器を選んでください";
            case "scene" when scenes.All(s => s.Id != t.SceneId): return "条件の場面を選んでください";
            case "sensor":
                var sensor = Sensors(live).FirstOrDefault(d => d.Id == t.DeviceId);
                if (sensor is null) return "条件のセンサーを選んでください";
                if (!AutomationRules.SensorMetrics(sensor).Contains(t.Metric)) return "センサーの値を選んでください";
                if (!TriggerDraft.TryNumber(t.ValueText, out var value)) return (t.Op == "between" ? "下限" : "しきい値") + "は数字で入力してください";
                if (t.Op == "between")
                {
                    if (!TriggerDraft.TryNumber(t.ValueMaxText, out var max)) return "上限は数字で入力してください";
                    if (value > max) return "下限は上限以下にしてください";
                }
                break;
        }
        var allowed = ActionDevices(live);
        if (Actions.Any(a => allowed.All(d => d.Id != a.DeviceId))) return "条件で使える機器を選んでください";
        if (t.Type == "sensor" && t.Hysteresis is null) return "戻り幅は0〜100、小数点第一位までで入力してください";
        return null;
    }

    /// <summary>The body of automation-save. Call after <see cref="Validate"/> returned null.</summary>
    public Dictionary<string, object?> ToBody() => new()
    {
        ["name"] = Name.Trim().Length == 0 ? "オートメーション" : Name.Trim(),
        ["enabled"] = Enabled,
        ["stopOnMatch"] = StopOnMatch,
        ["trigger"] = Trigger.ToBody(),
        ["actions"] = Actions.Select(a => a.ToBody()).ToList(),
    };
}
