using System.Globalization;
using System.Text.Json;

namespace Yui.Core;

public sealed record PlotPoint(DateTimeOffset Time, double Value);

/// <summary>Pure logic of the analysis screen, ported from ios/Yui/AnalysisView.swift, AnalysisPlot.swift and AnalysisEvent in Models.swift.</summary>
public static class AnalysisView
{
    public static readonly string[] Units = ["celsius", "percent", "lux", "on"];
    private static readonly string[] Preferred = ["室温", "外気温", "湿度", "水温"];
    private static readonly Dictionary<string, string> Outcomes = new() { ["sent"] = "analysis.outcomeSent", ["failed"] = "analysis.outcomeFailed", ["unknown"] = "analysis.outcomeUnknown", ["skipped"] = "analysis.outcomeSkipped", ["left"] = "analysis.outcomeCleared" };
    private static readonly Dictionary<string, string> Reasons = new()
    {
        ["skip_continuous"] = "analysis.skipConsecutive",
        ["claimed_by"] = "analysis.skipHigherPriority",
        ["already_applied"] = "analysis.skipSameSetting",
        ["unreadable"] = "analysis.skipUnreadable",
        ["group_locked"] = "analysis.skipGroupLocked",
    };

    public static DateTimeOffset? ParseTime(string? ts) =>
        DateTimeOffset.TryParse(ts, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var t) ? t : null;

    /// <summary>"10月11日 21:31" in the device's time zone.</summary>
    public static string ShortTime(DateTimeOffset t) => AppStrings.DayTime(t);

    public static string? ReasonText(AnalysisEvent e)
    {
        if (e.Reason != "stopped_by") return e.Reason is { } r ? Reasons.TryGetValue(r, out var key) ? AppStrings.T(key) : r : e.Detail;
        var unreadable = AppStrings.T("analysis.skipStoppedDetailErr");
        if (e.Detail is null) return unreadable;
        string name;
        string? rawUntil;
        try
        {
            using var doc = JsonDocument.Parse(e.Detail);
            var root = doc.RootElement;
            _ = root.GetProperty("by").GetString() ?? throw new JsonException();
            name = root.GetProperty("name").GetString() ?? throw new JsonException();
            rawUntil = root.TryGetProperty("until", out var u) && u.ValueKind != JsonValueKind.Null ? u.GetString() : null;
        }
        catch (Exception ex) when (ex is JsonException or KeyNotFoundException or InvalidOperationException) { return unreadable; }
        var continuation = "";
        if (rawUntil is not null)
        {
            if (ParseTime(rawUntil) is not { } until || ParseTime(e.Ts) is not { } start) return AppStrings.T("analysis.skipStoppedTimeErr");
            if ((until - start).TotalSeconds >= 60) continuation = AppStrings.ClauseBreak + AppStrings.T("analysis.skipStoppedUntil", ("time", ShortTime(until))).TrimStart();
        }
        return AppStrings.T("analysis.skipStoppedDetail", ("name", name), ("continuation", continuation));
    }

    public static string EventTitle(AnalysisEvent e) =>
        string.Join(" · ", new[] { Outcomes.TryGetValue(e.Outcome, out var key) ? AppStrings.T(key) : e.Outcome, e.AutomationName, e.DeviceName }.Where(s => s is not null));

    public static string UnitTitle(string unit) => unit switch
    {
        "celsius" => AppStrings.T("analysis.unitTemp"), "percent" => AppStrings.T("analysis.unitRatio"), "lux" => AppStrings.T("analysis.unitLux"), "on" => AppStrings.T("analysis.devicePower"), _ => AppStrings.T("analysis.unitRecord"),
    };

    public static string ValueLabel(string unit, double v) => unit switch
    {
        "celsius" => v.ToString("0.0", CultureInfo.InvariantCulture) + "°",
        "percent" => v.ToString("0", CultureInfo.InvariantCulture) + "%",
        "lux" => v.ToString("0", CultureInfo.InvariantCulture) + " lx",
        "on" => v >= 0.5 ? AppStrings.T("common.on") : AppStrings.T("common.off"),
        _ => v.ToString("0.0", CultureInfo.InvariantCulture),
    };

    public static int Priority(string label)
    {
        var i = Array.FindIndex(Preferred, p => label == p || label.EndsWith(" " + p, StringComparison.Ordinal));
        return i < 0 ? 4 : i;
    }

    /// <summary>The numeric (not on/off) series, the usual readings first.</summary>
    public static List<AnalysisSeries> NumericSeries(AnalysisData data) =>
        data.Series.Where(s => s.Unit != "on").OrderBy(s => Priority(s.Label)).ThenBy(s => s.Label, StringComparer.Ordinal).ToList();

    /// <summary>What shows before the person chooses: the usual readings, else the first four.</summary>
    public static HashSet<string> DefaultParameters(IReadOnlyList<AnalysisSeries> numeric)
    {
        var preferred = numeric.Where(s => Priority(s.Label) < 4).Select(s => s.Id).ToList();
        return [.. preferred.Count > 0 ? preferred : numeric.Take(4).Select(s => s.Id)];
    }

    public static string JoinIds(IEnumerable<string> ids) => string.Join("\n", ids.Order(StringComparer.Ordinal));

    public static HashSet<string> SplitIds(string text) => [.. text.Split('\n', StringSplitOptions.RemoveEmptyEntries)];

    /// <summary>The y range of a chart: a fixed band for on/off, else the data with 8% (at least 0.5 degrees or 1) of room.</summary>
    public static (double Low, double High) YRange(string unit, IReadOnlyCollection<double> values)
    {
        if (unit == "on") return (-0.1, 1.1);
        var low = values.Count > 0 ? values.Min() : 0;
        var high = values.Count > 0 ? values.Max() : 1;
        var pad = Math.Max((high - low) * 0.08, unit == "celsius" ? 0.5 : 1);
        return (low - pad, high + pad);
    }

    /// <summary>Parses the points' times (dropping unreadable ones) and, above <paramref name="limit"/>, keeps the first, the last and the lowest and highest of each bucket in time order.</summary>
    public static List<PlotPoint> Points(IEnumerable<AnalysisPoint> source, int limit = 360)
    {
        var parsed = source.Select(p => ParseTime(p.Ts) is { } t ? new PlotPoint(t, p.Value) : null).OfType<PlotPoint>().ToList();
        if (parsed.Count <= limit) return parsed;
        var interior = parsed.Count - 2;
        var buckets = (limit - 2) / 2;
        var result = new List<PlotPoint> { parsed[0] };
        for (var b = 0; b < buckets; b++)
        {
            var start = 1 + b * interior / buckets;
            var end = 1 + (b + 1) * interior / buckets;
            if (start >= end) continue;
            int lowest = start, highest = start;
            for (var i = start; i < end; i++)
            {
                if (parsed[i].Value < parsed[lowest].Value) lowest = i;
                if (parsed[i].Value > parsed[highest].Value) highest = i;
            }
            result.Add(parsed[Math.Min(lowest, highest)]);
            if (lowest != highest) result.Add(parsed[Math.Max(lowest, highest)]);
        }
        result.Add(parsed[^1]);
        return result;
    }
}
