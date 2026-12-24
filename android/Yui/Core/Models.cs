using System.Text.Json.Serialization;

namespace Yui.Core;

// Shapes of /api/home as the iPhone app reads them (ios/Yui/Models.swift); only what v1 screens use.

public sealed record Device(
    string Id, string Name, string Room, string Kind, string Source, bool Online, string? Brand = null, string? Connector = null,
    bool? On = null, double? Brightness = null, double? Temperature = null, double? Humidity = null, double? OutdoorTemp = null,
    double? TargetTemp = null, string? Mode = null, double? Position = null, string? Extra = null, string? BotMode = null,
    double? TargetHumidity = null, string? FanSpeed = null, string? FanSwing = null, double? Lux = null,
    Dictionary<string, List<string>>? AcModes = null, DeviceLan? Lan = null)
{
    public bool IsMomentary => Kind == "bot" && BotMode != "switch";
    public bool CanQuickAct => Online && Kind is "light" or "plug" or "bot" or "curtain" or "ac" or "ir" or "lock";

    /// <summary>The patch of a single tap, as the iPhone app sends it (SessionStore.quickAct).</summary>
    public object QuickPatch() => IsMomentary ? new { on = true }
        : Kind == "curtain" ? ((Position ?? 0) == 0 ? new { position = 100, on = true } : new { position = 0, on = false })
        : new { on = !(On ?? false) };

    public string Status
    {
        get
        {
            if (!Online) return AppStrings.T("device.offline");
            switch (Kind)
            {
                case "ac":
                                        var parts = new List<string> { On == false ? AppStrings.T("device.stopped") : DeviceControls.ModeLabels.GetValueOrDefault(Mode ?? "", AppStrings.T("device.running")) };
                    if (On != false && TargetTemp is { } t) parts.Add($"{(int)t}°");
                    if (Temperature is { } r) parts.Add(AppStrings.T("device.roomTemp", ("temp", r.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture))));
                    return string.Join(" · ", parts);
                case "light": return On != true ? AppStrings.T("device.lightOff") : Brightness is { } b ? AppStrings.T("device.lightOnPct", ("percent", (int)b)) : AppStrings.T("device.lightOn");
                case "curtain": return AppStrings.T("device.curtainOpenPct", ("percent", (int)(Position ?? 0)));
                case "sensor":
                    var v = new[] { Temperature is { } x ? $"{x:0.0}°" : null, Humidity is { } h ? $"{(int)h}%" : null }.Where(s => s is not null);
                    return v.Any() ? string.Join(" · ", v) : AppStrings.T("device.measuring");
                case "bot": return IsMomentary ? AppStrings.T("device.pressToOperate") : On == true ? AppStrings.T("device.stateOn") : AppStrings.T("device.stateOff");
                case "lock": return On == true ? AppStrings.T("device.locked") : AppStrings.T("device.unlocked");
                default: return On == true ? AppStrings.T("device.stateOn") : AppStrings.T("device.stateOff");
            }
        }
    }
}

public sealed record DeviceLan(string Host, string Version, string? ReadAt = null, string? Error = null);

public sealed record SceneMatch(string? Id = null, string? Room = null, string? Kind = null, string? Brand = null);

/// <summary>The fields a scene step, an automation action and a control call can set on a device.</summary>
public sealed record DevicePatch(bool? On = null, double? Brightness = null, double? TargetTemp = null, double? TargetHumidity = null,
    string? FanSpeed = null, string? FanSwing = null, string? Mode = null, double? Position = null);

public sealed record SceneStep(SceneMatch Match, DevicePatch Patch);

public sealed record HomeScene(string Id, string Name, string? Hint = null, List<SceneStep>? Steps = null);

public sealed record AutomationTrigger(string Type, string? Repeat = null, int? Hour = null, int? Minute = null, int? EveryHours = null,
    List<int>? Days = null, string? DeviceId = null, bool? DeviceOn = null, string? SceneId = null, string? Metric = null,
    string? Op = null, double? Value = null, double? ValueMax = null, double? Hysteresis = null);

public sealed record AutomationAction(string Id, string? DeviceId = null, bool? On = null, double? Brightness = null, double? TargetTemp = null,
    double? TargetHumidity = null, string? FanSpeed = null, string? FanSwing = null, string? Mode = null, double? Position = null, bool? SkipContinuous = null);

public sealed record HomeAutomation(string Id, string Name, bool Enabled, AutomationTrigger? Trigger = null, List<AutomationAction>? Actions = null, bool? StopOnMatch = null);

public sealed record HomeDeviceGroup(string Id, string Name, List<string> DeviceIds, int LockMinutes);

public sealed record GroupPending(string AutomationId, List<string> ActionIds, string At);

public sealed record GroupState(string OperatedAt, string DeviceId, GroupPending? Pending = null);

/// <summary>The home's paid state as <c>GET /api/home</c> states it (hosted: status "active" while the stored paid date + grace is ahead).</summary>
public sealed record Billing(bool Writable, string Status, string? CurrentPeriodEnd = null, string? Message = null)
{
    public bool Active => Status == "active";
}

public sealed record AnalysisNamed(string Id, string Name);

public sealed record AnalysisPoint(string Ts, double Value);

public sealed record AnalysisSeries(string Id, string DeviceId, string Metric, string Label, string Unit, List<AnalysisPoint> Points);

public sealed record AnalysisEvent(string Id, string Ts, string? Source = null, string? AutomationId = null, string? DeviceName = null,
    string? AutomationName = null, string Outcome = "", string? Reason = null, string? Detail = null);

public sealed record AnalysisData(string From, string To, List<AnalysisSeries> Series, List<AnalysisNamed> Automations, List<AnalysisNamed> Devices, List<AnalysisEvent> Events);

public sealed record ConnectorStatus(string Id, bool Connected, int? DeviceCount = null, string? Error = null);

public sealed record CredentialFlags(bool? NatureToken, bool? SwitchbotToken, bool? SwitchbotSecret, bool? TuyaAccessId, bool? TuyaSecret, bool? TuyaUid);

public sealed record HomeSnapshot(
    List<Device> Devices, List<HomeScene> Scenes, List<HomeAutomation>? Automations = null, List<string>? Rooms = null,
    Dictionary<string, List<string>>? DeviceOrder = null, Dictionary<string, ConnectorStatus>? Connectors = null,
    CredentialFlags? CredentialFlags = null, string? TuyaRegion = null, string? Error = null,
    List<HomeDeviceGroup>? DeviceGroups = null, Dictionary<string, GroupState>? DeviceGroupStates = null, Billing? Billing = null,
    string? PairPin = null, bool? DaikinDirect = null, bool? OdelicBridge = null)
{
    /// <summary>Live devices when there are any, else every device (a home with only demo data still shows).</summary>
    public IReadOnlyList<Device> LiveDevices => Devices.Where(d => d.Source == "live").ToList() is { Count: > 0 } live ? live : Devices;

    public IEnumerable<Device> InRoom(string room)
    {
        var order = DeviceOrder?.GetValueOrDefault(room) ?? [];
        return LiveDevices.Where(d => d.Room == room).OrderBy(d => order.IndexOf(d.Id) is var i and >= 0 ? i : int.MaxValue);
    }
}

public sealed record LinkCode(string Code, int ExpiresInSeconds);

/// <summary>The entry this device's key is in and its role ("parent" or "child"), from keys/me.</summary>
public sealed record Me(string Entry, string Role);
