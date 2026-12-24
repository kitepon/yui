using Yui.Core;
using Yui.Services;

namespace Yui.Pages;

/// <summary>Creates or edits one device group (ios/Yui/DeviceGroupEditorView.swift). Saving pops the page and raises <see cref="Saved"/> with the new home.</summary>
public sealed class DeviceGroupEditorPage : ContentPage
{
	private readonly HomeDeviceGroup? group;
	private readonly DeviceGroupDraft draft;
	private readonly Entry name = new() { Placeholder = AppStrings.T("group.namePlaceholder"), MinimumHeightRequest = 48 };
	private readonly Entry minutes = new() { Placeholder = "10", Keyboard = Keyboard.Numeric, MinimumHeightRequest = 48 };
	private readonly Label validation = new() { FontSize = 13, TextColor = Theme.Danger };
	private readonly Label status = new() { FontSize = 13, TextColor = Theme.Danger };
	private readonly ActivityIndicator progress = new() { IsVisible = false };
	private readonly Button save = Theme.Primary(AppStrings.T("group.save"));

	public event Action<HomeSnapshot>? Saved;

	public DeviceGroupEditorPage(HomeDeviceGroup? group, HomeSnapshot home)
	{
		this.group = group;
		draft = new DeviceGroupDraft(group);
		Title = group is null ? AppStrings.T("group.create") : AppStrings.T("group.edit");
		name.Text = draft.Name;
		minutes.Text = draft.LockMinutes;
		Theme.Raw(minutes);
		save.MinimumHeightRequest = 48;
		save.Clicked += async (_, _) => await Ui.RunInlineAsync(save, progress, status, Save, restartOnGone: true);

		var body = new VerticalStackLayout { Spacing = 14, Padding = 16 };
		body.Children.Add(Theme.Field(AppStrings.T("group.nameLabel"), name));
		body.Children.Add(Theme.Field(AppStrings.T("group.lockMinutesLabel"), minutes));
		body.Children.Add(Ui.Note(AppStrings.T("group.lockMinutesHelp")));
		body.Children.Add(Ui.Title(AppStrings.T("group.devicesLabel")));
		var devices = DeviceGroupDraft.Eligible(home);
		foreach (var device in devices)
		{
			var other = DeviceGroupDraft.OtherGroup(home, group?.Id, device.Id);
			body.Children.Add(Choice(device.Id, device.Name, other is null ? device.Room : AppStrings.T("group.inOtherGroup", ("name", other.Name)), available: other is null));
		}
		foreach (var id in draft.DeviceIds.Where(id => devices.All(d => d.Id != id)).ToList())
			body.Children.Add(Choice(id, AppStrings.T("group.missingDevice"), AppStrings.T("group.missingDeviceNote", ("id", id)), available: true));
		if (devices.Count == 0 && draft.DeviceIds.Count == 0) body.Children.Add(Ui.Note(AppStrings.T("group.connectFirst")));
		body.Children.Add(Ui.Note(AppStrings.T("group.explanation")));
		body.Children.Add(validation);
		body.Children.Add(new HorizontalStackLayout { Spacing = 8, Children = { save, progress } });
		body.Children.Add(status);
		Content = new ScrollView { Content = body };
	}

	private View Choice(string id, string title, string detail, bool available)
	{
		var box = new CheckBox { IsChecked = draft.DeviceIds.Contains(id), IsEnabled = available, Color = Theme.Accent, VerticalOptions = LayoutOptions.Center, MinimumWidthRequest = 48, MinimumHeightRequest = 48 };
		SemanticProperties.SetDescription(box, AppStrings.ListJoin([title, detail]));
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
