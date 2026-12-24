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
        "temperature" => AppStrings.T("metric.temperature"), "humidity" => AppStrings.T("metric.humidity"), "lux" => AppStrings.T("metric.illuminance"), "outdoorTemp" => AppStrings.T("metric.outdoorTemp"), _ => metric,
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
    public static string[] Weekdays =>
        [AppStrings.T("auto.weekdaySun"), AppStrings.T("auto.weekdayMon"), AppStrings.T("auto.weekdayTue"), AppStrings.T("auto.weekdayWed"), AppStrings.T("auto.weekdayThu"), AppStrings.T("auto.weekdayFri"), AppStrings.T("auto.weekdaySat")];

    /// <summary>Swift's Double description: 28 is "28.0".</summary>
    private static string Num(double v) => v == Math.Floor(v) && Math.Abs(v) < 1e15 ? v.ToString("0.0", CultureInfo.InvariantCulture) : v.ToString("R", CultureInfo.InvariantCulture);

    public static string Trigger(AutomationTrigger? t, IReadOnlyList<Device> devices, IReadOnlyList<HomeScene> scenes)
    {
        if (t is null) return AppStrings.T("auto.condition");
        switch (t.Type)
        {
            case "time":
                if (t.Repeat == "interval") return AppStrings.T("auto.everyHours", ("hours", t.EveryHours ?? 2));
                var clock = $"{(t.Hour ?? 7):00}:{(t.Minute ?? 0):00}";
                if (t.Repeat == "weekly") return $"{string.Join(AppStrings.Cjk ? "" : " ", (t.Days ?? []).Where(d => d is >= 0 and < 7).Select(d => Weekdays[d]))} {clock}";
                return AppStrings.T("auto.dailyAt", ("time", clock));
            case "device":
                return AppStrings.T(t.DeviceOn == false ? "auto.deviceTurnedOff" : "auto.deviceTurnedOn", ("name", devices.FirstOrDefault(d => d.Id == t.DeviceId)?.Name ?? AppStrings.T("auto.triggerDevice")));
            case "scene":
                return AppStrings.T("auto.sceneSummary", ("name", scenes.FirstOrDefault(s => s.Id == t.SceneId)?.Name ?? AppStrings.T("auto.triggerScene")));
            case "sensor":
                var name = devices.FirstOrDefault(d => d.Id == t.DeviceId)?.Name ?? AppStrings.T("auto.triggerSensor");
                var label = t.Metric is { } metric && AutomationRules.MetricLabel(metric) != metric ? AutomationRules.MetricLabel(metric) : AppStrings.T("metric.value");
                var width = (t.Hysteresis ?? 0) > 0 ? AppStrings.T("auto.hysteresisSummary", ("value", t.Hysteresis!.Value.ToString("0.#", CultureInfo.InvariantCulture))) : "";
                if (t.Op == "between") return AppStrings.T("auto.rangeSummary", ("name", name), ("label", label), ("min", Num(t.Value ?? 0)), ("max", Num(t.ValueMax ?? 0)), ("hysteresis", width));
                var op = t.Op == "lte" ? AppStrings.T("auto.opLte") : AppStrings.T("auto.opGte");
                return AppStrings.Locale == "ja" ? $"{name} {label}{Num(t.Value ?? 0)}{op}{width}" : $"{name} {label}: {Num(t.Value ?? 0)} ({op}){width}";
            default: return AppStrings.T("auto.condition");
        }
    }

    public static string Action(AutomationAction a, IReadOnlyList<Device> devices)
    {
        var parts = new List<string> { devices.FirstOrDefault(d => d.Id == a.DeviceId)?.Name ?? AppStrings.T("auto.triggerDevice") };
        if (a.On is { } on) parts.Add(on ? AppStrings.T("common.on") : AppStrings.T("common.off"));
        if (a.Mode is { } m && ActionOptions.ModeLabel(m) is var ml && ml != m) parts.Add(ml);
        if (a.TargetTemp is { } t) parts.Add($"{(int)t}°");
        if (a.TargetHumidity is { } h) parts.Add($"{(int)h}%");
        if (a.Brightness is { } b) parts.Add(AppStrings.T("auto.brightnessSummary", ("percent", (int)b)));
        if (a.Position is { } p) parts.Add(AppStrings.T("auto.openingSummary", ("percent", (int)p)));
        if (a.SkipContinuous == true) parts.Add(AppStrings.T("auto.skipConsecutiveShort"));
        return string.Join(" ", parts);
    }

    public static string Line(HomeAutomation a, IReadOnlyList<Device> devices, IReadOnlyList<HomeScene> scenes) =>
        $"{Trigger(a.Trigger, devices, scenes)}: {AppStrings.ListJoin((a.Actions ?? []).Select(x => Action(x, devices)))}{(a.StopOnMatch == true ? AppStrings.T("auto.stopBelowBadge") : "")}";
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
        if (Actions.Count == 0) return AppStrings.T("auto.errNeedAction");
        switch (t.Type)
        {
            case "time" when t.Repeat == "weekly" && t.Days.Count == 0: return AppStrings.T("auto.errNeedWeekday");
            case "device" when !live.Any(d => d.Id == t.DeviceId && d.Kind != "sensor"): return AppStrings.T("auto.errNeedDevice");
            case "scene" when scenes.All(s => s.Id != t.SceneId): return AppStrings.T("auto.errNeedScene");
            case "sensor":
                var sensor = Sensors(live).FirstOrDefault(d => d.Id == t.DeviceId);
                if (sensor is null) return AppStrings.T("auto.errNeedSensor");
                if (!AutomationRules.SensorMetrics(sensor).Contains(t.Metric)) return AppStrings.T("auto.errNeedSensorMetric");
                if (!TriggerDraft.TryNumber(t.ValueText, out var value)) return AppStrings.T("auto.errNumberRequired", ("field", t.Op == "between" ? AppStrings.T("auto.min") : AppStrings.T("auto.threshold")));
                if (t.Op == "between")
                {
                    if (!TriggerDraft.TryNumber(t.ValueMaxText, out var max)) return AppStrings.T("auto.errNumberRequired", ("field", AppStrings.T("auto.max")));
                    if (value > max) return AppStrings.T("auto.errMinLeMax");
                }
                break;
        }
        var allowed = ActionDevices(live);
        if (Actions.Any(a => allowed.All(d => d.Id != a.DeviceId))) return AppStrings.T("auto.errRangeDevice");
        if (t.Type == "sensor" && t.Hysteresis is null) return AppStrings.T("auto.errHysteresis");
        return null;
    }

    /// <summary>The body of automation-save. Call after <see cref="Validate"/> returned null.</summary>
    public Dictionary<string, object?> ToBody() => new()
    {
        ["name"] = Name.Trim().Length == 0 ? AppStrings.T("auto.title") : Name.Trim(),
        ["enabled"] = Enabled,
        ["stopOnMatch"] = StopOnMatch,
        ["trigger"] = Trigger.ToBody(),
        ["actions"] = Actions.Select(a => a.ToBody()).ToList(),
    };
}
