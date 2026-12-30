using Microsoft.Maui.Graphics;
using Yui.Core;
using Yui.Services;

namespace Yui.Pages;

/// <summary>The 分析 tab: sensor readings and on/off as line charts, and the automation events with their reasons (ios/Yui/AnalysisView.swift).</summary>
public sealed class AnalysisPage : ContentPage
{
	// The server keeps 14 days (ANALYSIS_RETENTION_MS), so 14 is the longest range that is honest.
	private static (int Days, string Label)[] Ranges => [(1, AppStrings.T("analysis.range24h")), (7, AppStrings.T("analysis.range7d")), (14, AppStrings.T("analysis.range14d"))];
	private static readonly Color[] Palette = [Theme.Accent, Color.FromArgb("#4FC3B5"), Color.FromArgb("#7FB7E6"), Color.FromArgb("#E07A9B"), Color.FromArgb("#C9A0E8"), Color.FromArgb("#E8D36B"), Color.FromArgb("#E8895A")];
	private const int PageSize = 100;

	private readonly Button[] rangeButtons;
	private readonly Button reload = Theme.Secondary(AppStrings.T("common.reload"));
	private readonly ActivityIndicator progress = new() { IsVisible = false };
	private readonly Label status = new() { FontSize = 13, TextColor = Theme.Danger };
	private readonly VerticalStackLayout selectionHost = new() { Spacing = 8 };
	private readonly VerticalStackLayout chartsHost = new() { Spacing = 12 };
	private readonly VerticalStackLayout eventsHost = new() { Spacing = 8 };
	private readonly RefreshView refresh;

	private static readonly TimeSpan CacheFor = TimeSpan.FromSeconds(60);
	private sealed record Fetched(AnalysisData Data, Dictionary<string, List<PlotPoint>> Plot);

	private readonly LoadGuard guard = new();
	private readonly ExpiringCache<int, Fetched> cache = new(CacheFor);
	private AnalysisData? data;
	private Dictionary<string, List<PlotPoint>> plot = [];
	private HashSet<string> parameters = [], automations = [], devices = [];
	private bool selectionFetched;
	private int shownEvents = PageSize;
	private int days = Preferences.Get("analysis.rangeDays", 1);

	public AnalysisPage()
	{
		Title = AppStrings.T("tabs.analysis");
		if (!Ranges.Any(r => r.Days == days)) days = 1;
		reload.MinimumHeightRequest = 48;
		reload.Clicked += async (_, _) => await Load(force: true);
		rangeButtons = Ranges.Select(r =>
		{
			var b = new Button { Text = r.Label, MinimumHeightRequest = 48, HorizontalOptions = LayoutOptions.Fill, BorderWidth = 1.5 };
			b.Clicked += async (_, _) =>
			{
				days = r.Days;
				Preferences.Set("analysis.rangeDays", days);
				await Load();
			};
			return b;
		}).ToArray();
		var ranges = new Grid { ColumnSpacing = 8 };
		for (var i = 0; i < rangeButtons.Length; i++)
		{
			ranges.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
			ranges.Add(rangeButtons[i], i);
		}
		var body = new VerticalStackLayout { Spacing = 14, Padding = 16 };
		body.Children.Add(Ui.Title(AppStrings.T("analysis.title")));
		body.Children.Add(Ui.Note(AppStrings.T("analysis.subtitle")));
		body.Children.Add(ranges);
		body.Children.Add(new HorizontalStackLayout { Spacing = 8, Children = { reload, progress } });
		body.Children.Add(status);
		foreach (var host in new View[] { selectionHost, chartsHost, eventsHost }) body.Children.Add(host);
		refresh = new RefreshView { Content = new ScrollView { Content = body } };
		refresh.Refreshing += async (_, _) =>
		{
			await Load(force: true);
			refresh.IsRefreshing = false;
		};
		Content = refresh;
		StyleRanges();
	}

	protected override async void OnAppearing()
	{
		base.OnAppearing();
		await Load();
	}

	private void StyleRanges()
	{
		for (var i = 0; i < Ranges.Length; i++)
		{
			var on = Ranges[i].Days == days;
			rangeButtons[i].BackgroundColor = on ? Theme.Accent : Colors.Transparent;
			rangeButtons[i].TextColor = on ? Theme.OnAccent : Theme.Accent;
			rangeButtons[i].BorderColor = Theme.Accent;
		}
	}

	private void Busy(bool on)
	{
		progress.IsRunning = progress.IsVisible = on;
		reload.IsEnabled = !on;
	}

	/// <summary>The previous range stays on screen while the new one loads. A range read less than 60 s ago is shown from the cache; the reload button and pull-to-refresh always ask the server.</summary>
	private async Task Load(bool force = false)
	{
		StyleRanges();
		var range = days;
		if (!force && cache.TryGet(range, out var hit))
		{
			guard.Cancel();
			Busy(false);
			Show(hit);
			return;
		}
		Busy(true);
		status.Text = "";
		try
		{
			await guard.RunAsync(async ct =>
			{
				var d = await Account.Current.Api.AnalysisAsync(range, ct);
				return new Fetched(d, await Task.Run(() => PlotOf(d), ct)); // timestamps are parsed off the UI thread
			}, loaded =>
			{
				cache.Put(range, loaded);
				Show(loaded);
			});
		}
		catch (YuiApiException e) when (e.Status == 401 && e.Code != "time_off") { Ui.Restart(); }
		catch (Exception e) when (e is YuiApiException or Kitepon.LoginBilling.LoginBillingException or HttpRequestException or OperationCanceledException) { status.Text = Ui.Describe(e); }
		finally { if (!guard.Loading) Busy(false); }
	}

	private static Dictionary<string, List<PlotPoint>> PlotOf(AnalysisData d) => d.Series.ToDictionary(s => s.Id, s => AnalysisView.Points(s.Points, 120));

	private void Show(Fetched loaded)
	{
		data = loaded.Data;
		plot = loaded.Plot;
		Prepare(loaded.Data);
		RenderAll();
	}

	private void Prepare(AnalysisData d)
	{
		var numeric = AnalysisView.NumericSeries(d);
		if (!selectionFetched)
		{
			parameters = AnalysisView.SplitIds(Preferences.Get("analysis.parameters", ""));
			automations = AnalysisView.SplitIds(Preferences.Get("analysis.automations", ""));
			devices = AnalysisView.SplitIds(Preferences.Get("analysis.devices", ""));
			selectionFetched = true;
		}
		parameters.IntersectWith(numeric.Select(s => s.Id));
		if (!Preferences.Get("analysis.hasSelection", false)) parameters = AnalysisView.DefaultParameters(numeric);
		devices.IntersectWith(d.Devices.Select(x => x.Id));
		automations.IntersectWith(d.Automations.Select(x => x.Id));
		shownEvents = PageSize;
	}

	private void RenderAll()
	{
		selectionHost.Children.Clear();
		eventsHost.Children.Clear();
		if (data is { } d)
		{
			selectionHost.Children.Add(Section(AppStrings.T("analysis.parameters"), AnalysisView.NumericSeries(d).Select(s => (s.Id, s.Label)), AppStrings.T("analysis.noValues"), parameters, "analysis.parameters", true));
			selectionHost.Children.Add(Section(AppStrings.T("auto.title"), d.Automations.Select(a => (a.Id, a.Name)), AppStrings.T("analysis.noneYet"), automations, "analysis.automations", false));
			selectionHost.Children.Add(Section(AppStrings.T("analysis.devicePower"), d.Devices.Select(x => (x.Id, x.Name)), AppStrings.T("analysis.noneYet"), devices, "analysis.devices", false));
			RenderEvents(d);
		}
		RenderCharts();
	}

	private View Section(string title, IEnumerable<(string Id, string Label)> items, string empty, HashSet<string> selected, string key, bool marksSelection)
	{
		var list = new VerticalStackLayout { Spacing = 0 };
		list.Children.Add(new Label { Text = title, FontSize = 13, TextColor = Theme.Muted });
		var any = false;
		foreach (var (id, label) in items)
		{
			any = true;
			var box = new CheckBox { IsChecked = selected.Contains(id), Color = Theme.Accent, VerticalOptions = LayoutOptions.Center, MinimumWidthRequest = 48, MinimumHeightRequest = 48 };
			SemanticProperties.SetDescription(box, $"{title}: {label}");
			box.CheckedChanged += (_, e) =>
			{
				if (e.Value) selected.Add(id); else selected.Remove(id);
				Preferences.Set(key, AnalysisView.JoinIds(selected));
				if (marksSelection) Preferences.Set("analysis.hasSelection", true);
				RenderCharts();
			};
			var text = new Label { Text = label, VerticalOptions = LayoutOptions.Center };
			var tap = new TapGestureRecognizer();
			tap.Tapped += (_, _) => box.IsChecked = !box.IsChecked;
			text.GestureRecognizers.Add(tap);
			list.Children.Add(new HorizontalStackLayout { Spacing = 4, MinimumHeightRequest = 48, Children = { box, text } });
		}
		if (!any) list.Children.Add(Ui.Note(empty));
		return list;
	}

	private void RenderCharts()
	{
		chartsHost.Children.Clear();
		if (data is not { } d || AnalysisView.ParseTime(d.From) is not { } from || AnalysisView.ParseTime(d.To) is not { } to || from >= to) return;
		var selected = d.Series.Where(s => s.Unit == "on" ? devices.Contains(s.DeviceId) : parameters.Contains(s.Id)).ToList();
		if (selected.Count == 0)
		{
			chartsHost.Children.Add(Ui.Note(AppStrings.T("analysis.selectItems")));
			return;
		}
		var overlays = d.Events.Where(e => e.AutomationId is { } a && automations.Contains(a) && e.Outcome is "sent" or "failed" or "unknown")
			.Select(e => (Time: AnalysisView.ParseTime(e.Ts), Failed: e.Outcome != "sent")).Where(e => e.Time is not null).Select(e => (e.Time!.Value, e.Failed)).ToList();
		foreach (var unit in AnalysisView.Units)
		{
			var grouped = selected.Where(s => s.Unit == unit).ToList();
			if (grouped.Count > 0) chartsHost.Children.Add(ChartCard(unit, grouped, overlays, from, to));
		}
	}

	private View ChartCard(string unit, List<AnalysisSeries> series, List<(DateTimeOffset Time, bool Failed)> overlays, DateTimeOffset from, DateTimeOffset to)
	{
		var lines = series.Select((s, i) => (Points: plot.GetValueOrDefault(s.Id) ?? [], Color: Palette[i % Palette.Length])).ToList();
		var card = new VerticalStackLayout { Spacing = 10 };
		var head = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) } };
		head.Add(new Label { Text = AnalysisView.UnitTitle(unit), FontSize = 17, FontAttributes = FontAttributes.Bold }, 0);
		if (lines[0].Points.Count > 0)
			head.Add(new Label { Text = AnalysisView.ValueLabel(unit, lines[0].Points[^1].Value), FontSize = 19, TextColor = lines[0].Color }, 1);
		card.Children.Add(head);
		if (lines.All(l => l.Points.Count == 0))
			card.Children.Add(Ui.Note(AppStrings.T("analysis.noData")));
		else
		{
			var view = new GraphicsView { HeightRequest = 220, Drawable = new ChartDrawable(unit, lines.Select(l => (l.Points, l.Color)).ToList(), overlays, from, to) };
			SemanticProperties.SetDescription(view, AppStrings.T("analysis.chartA11y", ("unit", AnalysisView.UnitTitle(unit))) + " " + AppStrings.ListJoin(series.Select((s, i) => lines[i].Points.Count > 0 ? AppStrings.T("analysis.seriesLatest", ("label", s.Label), ("value", AnalysisView.ValueLabel(unit, lines[i].Points[^1].Value))) : AppStrings.T("analysis.seriesEmpty", ("label", s.Label)))));
			card.Children.Add(view);
		}
		for (var i = 0; i < series.Count; i++)
		{
			var row = new Grid { ColumnSpacing = 8, ColumnDefinitions = { new ColumnDefinition(20), new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) } };
			row.Add(new BoxView { Color = lines[i].Color, HeightRequest = 4, WidthRequest = 16, CornerRadius = 2, VerticalOptions = LayoutOptions.Center }, 0);
			row.Add(new Label { Text = series[i].Label, FontSize = 12 }, 1);
			if (lines[i].Points.Count > 0) row.Add(new Label { Text = AnalysisView.ValueLabel(unit, lines[i].Points[^1].Value), FontSize = 12, TextColor = Theme.Muted }, 2);
			card.Children.Add(row);
		}
		return Theme.Card(card);
	}

	private void RenderEvents(AnalysisData d)
	{
		eventsHost.Children.Clear();
		eventsHost.Children.Add(Ui.Title($"{AppStrings.T("analysis.eventLog")} ({AppStrings.T("common.countItems", ("count", d.Events.Count))})"));
		if (d.Events.Count == 0) eventsHost.Children.Add(Ui.Note(AppStrings.T("analysis.noEvents")));
		foreach (var e in d.Events.Take(shownEvents))
		{
			var sent = e.Outcome == "sent";
			var text = new VerticalStackLayout { Spacing = 2 };
			if (AnalysisView.ParseTime(e.Ts) is { } t) text.Children.Add(new Label { Text = AppStrings.DayTime(t, "H:mm:ss"), FontSize = 11, TextColor = Theme.Muted });
			text.Children.Add(new Label { Text = AnalysisView.EventTitle(e), FontSize = 14, FontAttributes = FontAttributes.Bold });
			if (AnalysisView.ReasonText(e) is { Length: > 0 } reason) text.Children.Add(Ui.Note(reason));
			var row = new Grid { ColumnSpacing = 10, ColumnDefinitions = { new ColumnDefinition(24), new ColumnDefinition(GridLength.Star) } };
			row.Add(new Label { Text = sent ? "✓" : "!", FontAttributes = FontAttributes.Bold, TextColor = sent ? Color.FromArgb("#4FC3B5") : Theme.Danger, VerticalOptions = LayoutOptions.Start }, 0);
			row.Add(text, 1);
			eventsHost.Children.Add(Theme.Card(row));
		}
		if (d.Events.Count > shownEvents)
		{
			var more = Theme.Secondary(AppStrings.T("analysis.showMore", ("count", d.Events.Count - shownEvents)));
			more.MinimumHeightRequest = 48;
			more.Clicked += (_, _) =>
			{
				shownEvents += PageSize;
				RenderEvents(d);
			};
			eventsHost.Children.Add(more);
		}
	}

	/// <summary>Line chart with a labelled y axis, three time labels and a vertical rule per automation event.</summary>
	private sealed class ChartDrawable(string unit, List<(List<PlotPoint> Points, Color Color)> lines, List<(DateTimeOffset Time, bool Failed)> overlays, DateTimeOffset from, DateTimeOffset to) : IDrawable
	{
		private const float Left = 48, Right = 8, Top = 8, Bottom = 22;

		public void Draw(ICanvas canvas, RectF dirty)
		{
			var area = new RectF(Left, Top, dirty.Width - Left - Right, dirty.Height - Top - Bottom);
			var span = (to - from).TotalSeconds;
			var (lo, hi) = AnalysisView.YRange(unit, lines.SelectMany(l => l.Points.Select(p => p.Value)).ToList());
			float X(DateTimeOffset t) => area.Left + (float)((t - from).TotalSeconds / span) * area.Width;
			float Y(double v) => area.Bottom - (float)((v - lo) / (hi - lo)) * area.Height;

			canvas.FontColor = Theme.Muted;
			canvas.FontSize = 10;
			canvas.StrokeSize = 1;
			foreach (var v in unit == "on" ? new[] { 0.0, 1.0 } : [lo, (lo + hi) / 2, hi])
			{
				canvas.StrokeColor = Theme.Border;
				canvas.DrawLine(area.Left, Y(v), area.Right, Y(v));
				canvas.DrawString(AnalysisView.ValueLabel(unit, v), 0, Y(v) - 8, Left - 4, 16, HorizontalAlignment.Right, VerticalAlignment.Center);
			}
			var format = span <= 36 * 3600 ? "H:mm" : "M/d H:mm";
			for (var i = 0; i < 3; i++)
			{
				var t = from.AddSeconds(span * i / 2).ToLocalTime().ToString(format, System.Globalization.CultureInfo.InvariantCulture);
				var x = area.Left + area.Width * i / 2;
				canvas.DrawString(t, i == 0 ? x : i == 1 ? x - 30 : x - 60, area.Bottom + 4, 60, 16, i == 0 ? HorizontalAlignment.Left : i == 1 ? HorizontalAlignment.Center : HorizontalAlignment.Right, VerticalAlignment.Center);
			}

			canvas.SaveState();
			canvas.ClipRectangle(area.Left - 2, area.Top - 2, area.Width + 4, area.Height + 4);
			foreach (var (time, failed) in overlays)
			{
				if (time < from || time > to) continue;
				canvas.StrokeColor = failed ? Theme.Danger : Theme.Accent.WithAlpha(0.4f);
				canvas.StrokeDashPattern = failed ? [3, 3] : null;
				canvas.DrawLine(X(time), area.Top, X(time), area.Bottom);
			}
			canvas.StrokeDashPattern = null;
			canvas.StrokeLineCap = LineCap.Round;
			canvas.StrokeLineJoin = LineJoin.Round;
			foreach (var (points, color) in lines)
			{
				if (points.Count == 0) continue;
				canvas.StrokeColor = color;
				canvas.StrokeSize = unit == "on" ? 1.8f : 2.4f;
				if (points.Count == 1)
				{
					canvas.FillColor = color;
					canvas.FillCircle(X(points[0].Time), Y(points[0].Value), 3);
					continue;
				}
				var path = new PathF(X(points[0].Time), Y(points[0].Value));
				for (var i = 1; i < points.Count; i++)
				{
					if (unit == "on") path.LineTo(X(points[i].Time), Y(points[i - 1].Value)); // step: hold the value until the next point
					path.LineTo(X(points[i].Time), Y(points[i].Value));
				}
				canvas.DrawPath(path);
			}
			canvas.RestoreState();
		}
	}
}
