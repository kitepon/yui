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
		Children.Add(Ui.Title(AppStrings.T("group.title")));
		Children.Add(Ui.Note($"{AppStrings.T("group.subtitle")} ({AppStrings.T("common.countItems", ("count", groups.Count))})"));
		foreach (var group in groups) Children.Add(Card(snapshot, group));
		if (groups.Count == 0) Children.Add(Ui.Note(AppStrings.T("group.empty")));
		var create = Theme.Secondary(AppStrings.T("group.create"));
		create.MinimumHeightRequest = 48;
		create.Clicked += async (_, _) => await Edit(null);
		Children.Add(create);
	}

	private View Card(HomeSnapshot snapshot, HomeDeviceGroup group)
	{
		var card = new VerticalStackLayout { Spacing = 6 };
		card.Children.Add(new Label { Text = group.Name, FontSize = 17, FontAttributes = FontAttributes.Bold });
		card.Children.Add(Ui.Note(DeviceGroupDraft.MemberNames(snapshot, group)));
		card.Children.Add(Ui.Note(AppStrings.T("group.lockMinutesSummary", ("minutes", group.LockMinutes))));
		if (snapshot.DeviceGroupStates?.GetValueOrDefault(group.Id) is { } state && DeviceGroupDraft.LockedUntil(state, group, DateTimeOffset.UtcNow) is { } until)
			card.Children.Add(new Label { Text = AppStrings.T(state.Pending is null ? "group.pausedUntil" : "group.pausedUntilPending", ("time", until.ToLocalTime().ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture))), FontSize = 12, TextColor = Theme.Accent });

		var edit = Theme.Secondary(AppStrings.T("common.edit"));
		var remove = Theme.Destructive(AppStrings.T("common.delete"));
		var progress = new ActivityIndicator { IsVisible = false };
		var status = new Label { FontSize = 13, TextColor = Theme.Danger };
		edit.MinimumHeightRequest = remove.MinimumHeightRequest = 48;
		SemanticProperties.SetDescription(edit, AppStrings.T("common.editNamed", ("name", group.Name)));
		SemanticProperties.SetDescription(remove, AppStrings.T("common.deleteNamed", ("name", group.Name)));
		edit.Clicked += async (_, _) => await Edit(group);
		remove.Clicked += async (_, _) => await Ui.RunInlineAsync(remove, progress, status, async () =>
		{
			if (!await host.DisplayAlertAsync(AppStrings.T("group.deleteConfirm"), AppStrings.T("group.deleteBody"), AppStrings.T("common.delete"), AppStrings.T("common.stopAction"))) return;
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
