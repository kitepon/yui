using Yui.Core;
using Yui.Services;
using Device = Yui.Core.Device; // MAUI also has a Device

namespace Yui.Pages;

/// <summary>Rooms and the order of devices inside them (ios/Yui/RoomManagementView.swift): add, rename, remove, reorder, move a device to another room.</summary>
public sealed class RoomsPage : ContentPage
{
	private readonly VerticalStackLayout body = new() { Spacing = 12, Padding = 16 };
	private HomeSnapshot? home;
	private string? renaming;
	private string newRoomText = "";

	public RoomsPage()
	{
		Title = "場所を整える";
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
		body.Children.Add(AddRow());
		var rooms = home?.Rooms ?? [];
		for (var i = 0; i < rooms.Count; i++) body.Children.Add(RoomCard(rooms[i], i, rooms));
	}

	/// <summary>One call on a card: locks the card while it runs and shows a failure under it; the answer redraws the page.</summary>
	private static void Run(VisualElement card, ActivityIndicator progress, Label status, Func<Task<HomeSnapshot>> call, Action<HomeSnapshot> apply) =>
		_ = Ui.RunInlineAsync(card, progress, status, async () => apply(await call()), restartOnGone: true);

	private static Button Small(string text, string description, Action click)
	{
		var b = new Button { Text = text, MinimumHeightRequest = 48, MinimumWidthRequest = 48, Padding = new Thickness(8, 0) };
		SemanticProperties.SetDescription(b, description);
		b.Clicked += (_, _) => click();
		return b;
	}

	private View AddRow()
	{
		var entry = new Entry { Text = newRoomText };
		var add = new Button { Text = "追加", MinimumHeightRequest = 48, VerticalOptions = LayoutOptions.End };
		var progress = new ActivityIndicator { IsVisible = false };
		var status = new Label { TextColor = Theme.Danger, FontSize = 13 };
		add.IsEnabled = entry.Text.Trim().Length > 0;
		entry.TextChanged += (_, e) => { newRoomText = e.NewTextValue ?? ""; add.IsEnabled = newRoomText.Trim().Length > 0; };
		var row = new Grid { ColumnDefinitions = [new(GridLength.Star), new(GridLength.Auto)], ColumnSpacing = 8 };
		row.Add(Theme.Field("新しい場所の名前", entry));
		row.Add(add, 1);
		add.Clicked += (_, _) => Run(row, progress, status, () => Account.Current.Api.AddRoomAsync(newRoomText.Trim()), h => { newRoomText = ""; Apply(h); });
		return new VerticalStackLayout { Spacing = 4, Children = { row, progress, status } };
	}

	private View RoomCard(string room, int index, IReadOnlyList<string> rooms)
	{
		var api = Account.Current.Api;
		var progress = new ActivityIndicator { IsVisible = false };
		var status = new Label { TextColor = Theme.Danger, FontSize = 13 };
		var card = new VerticalStackLayout { Spacing = 8 };
		var count = home!.Devices.Count(d => d.Room == room);

		var head = new Grid { ColumnDefinitions = [new(GridLength.Auto), new(GridLength.Star)], ColumnSpacing = 8 };
		head.Add(Reorder(card, progress, status, "room", room, index, rooms.Count));
		head.Add(new VerticalStackLayout { VerticalOptions = LayoutOptions.Center, Children = { new Label { Text = room, FontSize = 17, FontAttributes = FontAttributes.Bold }, Ui.Note($"{count} 台の機器") } }, 1);
		card.Children.Add(head);

		if (renaming == room)
		{
			var entry = new Entry { Text = room };
			var save = new Button { Text = "名前を保存", MinimumHeightRequest = 48 };
			var cancel = Theme.Secondary("やめる");
			cancel.MinimumHeightRequest = 48;
			save.Clicked += (_, _) => Run(card, progress, status, () => api.RenameRoomAsync(room, entry.Text ?? ""), h => { renaming = null; Apply(h); });
			cancel.Clicked += (_, _) => { renaming = null; Render(); };
			card.Children.Add(Theme.Field("新しい名前（機器の場所も一緒に変わります）", entry));
			card.Children.Add(new HorizontalStackLayout { Spacing = 8, Children = { save, cancel } });
		}
		else
		{
			var rename = Theme.Secondary("名前を変える");
			rename.MinimumHeightRequest = 48;
			rename.Clicked += (_, _) => { renaming = room; Render(); };
			var remove = Theme.Destructive("削除");
			remove.MinimumHeightRequest = 48;
			remove.IsEnabled = rooms.Count > 1;
			remove.Clicked += async (_, _) =>
			{
				if (await DisplayAlertAsync("場所を削除", "この場所の機器は、一覧の最初の別の場所へ移ります", "削除して機器を別の場所へ移す", "キャンセル"))
					Run(card, progress, status, () => api.RemoveRoomAsync(room), Apply);
			};
			card.Children.Add(new HorizontalStackLayout { Spacing = 8, Children = { rename, remove } });
		}

		var devices = home.InRoom(room).ToList();
		for (var i = 0; i < devices.Count; i++) card.Children.Add(DeviceRow(devices[i], i, devices.Count, rooms, card, progress, status));
		card.Children.Add(progress);
		card.Children.Add(status);
		return Theme.Card(card);
	}

	private View DeviceRow(Device device, int index, int count, IReadOnlyList<string> rooms, VisualElement card, ActivityIndicator progress, Label status)
	{
		var others = rooms.Where(r => r != device.Room).ToList();
		var move = new Picker { Title = "移す場所", ItemsSource = others, MinimumHeightRequest = 48 };
		move.SelectedIndexChanged += (_, _) =>
		{
			if (move.SelectedItem is string destination)
				Run(card, progress, status, () => Account.Current.Api.UpdateDeviceAsync(device.Id, device.Name, destination), Apply);
		};
		var row = new Grid { ColumnDefinitions = [new(GridLength.Auto), new(GridLength.Star), new(new GridLength(130))], ColumnSpacing = 8 };
		row.Add(Reorder(card, progress, status, "device", device.Id, index, count));
		row.Add(new Label { Text = device.Name, VerticalOptions = LayoutOptions.Center, LineBreakMode = LineBreakMode.TailTruncation }, 1);
		if (others.Count > 0) row.Add(Theme.Field("別の場所へ", move), 2);
		return row;
	}

	private View Reorder(VisualElement card, ActivityIndicator progress, Label status, string target, string id, int index, int count)
	{
		var up = Small("▲", "上へ", () => Run(card, progress, status, () => Account.Current.Api.ReorderAsync(target, id, -1), Apply));
		var down = Small("▼", "下へ", () => Run(card, progress, status, () => Account.Current.Api.ReorderAsync(target, id, 1), Apply));
		up.IsEnabled = index > 0;
		down.IsEnabled = index < count - 1;
		return new HorizontalStackLayout { Spacing = 4, Children = { up, down } };
	}
}
