using Yui.Core;
using Yui.Services;
using Device = Yui.Core.Device; // MAUI also has a Device

namespace Yui.Pages;

/// <summary>Creates or edits an automation: trigger (time, device, sensor, scene), device actions and the stop-on-match switch (ios/Yui/AutomationEditorView.swift). <paramref name="home"/> is read when not given.</summary>
public sealed class AutomationEditorPage : ContentPage
{
	private static readonly string[] Weekdays = ["日", "月", "火", "水", "木", "金", "土"];
	private readonly HomeAutomation? automation;
	private readonly AutomationDraft draft;
	private readonly VerticalStackLayout triggerBox = new() { Spacing = 12 };
	private readonly VerticalStackLayout actionsBox = new() { Spacing = 12 };
	private HomeSnapshot? home;
	private IReadOnlyList<Device> live = [];
	private IReadOnlyList<Device> sensors = [];
	private IReadOnlyList<HomeScene> scenes = [];
	private Button add = null!;

	public AutomationEditorPage(HomeAutomation? automation, HomeSnapshot? home = null)
	{
		this.automation = automation;
		this.home = home;
		draft = AutomationDraft.From(automation);
		Title = automation is null ? "自動化を作る" : "自動化を編集";
		if (home is not null) Build();
	}

	protected override async void OnAppearing()
	{
		base.OnAppearing();
		if (home is not null) return;
		await Ui.RunAsync(this, async () =>
		{
			home = await Account.Current.Home.RefreshAsync();
			Build();
		});
	}

	private IReadOnlyList<Device> TriggerDevices => live.Where(d => d.Kind != "sensor").ToList();

	private void Build()
	{
		live = home!.LiveDevices;
		sensors = AutomationDraft.Sensors(live);
		scenes = home.Scenes;
		var name = new Entry { Text = draft.Name, Placeholder = "例：暑い日は冷房" };
		name.TextChanged += (_, e) => draft.Name = e.NewTextValue ?? "";
		add = Theme.Secondary("機器を足す");
		add.MinimumHeightRequest = 48;
		add.Clicked += (_, _) =>
		{
			if (draft.ActionDevices(live) is [var first, ..]) draft.Actions.Add(ActionDraft.ForDevice(first));
			BuildActions();
		};
		var progress = new ActivityIndicator { IsVisible = false };
		var status = new Label { TextColor = Theme.Danger, FontSize = 13 };
		var save = new Button { Text = "オートメーションを保存", MinimumHeightRequest = 48 };
		save.Clicked += async (_, _) =>
		{
			status.Text = draft.Validate(live, scenes);
			if (status.Text is { Length: > 0 }) return;
			await Ui.RunInlineAsync(save, progress, status, async () =>
			{
				await Account.Current.Api.SaveAutomationAsync(automation?.Id, draft.ToBody());
				await Navigation.PopAsync();
			}, restartOnGone: true);
		};

		var body = new VerticalStackLayout { Spacing = 12, Padding = 16 };
		body.Children.Add(Theme.Field("名前", name));
		body.Children.Add(ActionEditor.SwitchRow("有効にする", draft.Enabled, v => draft.Enabled = v));
		body.Children.Add(Ui.Title("開始する条件"));
		body.Children.Add(triggerBox);
		body.Children.Add(Ui.Title("動かす機器"));
		body.Children.Add(actionsBox);
		body.Children.Add(add);
		body.Children.Add(ActionEditor.SwitchRow("条件成立で下の判定を打ち切る", draft.StopOnMatch, v => draft.StopOnMatch = v));
		body.Children.Add(progress);
		body.Children.Add(status);
		body.Children.Add(save);
		if (automation is not null)
		{
			var remove = Theme.Destructive("このオートメーションを削除");
			remove.MinimumHeightRequest = 48;
			remove.Clicked += async (_, _) =>
			{
				if (!await DisplayAlertAsync("オートメーションを削除しますか", automation.Name, "削除", "やめる")) return;
				await Ui.RunInlineAsync(remove, progress, status, async () =>
				{
					await Account.Current.Api.RemoveAutomationAsync(automation.Id);
					await Navigation.PopAsync();
				}, restartOnGone: true);
			};
			body.Children.Add(remove);
		}
		BuildTrigger();
		BuildActions();
		Content = new ScrollView { Content = body };
	}

	private void BuildActions()
	{
		var allowed = draft.ActionDevices(live);
		add.IsEnabled = allowed.Count > 0;
		actionsBox.Children.Clear();
		foreach (var action in draft.Actions)
		{
			var remove = Theme.Destructive("操作を削除");
			remove.MinimumHeightRequest = 48;
			remove.Clicked += (_, _) => { draft.Actions.Remove(action); BuildActions(); };
			actionsBox.Children.Add(new VerticalStackLayout { Spacing = 6, Children = { remove, new ActionEditor(action, allowed, true) } });
		}
	}

	/// <summary>Rebuilds the trigger fields (and the action list, which a "between" trigger narrows) after a picker has closed.</summary>
	private void Refresh() => Dispatcher.Dispatch(() => { BuildTrigger(); BuildActions(); });

	private void BuildTrigger()
	{
		var t = draft.Trigger;
		triggerBox.Children.Clear();
		triggerBox.Children.Add(Segmented([("time", "時刻"), ("device", "機器"), ("sensor", "センサー"), ("scene", "場面")], t.Type, type =>
		{
			t.Type = type;
			if (type == "device" && TriggerDevices.All(d => d.Id != t.DeviceId)) t.DeviceId = TriggerDevices.FirstOrDefault()?.Id ?? "";
			if (type == "sensor" && sensors.All(d => d.Id != t.DeviceId)) t.DeviceId = sensors.FirstOrDefault()?.Id ?? "";
			if (type == "scene" && scenes.All(s => s.Id != t.SceneId)) t.SceneId = scenes.FirstOrDefault()?.Id ?? "";
			FixMetric();
			Refresh();
		}));
		switch (t.Type)
		{
			case "time": AddTime(t); break;
			case "device":
				triggerBox.Children.Add(IdChoice("機器", TriggerDevices.Select(d => (d.Id, $"{d.Room} · {d.Name}")).ToList(), t.DeviceId, id => t.DeviceId = id));
				triggerBox.Children.Add(ActionEditor.SwitchRow("入ったとき", t.DeviceOn, v => t.DeviceOn = v));
				break;
			case "scene":
				triggerBox.Children.Add(IdChoice("場面", scenes.Select(s => (s.Id, s.Name)).ToList(), t.SceneId, id => t.SceneId = id));
				break;
			default: AddSensor(t); break;
		}
	}

	private void FixMetric()
	{
		var metrics = AutomationRules.SensorMetrics(sensors.FirstOrDefault(d => d.Id == draft.Trigger.DeviceId));
		if (!metrics.Contains(draft.Trigger.Metric)) draft.Trigger.Metric = metrics[0];
	}

	private void AddTime(TriggerDraft t)
	{
		var repeats = new[] { "daily", "interval", "weekly" };
		triggerBox.Children.Add(ActionEditor.Choice("繰り返し", ["毎日", "何時間おき", "曜日"], Array.IndexOf(repeats, t.Repeat), i => { t.Repeat = repeats[i]; Refresh(); }));
		if (t.Repeat == "interval")
		{
			triggerBox.Children.Add(ActionEditor.Choice("間隔", Enumerable.Range(1, 24).Select(h => $"{h} 時間おき").ToList(), t.EveryHours - 1, i => t.EveryHours = i + 1));
			return;
		}
		var time = new TimePicker { Time = new TimeSpan(t.Hour, t.Minute, 0), MinimumHeightRequest = 48 };
		time.PropertyChanged += (_, e) =>
		{
			if (e.PropertyName != nameof(TimePicker.Time) || time.Time is not { } value) return;
			t.Hour = value.Hours;
			t.Minute = value.Minutes;
		};
		triggerBox.Children.Add(Theme.Field("時刻", time));
		if (t.Repeat != "weekly") return;
		var days = new FlexLayout { Wrap = Microsoft.Maui.Layouts.FlexWrap.Wrap };
		for (var day = 0; day < 7; day++)
		{
			var d = day;
			var button = new Button { Text = Weekdays[d], WidthRequest = 48, HeightRequest = 48, Padding = 0, Margin = new Thickness(0, 0, 6, 6) };
			void Paint()
			{
				var on = t.Days.Contains(d);
				button.BackgroundColor = on ? Theme.Accent : Theme.Surface;
				button.TextColor = on ? Theme.OnAccent : Theme.Muted;
				SemanticProperties.SetDescription(button, Weekdays[d] + "曜日" + (on ? "（選択中）" : ""));
			}
			button.Clicked += (_, _) => { if (!t.Days.Remove(d)) t.Days.Add(d); Paint(); };
			Paint();
			days.Children.Add(button);
		}
		triggerBox.Children.Add(Theme.Field("曜日", days));
	}

	private void AddSensor(TriggerDraft t)
	{
		triggerBox.Children.Add(IdChoice("センサー", sensors.Select(d => (d.Id, $"{d.Room} · {d.Name}")).ToList(), t.DeviceId, id => { t.DeviceId = id; FixMetric(); Refresh(); }));
		var metrics = AutomationRules.SensorMetrics(sensors.FirstOrDefault(d => d.Id == t.DeviceId));
		triggerBox.Children.Add(ActionEditor.Choice("値", metrics.Select(AutomationRules.MetricLabel).ToList(), metrics.IndexOf(t.Metric), i => { t.Metric = metrics[i]; Refresh(); }));
		var ops = new[] { "gte", "lte", "between" };
		triggerBox.Children.Add(ActionEditor.Choice("条件", ["以上", "以下", "範囲内"], Array.IndexOf(ops, t.Op), i => { t.Op = ops[i]; Refresh(); }));
		triggerBox.Children.Add(NumberEntry(t.Op == "between" ? "下限" : "しきい値", t.ValueText, v => t.ValueText = v));
		if (t.Op == "between")
		{
			triggerBox.Children.Add(NumberEntry("上限", t.ValueMaxText, v => t.ValueMaxText = v));
			triggerBox.Children.Add(Ui.Note("範囲条件は、現在の設定を読み返せる機器だけを操作します。"));
		}
		var unit = AutomationRules.MetricUnit(t.Metric);
		triggerBox.Children.Add(NumberEntry(unit.Length > 0 ? $"戻り幅（{unit}）" : "戻り幅", t.HysteresisText, v => t.HysteresisText = v));
		triggerBox.Children.Add(Ui.Note("0〜100、小数点第一位まで。0で無効です。"));
		triggerBox.Children.Add(Ui.Note(t.Op == "between"
			? "成立したあとは、下限と上限を戻り幅のぶん広げた範囲から外れるまで条件を保ちます。"
			: "成立したあとは、境目から戻り幅を超えて戻るまで条件を保ちます。"));
	}

	private static View NumberEntry(string label, string value, Action<string> changed)
	{
		var entry = new Entry { Text = value, Keyboard = Keyboard.Numeric, MinimumHeightRequest = 48 };
		entry.TextChanged += (_, e) => changed(e.NewTextValue ?? "");
		return Theme.Field(label, entry);
	}

	private static View IdChoice(string label, IReadOnlyList<(string Id, string Text)> items, string current, Action<string> chosen) =>
		ActionEditor.Choice(label, items.Select(i => i.Text).ToList(), items.ToList().FindIndex(i => i.Id == current), i => chosen(items[i].Id));

	/// <summary>Equal-width choice buttons; the chosen one is amber.</summary>
	private static View Segmented(IReadOnlyList<(string Id, string Text)> items, string current, Action<string> chosen)
	{
		var row = new Grid { ColumnSpacing = 6 };
		for (var i = 0; i < items.Count; i++)
		{
			var (id, text) = items[i];
			var on = id == current;
			var button = new Button
			{
				Text = text, MinimumHeightRequest = 48, Padding = 0, FontSize = 13,
				BackgroundColor = on ? Theme.Accent : Theme.SurfaceRaised, TextColor = on ? Theme.OnAccent : Theme.Muted,
			};
			SemanticProperties.SetDescription(button, text + (on ? "（選択中）" : ""));
			button.Clicked += (_, _) => chosen(id);
			row.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
			row.Add(button, i);
		}
		return Theme.Field("種類", row);
	}
}
