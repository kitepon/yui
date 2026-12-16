using Yui.Core;
using Yui.Services;

namespace Yui.Pages;

/// <summary>Creates or edits one device group (ios/Yui/DeviceGroupEditorView.swift). Saving pops the page and raises <see cref="Saved"/> with the new home.</summary>
public sealed class DeviceGroupEditorPage : ContentPage
{
	private readonly HomeDeviceGroup? group;
	private readonly DeviceGroupDraft draft;
	private readonly Entry name = new() { Placeholder = "例：換気扇", MinimumHeightRequest = 48 };
	private readonly Entry minutes = new() { Placeholder = "10", Keyboard = Keyboard.Numeric, MinimumHeightRequest = 48 };
	private readonly Label validation = new() { FontSize = 13, TextColor = Theme.Danger };
	private readonly Label status = new() { FontSize = 13, TextColor = Theme.Danger };
	private readonly ActivityIndicator progress = new() { IsVisible = false };
	private readonly Button save = Theme.Primary("機器グループを保存");

	public event Action<HomeSnapshot>? Saved;

	public DeviceGroupEditorPage(HomeDeviceGroup? group, HomeSnapshot home)
	{
		this.group = group;
		draft = new DeviceGroupDraft(group);
		Title = group is null ? "機器グループを作る" : "機器グループを編集";
		name.Text = draft.Name;
		minutes.Text = draft.LockMinutes;
		Theme.Raw(minutes);
		save.MinimumHeightRequest = 48;
		save.Clicked += async (_, _) => await Ui.RunInlineAsync(save, progress, status, Save, restartOnGone: true);

		var body = new VerticalStackLayout { Spacing = 14, Padding = 16 };
		body.Children.Add(Theme.Field("グループ名", name));
		body.Children.Add(Theme.Field("連続操作を止める時間（分）", minutes));
		body.Children.Add(Ui.Note("1〜1440分。60分で1時間です。"));
		body.Children.Add(Ui.Title("まとめる機器"));
		var devices = DeviceGroupDraft.Eligible(home);
		foreach (var device in devices)
		{
			var other = DeviceGroupDraft.OtherGroup(home, group?.Id, device.Id);
			body.Children.Add(Choice(device.Id, device.Name, other is null ? device.Room : $"「{other.Name}」に入っています", available: other is null));
		}
		foreach (var id in draft.DeviceIds.Where(id => devices.All(d => d.Id != id)).ToList())
			body.Children.Add(Choice(id, "見つからない機器", $"{id} · 選択を外すまで設定に残ります", available: true));
		if (devices.Count == 0 && draft.DeviceIds.Count == 0) body.Children.Add(Ui.Note("機器を接続すると選べます"));
		body.Children.Add(Ui.Note("グループのどれかを動かすと、設定した時間は自動操作を止めます。手操作・場面・Alexaは使えますが、停止時間を数え直します。止めた最後の操作は、時間が明けても条件が成立していれば送られます。"));
		body.Children.Add(validation);
		body.Children.Add(new HorizontalStackLayout { Spacing = 8, Children = { save, progress } });
		body.Children.Add(status);
		Content = new ScrollView { Content = body };
	}

	private View Choice(string id, string title, string detail, bool available)
	{
		var box = new CheckBox { IsChecked = draft.DeviceIds.Contains(id), IsEnabled = available, Color = Theme.Accent, VerticalOptions = LayoutOptions.Center, MinimumWidthRequest = 48, MinimumHeightRequest = 48 };
		SemanticProperties.SetDescription(box, $"{title}、{detail}");
		box.CheckedChanged += (_, e) => draft.Select(id, e.Value);
		var text = new VerticalStackLayout { VerticalOptions = LayoutOptions.Center, Children = { new Label { Text = title, FontSize = 15 }, Ui.Note(detail) } };
		var tap = new TapGestureRecognizer();
		tap.Tapped += (_, _) => { if (box.IsEnabled) box.IsChecked = !box.IsChecked; };
		text.GestureRecognizers.Add(tap);
		return new HorizontalStackLayout { Spacing = 4, MinimumHeightRequest = 48, Opacity = available ? 1 : 0.5, Children = { box, text } };
	}

	private async Task Save()
	{
		validation.Text = "";
		draft.Name = name.Text ?? "";
		draft.LockMinutes = minutes.Text ?? "";
		if (draft.Issue is { } issue)
		{
			validation.Text = DeviceGroupDraft.Message(issue);
			return;
		}
		var home = await Account.Current.Api.SaveGroupAsync(group?.Id, draft.Name.Trim(), draft.DeviceIds, draft.Minutes!.Value);
		Saved?.Invoke(home);
		await Navigation.PopAsync();
	}
}
