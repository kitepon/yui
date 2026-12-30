using Xunit;
using Yui.Core;

public class AnalysisViewTests
{
    private static AnalysisEvent Ev(string? reason, string? detail = null, string ts = "2026-10-11T12:00:00.000Z") => new("e", ts, Reason: reason, Detail: detail, Outcome: "skipped");

    [Fact]
    public void ParseTimeReadsIsoAndRejectsGarbage()
    {
        Assert.Equal(DateTimeOffset.Parse("2026-10-11T12:00:00.250Z"), AnalysisView.ParseTime("2026-10-11T12:00:00.250Z"));
        Assert.Equal(DateTimeOffset.Parse("2026-10-11T12:00:00Z"), AnalysisView.ParseTime("2026-10-11T12:00:00"));
        Assert.Null(AnalysisView.ParseTime("x"));
        Assert.Null(AnalysisView.ParseTime(null));
    }

    [Fact]
    public void ReasonTextNamesKnownReasonsAndKeepsUnknownOnes()
    {
        Assert.Equal("連続では動かさない", AnalysisView.ReasonText(Ev("skip_continuous")));
        Assert.Equal("new_reason", AnalysisView.ReasonText(Ev("new_reason")));
        Assert.Equal("detail only", AnalysisView.ReasonText(Ev(null, "detail only")));
        Assert.Null(AnalysisView.ReasonText(Ev(null)));
    }

    [Fact]
    public void StoppedByReadsTheDetailJson()
    {
        const string head = "夜間 が下の判定を打ち切った（条件は満たしていた";
        Assert.Equal(head + "）", AnalysisView.ReasonText(Ev("stopped_by", "{\"by\":\"a1\",\"name\":\"夜間\"}")));
        Assert.Equal(head + "）", AnalysisView.ReasonText(Ev("stopped_by", "{\"by\":\"a1\",\"name\":\"夜間\",\"until\":\"2026-10-11T12:00:30.000Z\"}")));
        var longer = AnalysisView.ReasonText(Ev("stopped_by", "{\"by\":\"a1\",\"name\":\"夜間\",\"until\":\"2026-10-11T13:00:00.000Z\"}"))!;
        Assert.StartsWith(head + "。", longer);
        Assert.EndsWith(" まで）", longer);
        Assert.Equal("打ち切りの継続時刻を読み取れません", AnalysisView.ReasonText(Ev("stopped_by", "{\"by\":\"a1\",\"name\":\"夜間\",\"until\":\"bad\"}")));
        foreach (var bad in new[] { null, "not json", "{\"by\":\"a1\"}", "[]", "{\"by\":1,\"name\":\"x\"}" })
            Assert.Equal("打ち切りの詳細を読み取れません", AnalysisView.ReasonText(Ev("stopped_by", bad)));
    }

    [Fact]
    public void PointsKeepEverythingUnderTheLimit_AndDropBadTimes()
    {
        var src = new List<AnalysisPoint> { new("2026-10-11T00:00:00Z", 1), new("bad", 2), new("2026-10-11T00:01:00Z", 3) };
        Assert.Equal([1.0, 3.0], AnalysisView.Points(src, 10).Select(p => p.Value));
    }

    [Fact]
    public void PointsReduceToTheLimitKeepingEndsAndExtremes()
    {
        var t0 = DateTimeOffset.Parse("2026-10-11T00:00:00Z");
        var src = Enumerable.Range(0, 1000).Select(i => new AnalysisPoint(t0.AddMinutes(i).ToString("O"), i == 500 ? 999 : i == 501 ? -999 : i % 7)).ToList();
        var r = AnalysisView.Points(src, 120);
        Assert.InRange(r.Count, 3, 120);
        Assert.Equal(t0, r[0].Time);
        Assert.Equal(t0.AddMinutes(999), r[^1].Time);
        Assert.Contains(r, p => p.Value == 999);
        Assert.Contains(r, p => p.Value == -999);
        Assert.Equal(r.OrderBy(p => p.Time).ToList(), r);
    }

    [Fact]
    public void LabelsAndDefaults()
    {
        Assert.Equal("送った · 夜間 · エアコン", AnalysisView.EventTitle(new("e", "t", AutomationName: "夜間", DeviceName: "エアコン", Outcome: "sent")));
        Assert.Equal(AppStrings.T("analysis.outcomeUnknown"), AnalysisView.EventTitle(new("e", "t", Outcome: "unknown")));
        Assert.Equal("21.5°", AnalysisView.ValueLabel("celsius", 21.54));
        Assert.Equal("入", AnalysisView.ValueLabel("on", 1));
        Assert.Equal(0, AnalysisView.Priority("室温"));
        Assert.Equal(2, AnalysisView.Priority("居間 湿度"));
        Assert.Equal(4, AnalysisView.Priority("照度"));
        var s = new List<AnalysisSeries> { new("1", "d", "lux", "照度", "lux", []), new("2", "d", "t", "居間 室温", "celsius", []) };
        Assert.Equal(["2"], AnalysisView.DefaultParameters(AnalysisView.NumericSeries(new("", "", s, [], [], []))));
        Assert.Equal(["b", "a"], AnalysisView.SplitIds(AnalysisView.JoinIds(["b", "a"])).Order(StringComparer.Ordinal).Reverse());
        Assert.Equal((-0.1, 1.1), AnalysisView.YRange("on", []));
        Assert.Equal((19.5, 22.5), AnalysisView.YRange("celsius", [20, 22]) is var (l, h) ? (Math.Round(l, 3), Math.Round(h, 3)) : default);
    }
}
