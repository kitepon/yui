using System.Globalization;

namespace Yui.Core;

/// <summary>The rules of the device detail screen, ported from ios/Yui/DeviceDetailView.swift: which controls a device offers and what a step sends.</summary>
public static class DeviceControls
{
	public static readonly string[] ModeOrder = ["cool", "heat", "dry", "humidify", "fan", "auto"];
	public static readonly IReadOnlyDictionary<string, string> ModeLabels = new Dictionary<string, string>
		{ ["cool"] = "冷房", ["heat"] = "暖房", ["dry"] = "除湿", ["humidify"] = "加湿", ["fan"] = "送風", ["auto"] = "自動" };
	public static readonly string[] FanSpeeds = ["auto", "quiet", "1", "2", "3", "4", "5"];
	public static readonly IReadOnlyDictionary<string, string> FanSpeedLabels = new Dictionary<string, string> { ["auto"] = "自動", ["quiet"] = "しずか" };
	public static readonly string[] FanSwings = ["auto", "off", "vertical", "horizontal", "both"];
	public static readonly IReadOnlyDictionary<string, string> FanSwingLabels = new Dictionary<string, string>
		{ ["auto"] = "自動", ["off"] = "固定", ["vertical"] = "上下", ["horizontal"] = "左右", ["both"] = "両方" };

	/// <summary>Modes the unit reports; a unit that reports none gets every mode except humidify.</summary>
	public static IReadOnlyList<string> Modes(Device d) =>
		ModeOrder.Where(m => d.AcModes is { } modes ? modes.ContainsKey(m) : m != "humidify").ToList();

	/// <summary>The settable temperatures of the current mode (no reported modes: 16 to 32).</summary>
	public static IReadOnlyList<double> Temperatures(Device d) =>
		d.AcModes is { } modes
			? (modes.GetValueOrDefault(d.Mode ?? "auto") ?? []).Select(s => double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? (double?)v : null).OfType<double>().ToList()
			: Enumerable.Range(16, 17).Select(i => (double)i).ToList();

	/// <summary>The temperature one step up or down from the target (26 when none): the exact entry, else the nearest, clamped to the list. Null when the mode has no temperatures.</summary>
	public static double? StepTemperature(Device d, int direction)
	{
		var list = Temperatures(d);
		if (list.Count == 0) return null;
		var target = d.TargetTemp ?? 26;
		var exact = list.ToList().IndexOf(target);
		var at = exact >= 0 ? exact : list.Select((v, i) => (d: Math.Abs(v - target), i)).MinBy(x => x.d).i;
		return list[Math.Clamp(at + direction, 0, list.Count - 1)];
	}

	public static bool CanSetHumidity(Device d) =>
		d.Mode is "dry" or "humidify" && (d.TargetHumidity != null || d.Connector == "daikin" || d.Mode == "humidify" && d.AcModes?.ContainsKey("humidify") == true);

	public static bool CanSetFanSpeed(Device d) => (d.Mode ?? "auto") is "auto" or "cool" or "heat" or "fan" && (d.FanSpeed != null || d.Connector == "daikin");

	public static bool CanSetFanSwing(Device d) => (d.Mode ?? "auto") is "auto" or "cool" or "heat" or "fan" or "dry" && (d.FanSwing != null || d.Connector == "daikin");

	public static string[] HumidityChoices(Device d) => d.Mode == "dry" ? ["0", "50", "55", "60"] : ["0", "40", "45", "50"];

	public static string? SelectedHumidity(Device d) => d.TargetHumidity is { } h ? ((int)h).ToString(CultureInfo.InvariantCulture) : null;

	public static string ActionTitle(Device d) =>
		d.Kind == "lock" ? (d.On == true ? "解錠する" : "施錠する") : d.IsMomentary ? "押す" : d.On == true ? "切る" : "入れる";

	/// <summary>The patch of the big action button.</summary>
	public static Dictionary<string, object?> ActionPatch(Device d) => new() { ["on"] = d.IsMomentary || !(d.On ?? false) };

	public static string TargetTempText(Device d) => d.TargetTemp is { } t ? $"{(int)t}°" : "—";

	public static IReadOnlyList<(string Title, string Value)> Measurements(Device d)
	{
		var list = new List<(string, string)>();
		if (d.Temperature is { } t) list.Add(("気温", t.ToString("0.0", CultureInfo.InvariantCulture) + "°"));
		if (d.Humidity is { } h) list.Add(("湿度", (int)h + "%"));
		if (d.Lux is { } l) list.Add(("照度", (int)l + " lx"));
		if (d.OutdoorTemp is { } o) list.Add(("外気温", o.ToString("0.0", CultureInfo.InvariantCulture) + "°"));
		return list;
	}

	public static string Footer(Device d) => d.Source == "demo" ? "デモ機器" : d.Connector ?? d.Brand ?? "家電";

	/// <summary>The rooms the picker offers: every room plus the device's own, sorted.</summary>
	public static List<string> RoomChoices(IEnumerable<string>? rooms, string current) =>
		(rooms ?? []).Append(current).Distinct().Order(StringComparer.Ordinal).ToList();

	public static bool CanSaveMeta(Device d, string name, string? room) =>
		name.Trim().Length > 0 && room != null && (name != d.Name || room != d.Room);
}
