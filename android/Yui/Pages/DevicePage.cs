using Yui.Core;
using Yui.Services;
using Device = Yui.Core.Device; // MAUI also has a Device

namespace Yui.Pages;

/// <summary>One device: its live state and controls (ios/Yui/DeviceDetailView.swift), plus its name and room. Every control answer is a fresh home, which redraws the page.</summary>
public sealed class DevicePage : ContentPage
{
	private readonly string deviceId;
	private readonly VerticalStackLayout body = new() { Spacing = 20, Padding = 16 };
	private HomeSnapshot? home;
	// Drafts live outside Render so a redraw after a control keeps what is typed; null until the first load fills them.
	private string? draftName;
	private string? draftRoom;

	public DevicePage(string deviceId)
	{
		this.deviceId = deviceId;
		Title = AppStrings.T("device.title");
		Content = new ScrollView { Content = body };
	}

	protected override async void OnAppearing()
	{
		base.OnAppearing();
		await Ui.RunAsync(this, async () => Apply(await Account.Current.Home.RefreshAsync()));
	}

	private void Apply(HomeSnapshot snapshot)
	{
		home = snapshot;
		Render();
	}

	private void Render()
	{
		body.Children.Clear();
		var device = home?.Devices.FirstOrDefault(d => d.Id == deviceId);
		if (device is null)
		{
			body.Children.Add(Ui.Note(AppStrings.T("device.notFound")));
			return;
		}
		draftName ??= device.Name;
		draftRoom ??= device.Room;
		Title = device.Name;
		body.Children.Add(Header(device));
		switch (device.Kind)
		{
			case "sensor": body.Children.Add(Measurements(device)); break;
			case "ac": AirConditioner(device); break;
			case "curtain": Curtain(device); break;
			case "other": body.Children.Add(Ui.Note(AppStrings.T("device.unsupported"))); break;
			default: Simple(device); break;
		}
		body.Children.Add(MetaEditor(device));
		body.Children.Add(Ui.Note(DeviceControls.Footer(device)));
	}

	private static View Header(Device device)
	{
		var column = new VerticalStackLayout { Spacing = 2 };
		column.Children.Add(new Label { Text = device.Room, FontSize = 12, TextColor = Theme.Accent, FontAttributes = FontAttributes.Bold });
		column.Children.Add(new Label { Text = device.Name, FontSize = 24, FontAttributes = FontAttributes.Bold });
		column.Children.Add(new Label { Text = device.Status, FontSize = 13, TextColor = device.Online ? Theme.Muted : Theme.Danger });
		return column;
	}

	/// <summary>A block of controls with its own spinner and error line beneath; <paramref name="build"/> gets the sender that locks the block while a call runs.</summary>
	private View Section(Device device, Func<Action<Dictionary<string, object?>>, View> build)
	{
		var progress = new ActivityIndicator { IsVisible = false };
		var status = new Label { TextColor = Theme.Danger, FontSize = 13 };
		var box = new VerticalStackLayout { Spacing = 8 };
		void Send(Dictionary<string, object?> patch) => _ = Ui.RunInlineAsync(box, progress, status,
			async () => Apply(await Account.Current.Api.ControlAsync(deviceId, patch)), restartOnGone: true);
		box.Children.Add(build(Send));
		box.Children.Add(progress);
		box.Children.Add(status);
		box.IsEnabled = device.Online;
		return box;
	}

	private static Button Big(string text, Action click)
	{
		var b = new Button { Text = text, MinimumHeightRequest = 56, HorizontalOptions = LayoutOptions.Fill };
		b.Clicked += (_, _) => click();
		return b;
	}

	private static Button Step(string text, string description, Action click)
	{
		var b = Big(text, click);
		b.MinimumWidthRequest = b.WidthRequest = 56;
		b.FontSize = 24;
		SemanticProperties.SetDescription(b, description);
		return b;
	}

	private static View Measurements(Device device)
	{
		var row = new FlexLayout { Wrap = Microsoft.Maui.Layouts.FlexWrap.Wrap };
		foreach (var (title, value) in DeviceControls.Measurements(device))
			row.Children.Add(new VerticalStackLayout { Margin = new Thickness(0, 0, 12, 8), Children = { new Label { Text = value, FontSize = 22 }, Ui.Note(title) } });
		return row;
	}

	private void Simple(Device device)
	{
		if (device.Kind is "light" or "plug" or "bot" or "lock" or "ir")
			body.Children.Add(Section(device, send => Big(DeviceControls.ActionTitle(device), () => send(DeviceControls.ActionPatch(device)))));
		if (device.Kind == "light" && device.On == true && device.Brightness is { } b)
			body.Children.Add(Section(device, send => SliderBlock(AppStrings.T("device.brightness"), 1, 100, b, v => send(new() { ["brightness"] = (int)v, ["on"] = true }))));
	}

	private void Curtain(Device device)
	{
		body.Children.Add(Section(device, send =>
		{
			var row = new Grid { ColumnDefinitions = [new(GridLength.Star), new(GridLength.Star)], ColumnSpacing = 10 };
			row.Add(Big(AppStrings.T("device.actionClose"), () => send(new() { ["position"] = 0, ["on"] = false })));
			row.Add(Big(AppStrings.T("device.actionOpen"), () => send(new() { ["position"] = 100, ["on"] = true })), 1);
			return row;
		}));
		body.Children.Add(Section(device, send => SliderBlock(AppStrings.T("device.opening"), 0, 100, device.Position ?? 0, v => send(new() { ["position"] = (int)v, ["on"] = v > 0 }))));
	}

	/// <summary>The value label follows the thumb; the call goes out on release only.</summary>
	private static View SliderBlock(string title, int min, int max, double value, Action<double> commit)
	{
		var shown = new Label { Text = $"{(int)value}%", HorizontalOptions = LayoutOptions.End };
		var slider = new Slider { Minimum = min, Maximum = max, Value = Math.Clamp(value, min, max), MinimumTrackColor = Theme.Accent, ThumbColor = Theme.Accent, MinimumHeightRequest = 48 };
		SemanticProperties.SetDescription(slider, title);
		slider.ValueChanged += (_, e) => shown.Text = $"{(int)e.NewValue}%";
		slider.DragCompleted += (_, _) => commit(Math.Round(slider.Value));
		var head = new Grid { ColumnDefinitions = [new(GridLength.Star), new(GridLength.Auto)] };
		head.Add(new Label { Text = title, TextColor = Theme.Muted });
		head.Add(shown, 1);
		return new VerticalStackLayout { Spacing = 4, Children = { head, slider } };
	}

	private void AirConditioner(Device device)
	{
		body.Children.Add(Section(device, send => Big(device.On == true ? AppStrings.T("device.actionStopRun") : AppStrings.T("device.actionStartRun"), () => send(new() { ["on"] = !(device.On ?? false) }))));
		if (device.Temperature != null || device.Humidity != null || device.OutdoorTemp != null) body.Children.Add(Measurements(device));
		body.Children.Add(Section(device, send => Chips(AppStrings.T("device.mode"), DeviceControls.Modes(device), device.Mode, DeviceControls.ModeLabels, v => send(new() { ["mode"] = v, ["on"] = true }))));
		if (DeviceControls.Temperatures(device).Count > 0)
			body.Children.Add(Section(device, send =>
			{
				var row = new Grid { ColumnDefinitions = [new(GridLength.Auto), new(GridLength.Star), new(GridLength.Auto)], ColumnSpacing = 8 };
				row.Add(Step("−", AppStrings.T("device.tempDown"), () => StepTemp(device, -1, send)));
				row.Add(new Label { Text = DeviceControls.TargetTempText(device), FontSize = 48, HorizontalTextAlignment = TextAlignment.Center, VerticalTextAlignment = TextAlignment.Center }, 1);
				row.Add(Step("＋", AppStrings.T("device.tempUp"), () => StepTemp(device, 1, send)), 2);
				return new VerticalStackLayout { Spacing = 4, Children = { new Label { Text = AppStrings.T("device.targetTemp"), TextColor = Theme.Muted }, row } };
			}));
		if (DeviceControls.CanSetHumidity(device))
			body.Children.Add(Section(device, send => Chips(AppStrings.T("device.targetHumidity"), DeviceControls.HumidityChoices(device), DeviceControls.SelectedHumidity(device),
				new Dictionary<string, string> { ["0"] = AppStrings.T("device.continuous") }, v => send(new() { ["targetHumidity"] = int.Parse(v), ["on"] = true }))));
		if (DeviceControls.CanSetFanSpeed(device))
			body.Children.Add(Section(device, send => Chips(AppStrings.T("device.fanSpeed"), DeviceControls.FanSpeeds, device.FanSpeed, DeviceControls.FanSpeedLabels, v => send(new() { ["fanSpeed"] = v, ["on"] = true }))));
		if (DeviceControls.CanSetFanSwing(device))
			body.Children.Add(Section(device, send => Chips(AppStrings.T("device.windDirection"), DeviceControls.FanSwings, device.FanSwing, DeviceControls.FanSwingLabels, v => send(new() { ["fanSwing"] = v, ["on"] = true }))));
	}

	private static void StepTemp(Device device, int direction, Action<Dictionary<string, object?>> send)
	{
		if (DeviceControls.StepTemperature(device, direction) is { } t) send(new() { ["targetTemp"] = t, ["on"] = true });
	}

	private static View Chips(string title, IEnumerable<string> options, string? selected, IReadOnlyDictionary<string, string> labels, Action<string> pick)
	{
		var flex = new FlexLayout { Wrap = Microsoft.Maui.Layouts.FlexWrap.Wrap };
		foreach (var option in options)
		{
			var chip = new Button { Text = labels.GetValueOrDefault(option, option), MinimumHeightRequest = 48, MinimumWidthRequest = 72, Margin = new Thickness(0, 0, 8, 8) };
			if (option != selected) { chip.BackgroundColor = Theme.SurfaceRaised; chip.TextColor = Theme.Fg; }
			chip.Clicked += (_, _) => pick(option);
			flex.Children.Add(chip);
		}
		return new VerticalStackLayout { Spacing = 4, Children = { new Label { Text = title, TextColor = Theme.Muted }, flex } };
	}

	private View MetaEditor(Device device)
	{
		var name = new Entry { Text = draftName };
		var rooms = DeviceControls.RoomChoices(home?.Rooms, device.Room);
		var room = new Picker { ItemsSource = rooms, SelectedItem = draftRoom, Title = AppStrings.T("device.room") };
		var progress = new ActivityIndicator { IsVisible = false };
		var status = new Label { TextColor = Theme.Danger, FontSize = 13 };
		var save = new Button { Text = AppStrings.T("device.saveChanges"), MinimumHeightRequest = 48 };
		void Refresh() => save.IsEnabled = DeviceControls.CanSaveMeta(device, name.Text ?? "", draftRoom);
		name.TextChanged += (_, e) => { draftName = e.NewTextValue; Refresh(); };
		room.SelectedIndexChanged += (_, _) => { draftRoom = room.SelectedItem as string; Refresh(); };
		save.Clicked += (_, _) => _ = Ui.RunInlineAsync(save, progress, status, async () =>
		{
			var next = await Account.Current.Api.UpdateDeviceAsync(deviceId, (name.Text ?? "").Trim(), draftRoom!);
			draftName = draftRoom = null;
			Apply(next);
		}, restartOnGone: true);
		Refresh();
		return Theme.Card(new VerticalStackLayout
		{
			Spacing = 12,
			Children = { new Label { Text = AppStrings.T("device.nameAndRoom"), FontSize = 17, FontAttributes = FontAttributes.Bold }, Theme.Field(AppStrings.T("device.name"), name), Theme.Field(AppStrings.T("device.room"), room), save, progress, status },
		});
	}
}
