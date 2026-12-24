using Yui.Core;
using Yui.Services;
using Device = Yui.Core.Device; // MAUI also has a Device

namespace Yui.Pages;

/// <summary>One device operation (a scene step or an automation action): a device picker, then only the controls that device kind supports. Edits <see cref="ActionDraft"/> in place (ios/Yui/DeviceActionEditor.swift).</summary>
public sealed class ActionEditor : VerticalStackLayout
{
	private static string Existing => AppStrings.T("auto.existingCondition");
	private readonly ActionDraft draft;
	private readonly List<Device> devices;
	private readonly bool isAutomation;

	public ActionEditor(ActionDraft draft, IReadOnlyList<Device> devices, bool isAutomation)
	{
		this.draft = draft;
		this.devices = devices.ToList();
		this.isAutomation = isAutomation;
		Spacing = 12;
		Padding = 16;
		BackgroundColor = Theme.SurfaceRaised;
		Build();
	}

	/// <summary>Rebuilds after the picker that raised the event has closed.</summary>
	private void Rebuild() => Dispatcher.Dispatch(Build);

	private void Build()
	{
		Children.Clear();
		var device = devices.FirstOrDefault(d => d.Id == draft.DeviceId);
		var items = devices.Select(d => $"{d.Room} · {d.Name}").ToList();
		if (device is null) items.Insert(0, Existing);
		var offset = device is null ? 1 : 0;
		Children.Add(Choice(AppStrings.T("auto.triggerDevice"), items, device is null ? 0 : devices.IndexOf(device), i =>
		{
			if (i - offset < 0) return;
			draft.SelectDevice(devices[i - offset]);
			Rebuild();
		}));
		if (device is null)
		{
			Children.Add(Ui.Note(isAutomation ? AppStrings.T("auto.chooseDevice") : AppStrings.T("auto.keepExistingNote")));
			return;
		}
		if (device.IsMomentary) Children.Add(new Label { Text = AppStrings.T("device.actionPress"), TextColor = Theme.Accent });
		else if (device.Kind != "curtain") Children.Add(SwitchRow(AppStrings.T("device.power"), draft.On ?? device.On ?? true, v => draft.On = v));
		if (device.Kind == "light") Children.Add(SliderRow(AppStrings.T("device.brightness"), draft.Brightness ?? device.Brightness ?? 80, 1, v => draft.Brightness = v));
		if (device.Kind == "curtain") AddCurtain(device);
		if (device.Kind == "ac") AddAc(device);
		if (isAutomation) Children.Add(SwitchRow(AppStrings.T("auto.skipConsecutive"), draft.SkipContinuous, v => draft.SkipContinuous = v));
	}

	private void AddCurtain(Device device)
	{
		var close = Theme.Secondary(AppStrings.T("device.actionClose"));
		close.Clicked += (_, _) => { draft.Position = 0; draft.On = false; Rebuild(); };
		var open = Theme.Secondary(AppStrings.T("device.actionOpen"));
		open.Clicked += (_, _) => { draft.Position = 100; draft.On = true; Rebuild(); };
		foreach (var b in new[] { close, open }) b.MinimumHeightRequest = 48;
		Children.Add(new HorizontalStackLayout { Spacing = 8, Children = { close, open } });
		Children.Add(SliderRow(AppStrings.T("device.opening"), draft.Position ?? device.Position ?? 0, 0, v => { draft.Position = v; draft.On = v > 0; }));
	}

	private void AddAc(Device device)
	{
		var mode = ActionOptions.ModeOf(device, draft);
		var modes = ActionOptions.Modes(device).ToList();
		Children.Add(Choice(AppStrings.T("device.operation"), modes.Select(ActionOptions.ModeLabel).ToList(), modes.IndexOf(mode), i => { draft.Mode = modes[i]; Rebuild(); }));

		var temps = ActionOptions.Temps(device, mode);
		if (temps.Count > 0)
		{
			// The server snaps an unlisted target to the nearest listed one, so show that one.
			var current = draft.TargetTemp ?? device.TargetTemp ?? temps[0];
			var nearest = temps.Select((t, i) => (t, i)).MinBy(x => Math.Abs(x.t - current)).i;
			Children.Add(Choice(AppStrings.T("device.targetTemp"), temps.Select(t => $"{t:0}°").ToList(), nearest, i => draft.TargetTemp = temps[i]));
		}
		if (ActionOptions.ShowHumidity(device, mode))
		{
			var choices = ActionOptions.HumidityChoices(mode);
			var current = (int)(draft.TargetHumidity ?? device.TargetHumidity ?? 50);
			Children.Add(Choice(AppStrings.T("device.targetHumidity"), choices.Select(v => v == 0 ? AppStrings.T("device.continuous") : $"{v}%").ToList(), choices.ToList().IndexOf(current), i => draft.TargetHumidity = choices[i]));
		}
		if (ActionOptions.ShowFanSpeed(device, mode))
			Children.Add(Choice(AppStrings.T("device.fanSpeed"), ActionOptions.FanSpeeds.Select(ActionOptions.FanSpeedLabel).ToList(), ActionOptions.FanSpeeds.ToList().IndexOf(draft.FanSpeed ?? device.FanSpeed ?? "auto"), i => draft.FanSpeed = ActionOptions.FanSpeeds[i]));
		if (ActionOptions.ShowFanSwing(device, mode))
			Children.Add(Choice(AppStrings.T("device.windDirection"), ActionOptions.FanSwings.Select(ActionOptions.SwingLabel).ToList(), ActionOptions.FanSwings.ToList().IndexOf(draft.FanSwing ?? device.FanSwing ?? "auto"), i => draft.FanSwing = ActionOptions.FanSwings[i]));
	}

	/// <summary>A labelled picker; <paramref name="chosen"/> gets the picked index (never -1).</summary>
	internal static View Choice(string label, IReadOnlyList<string> items, int selected, Action<int> chosen)
	{
		var picker = new Picker { ItemsSource = items.ToList(), SelectedIndex = selected, MinimumHeightRequest = 48 };
		picker.SelectedIndexChanged += (_, _) => { if (picker.SelectedIndex >= 0) chosen(picker.SelectedIndex); };
		return Theme.Field(label, picker);
	}

	internal static View SwitchRow(string text, bool value, Action<bool> changed)
	{
		var toggle = new Switch { IsToggled = value, VerticalOptions = LayoutOptions.Center };
		toggle.Toggled += (_, e) => changed(e.Value);
		SemanticProperties.SetDescription(toggle, text);
		var row = new Grid { ColumnDefinitions = [new(GridLength.Star), new(GridLength.Auto)], MinimumHeightRequest = 48 };
		row.Add(new Label { Text = text, VerticalOptions = LayoutOptions.Center });
		row.Add(toggle, 1);
		return row;
	}

	private static View SliderRow(string label, double value, double min, Action<double> changed)
	{
		var shown = new Label { TextColor = Theme.Accent, FontSize = 13 };
		var slider = new Slider { Maximum = 100, Minimum = min, MinimumHeightRequest = 48, MinimumTrackColor = Theme.Accent, ThumbColor = Theme.Accent };
		slider.Value = Math.Clamp(value, min, 100);
		shown.Text = $"{(int)slider.Value}%";
		SemanticProperties.SetDescription(slider, label);
		slider.ValueChanged += (_, e) =>
		{
			var v = Math.Round(e.NewValue);
			shown.Text = $"{(int)v}%";
			changed(v);
		};
		var head = new Grid { ColumnDefinitions = [new(GridLength.Star), new(GridLength.Auto)] };
		head.Add(new Label { Text = label, FontSize = 13 });
		head.Add(shown, 1);
		return new VerticalStackLayout { Spacing = 2, Children = { head, slider } };
	}
}
