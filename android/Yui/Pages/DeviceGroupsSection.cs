using Yui.Core;
using Yui.Services;

namespace Yui.Pages;

/// <summary>The device groups of a home with edit, remove and create (ios/Yui/DeviceGroupsSection.swift). Every successful change raises <see cref="Changed"/> with the new home.</summary>
public sealed class DeviceGroupsSection : VerticalStackLayout
{
	private readonly Page host;
	private HomeSnapshot? home;

	public event Action<HomeSnapshot>? Changed;

	public DeviceGroupsSection(Page host)
	{
		this.host = host;
		Spacing = 8;
	}

	public void Render(HomeSnapshot snapshot)
	{
		home = snapshot;
		Children.Clear();
		var groups = snapshot.DeviceGroups ?? [];
		Children.Add(Ui.Title("機器グループ"));
		Children.Add(Ui.Note($"入と切が別々の機器をまとめて、連続する自動操作を止めます（{groups.Count} 件）"));
		foreach (var group in groups) Children.Add(Card(snapshot, group));
		if (groups.Count == 0) Children.Add(Ui.Note("機器グループはまだありません"));
		var create = Theme.Secondary("機器グループを作る");
		create.MinimumHeightRequest = 48;
		create.Clicked += async (_, _) => await Edit(null);
		Children.Add(create);
	}

	private View Card(HomeSnapshot snapshot, HomeDeviceGroup group)
	{
		var card = new VerticalStackLayout { Spacing = 6 };
		card.Children.Add(new Label { Text = group.Name, FontSize = 17, FontAttributes = FontAttributes.Bold });
		card.Children.Add(Ui.Note(DeviceGroupDraft.MemberNames(snapshot, group)));
		card.Children.Add(Ui.Note($"連続操作を止める時間：{group.LockMinutes}分"));
		if (snapshot.DeviceGroupStates?.GetValueOrDefault(group.Id) is { } state && DeviceGroupDraft.LockedUntil(state, group, DateTimeOffset.UtcNow) is { } until)
			card.Children.Add(new Label { Text = $"自動操作を{until.ToLocalTime():HH:mm}まで停止{(state.Pending is null ? "" : " · 自動操作が待機中")}", FontSize = 12, TextColor = Theme.Accent });

		var edit = Theme.Secondary("編集");
		var remove = Theme.Destructive("削除");
		var progress = new ActivityIndicator { IsVisible = false };
		var status = new Label { FontSize = 13, TextColor = Theme.Danger };
		edit.MinimumHeightRequest = remove.MinimumHeightRequest = 48;
		SemanticProperties.SetDescription(edit, $"{group.Name}を編集");
		SemanticProperties.SetDescription(remove, $"{group.Name}を削除");
		edit.Clicked += async (_, _) => await Edit(group);
		remove.Clicked += async (_, _) => await Ui.RunInlineAsync(remove, progress, status, async () =>
		{
			if (!await host.DisplayAlertAsync("機器グループを削除しますか", "グループの設定と待機中の自動操作を削除します。機器は削除されません。", "削除", "やめる")) return;
			Apply(await Account.Current.Api.RemoveGroupAsync(group.Id));
		}, restartOnGone: true);
		card.Children.Add(new HorizontalStackLayout { Spacing = 8, Children = { edit, remove, progress } });
		card.Children.Add(status);
		return Theme.Card(card);
	}

	private Task Edit(HomeDeviceGroup? group)
	{
		var page = new DeviceGroupEditorPage(group, home!);
		page.Saved += Apply;
		return host.Navigation.PushAsync(page);
	}

	private void Apply(HomeSnapshot snapshot)
	{
		Render(snapshot);
		Changed?.Invoke(snapshot);
	}
}
