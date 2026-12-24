using System.Globalization;

namespace Yui.Core;

/// <summary>One device operation being edited: a scene step (match + patch) or an automation action (device + patch). Mirrors ios/Yui/DeviceActionDraft.swift.</summary>
public sealed class ActionDraft
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string DeviceId { get; set; } = "";
    /// <summary>The scene step's selector. Kept as stored when it is not a single device (room/kind/brand); null for automation actions.</summary>
    public SceneMatch? Match { get; set; }
    public bool? On { get; set; }
    public double? Brightness { get; set; }
    public double? TargetTemp { get; set; }
    public double? TargetHumidity { get; set; }
    public string? FanSpeed { get; set; }
    public string? FanSwing { get; set; }
    public string? Mode { get; set; }
    public double? Position { get; set; }
    public bool SkipContinuous { get; set; }

    public static ActionDraft ForDevice(Device device)
    {
        var draft = new ActionDraft();
        draft.SelectDevice(device);
        return draft;
    }

    public static ActionDraft FromStep(SceneStep step) => new()
    {
        DeviceId = step.Match.Id ?? "", Match = step.Match,
        On = step.Patch.On, Brightness = step.Patch.Brightness, TargetTemp = step.Patch.TargetTemp, TargetHumidity = step.Patch.TargetHumidity,
        FanSpeed = step.Patch.FanSpeed, FanSwing = step.Patch.FanSwing, Mode = step.Patch.Mode, Position = step.Patch.Position,
    };

    public static ActionDraft FromAction(AutomationAction action) => new()
    {
        Id = action.Id, DeviceId = action.DeviceId ?? "",
        On = action.On, Brightness = action.Brightness, TargetTemp = action.TargetTemp, TargetHumidity = action.TargetHumidity,
        FanSpeed = action.FanSpeed, FanSwing = action.FanSwing, Mode = action.Mode, Position = action.Position,
        SkipContinuous = action.SkipContinuous == true,
    };

    /// <summary>Picking a device starts a fresh patch: on (and fully open for a curtain), as the iPhone app does.</summary>
    public void SelectDevice(Device device)
    {
        DeviceId = device.Id;
        Match = new SceneMatch(Id: device.Id);
        On = true; Brightness = TargetTemp = TargetHumidity = Position = null; FanSpeed = FanSwing = Mode = null;
        if (device.Kind == "curtain") Position = 100;
    }

    /// <summary>Only the fields that are set: the server rejects null values.</summary>
    public Dictionary<string, object?> PatchBody()
    {
        var body = new Dictionary<string, object?>();
        if (On is { } on) body["on"] = on;
        if (Brightness is { } b) body["brightness"] = b;
        if (TargetTemp is { } t) body["targetTemp"] = t;
        if (TargetHumidity is { } h) body["targetHumidity"] = h;
        if (FanSpeed is { } fs) body["fanSpeed"] = fs;
        if (FanSwing is { } sw) body["fanSwing"] = sw;
        if (Mode is { } m) body["mode"] = m;
        if (Position is { } p) body["position"] = p;
        return body;
    }

    /// <summary>An automation action as parseNativeAutomation reads it.</summary>
    public Dictionary<string, object?> ToBody()
    {
        var body = PatchBody();
        body["id"] = Id;
        body["deviceId"] = DeviceId;
        if (SkipContinuous) body["skipContinuous"] = true;
        return body;
    }

    /// <summary>A scene step as parseNativeSceneSteps reads it.</summary>
    public Dictionary<string, object?> ToSceneBody()
    {
        var match = new Dictionary<string, object?>();
        var m = Match ?? new SceneMatch(Id: DeviceId);
        if (!string.IsNullOrEmpty(m.Id)) match["id"] = m.Id;
        if (!string.IsNullOrEmpty(m.Room)) match["room"] = m.Room;
        if (!string.IsNullOrEmpty(m.Kind)) match["kind"] = m.Kind;
        if (!string.IsNullOrEmpty(m.Brand)) match["brand"] = m.Brand;
        return new Dictionary<string, object?> { ["match"] = match, ["patch"] = PatchBody() };
    }
}

/// <summary>Which controls an air conditioner offers, and their words (ios/Yui/DeviceActionEditor.swift).</summary>
public static class ActionOptions
{
    private static readonly string[] ModeOrder = ["cool", "heat", "dry", "humidify", "fan", "auto"];
    public static readonly IReadOnlyList<string> FanSpeeds = ["auto", "quiet", "1", "2", "3", "4", "5"];
    public static readonly IReadOnlyList<string> FanSwings = ["auto", "off", "vertical", "horizontal", "both"];

    public static string ModeLabel(string mode) => mode switch
    {
        "cool" => AppStrings.T("device.modeCool"), "heat" => AppStrings.T("device.modeHeat"), "dry" => AppStrings.T("device.modeDry"), "humidify" => AppStrings.T("device.modeHumidify"), "fan" => AppStrings.T("device.modeFan"), "auto" => AppStrings.T("common.auto"), _ => mode,
    };

    public static string SwingLabel(string value) => value switch
    {
        "auto" => AppStrings.T("common.auto"), "off" => AppStrings.T("device.dirFixed"), "vertical" => AppStrings.T("device.dirVertical"), "horizontal" => AppStrings.T("device.dirHorizontal"), "both" => AppStrings.T("device.dirBoth"), _ => value,
    };

    public static string FanSpeedLabel(string value) => value switch { "auto" => AppStrings.T("common.auto"), "quiet" => AppStrings.T("device.quiet"), _ => value };

    public static IReadOnlyList<string> Modes(Device device) =>
        device.AcModes is { } supported ? ModeOrder.Where(supported.ContainsKey).ToList() : ModeOrder.Where(m => m != "humidify").ToList();

    /// <summary>The mode the editor shows: the drafted one, else the device's, else the first it supports.</summary>
    public static string ModeOf(Device device, ActionDraft draft) => draft.Mode ?? device.Mode ?? Modes(device).FirstOrDefault() ?? "auto";

    public static IReadOnlyList<double> Temps(Device device, string mode) =>
        device.AcModes?.GetValueOrDefault(mode) is { } listed
            ? listed.Select(t => double.TryParse(t, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? (double?)v : null).OfType<double>().ToList()
            : Enumerable.Range(16, 17).Select(i => (double)i).ToList();

    public static IReadOnlyList<int> HumidityChoices(string mode) => mode == "dry" ? [0, 50, 55, 60] : [0, 40, 45, 50];

    public static bool ShowHumidity(Device device, string mode) =>
        mode is "dry" or "humidify" &&
        (device.TargetHumidity != null || device.Connector == "daikin" || mode == "humidify" && device.AcModes?.ContainsKey("humidify") == true);

    public static bool ShowFanSpeed(Device device, string mode) =>
        mode is "auto" or "cool" or "heat" or "fan" && (device.FanSpeed != null || device.Connector == "daikin");

    public static bool ShowFanSwing(Device device, string mode) =>
        mode is "auto" or "cool" or "heat" or "fan" or "dry" && (device.FanSwing != null || device.Connector == "daikin");
}
