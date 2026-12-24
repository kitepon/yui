using Yui.Core;
using Yui.Services;
using Device = Yui.Core.Device; // MAUI also has a Device

namespace Yui.Pages;

/// <summary>Rooms and devices of the signed-in home: one tap runs the quick action, a tap on the name opens the device detail (all controls, rename, room move).</summary>
public sealed class HomePage : ContentPage
{
	private readonly VerticalStackLayout body = new() { Spacing = 10, Padding = 16 };
	private readonly RefreshView refresh;
	private readonly LoadGuard guard = new();
	private HomeSnapshot? shown;

	public HomePage()
	{
		refresh = new RefreshView { Content = new ScrollView { Content = body } };
		refresh.Refreshing += async (_, _) =>
		{
			await Refresh();
			refresh.IsRefreshing = false;
		};
		Content = refresh;
	}

	protected override async void OnAppearing()
	{
		base.OnAppearing();
		if (Account.Current.Home.Latest is { } cached) Show(cached); // the last home at once; the refresh below replaces it only if it changed
		await Refresh();
	}

	private Task Refresh() => Load(ct => Account.Current.Home.RefreshAsync(ct));

	/// <summary>Overlapping loads (appear, pull, a quick action) cancel each other; only the latest answer is shown.</summary>
	private Task Load(Func<CancellationToken, Task<HomeSnapshot>> call) => Ui.RunAsync(this, () => guard.RunAsync(call, Show));

	private void Show(HomeSnapshot home)
	{
		if (ReferenceEquals(home, shown)) return; // unchanged: no rebuild
		shown = home;
		Render(home);
	}

	private void Render(HomeSnapshot home)
	{
		body.Children.Clear();
		if (home.Error is { Length: > 0 } error) body.Children.Add(new Label { Text = error, TextColor = Theme.Danger });
		if (home.Billing is { Active: false } billing) body.Children.Add(Ui.Note(AppStrings.Locale == "ja" && billing.Message is { Length: > 0 } m ? m : AppStrings.T("home.readOnlyBanner")));
		var rooms = home.Rooms is { Count: > 0 } ? home.Rooms : home.LiveDevices.Select(d => d.Room).Distinct().ToList();
		if (home.LiveDevices.Count == 0) body.Children.Add(Ui.Note(AppStrings.T("home.noDevicesHint")));
		foreach (var room in rooms)
		{
			var devices = home.InRoom(room).ToList();
			if (devices.Count == 0) continue;
			body.Children.Add(Ui.Title(room));
			foreach (var device in devices) body.Children.Add(Row(device));
		}
		var manage = Theme.Secondary(AppStrings.T("home.manageRooms"));
		manage.Clicked += async (_, _) => await Navigation.PushAsync(new RoomsPage());
		body.Children.Add(manage);
	}

	private View Row(Device device)
	{
		var info = new VerticalStackLayout { Children = { new Label { Text = device.Name, FontSize = 16 }, Ui.Note(device.Status) } };
		info.GestureRecognizers.Add(new TapGestureRecognizer { Command = new Command(async () => await Navigation.PushAsync(new DevicePage(device.Id))) });
		var row = new Grid { ColumnDefinitions = [new(GridLength.Star), new(GridLength.Auto)], ColumnSpacing = 12 };
		row.Add(info);
		if (device.CanQuickAct)
		{
			var b = Theme.Secondary(device.IsMomentary ? AppStrings.T("device.actionPress") : device.Kind == "curtain" ? ((device.Position ?? 0) == 0 ? AppStrings.T("device.actionOpen") : AppStrings.T("device.actionClose")) : (device.On == true ? AppStrings.T("device.actionTurnOff") : AppStrings.T("device.actionTurnOn")));
			b.Clicked += (_, _) => _ = Load(async _ => Account.Current.Home.Set(await Account.Current.Api.ControlAsync(device.Id, device.QuickPatch())));
			row.Add(b, 1);
		}
		return Theme.Card(row);
	}
}
