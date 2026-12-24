using Yui.Core;
using Yui.Services;
using Device = Yui.Core.Device; // MAUI also has a Device

namespace Yui.Pages;

/// <summary>The 場面 tab: scenes, automations and device groups, with run, edit, reorder and create (ios/Yui/ScenesView.swift).</summary>
public sealed class ScenesPage : ContentPage
{
	private readonly VerticalStackLayout scenesBox = new() { Spacing = 10 };
	private readonly VerticalStackLayout automationsBox = new() { Spacing = 10 };
	private readonly DeviceGroupsSection groups;
	private readonly VerticalStackLayout body = new() { Spacing = 12, Padding = 16 };
	private readonly ActivityIndicator progress = new() { IsVisible = false };
	private readonly Label status = new() { TextColor = Theme.Danger, FontSize = 13 };
	private readonly RefreshView refresh;
	private HomeSnapshot? home;

	public ScenesPage()
	{
		Title = AppStrings.T("tabs.scenes");
		groups = new DeviceGroupsSection(this);
		groups.Changed += Render;
		var addScene = Theme.Secondary(AppStrings.T("scenes.create"));
		addScene.MinimumHeightRequest = 48;
		addScene.Clicked += async (_, _) => await Navigation.PushAsync(new SceneEditorPage(null, home));
		var addAutomation = Theme.Secondary(AppStrings.T("auto.create"));
		addAutomation.MinimumHeightRequest = 48;
		addAutomation.Clicked += async (_, _) => await Navigation.PushAsync(new AutomationEditorPage(null, home));

		body.Children.Add(Ui.Title(AppStrings.T("scenes.title")));
		body.Children.Add(Ui.Note(AppStrings.T("scenes.subtitle")));
		body.Children.Add(scenesBox);
		body.Children.Add(addScene);
		body.Children.Add(Ui.Title(AppStrings.T("auto.title")));
		body.Children.Add(automationsBox);
		body.Children.Add(addAutomation);
		body.Children.Add(groups);

		refresh = new RefreshView { Content = new ScrollView { Content = body } };
		refresh.Refreshing += async (_, _) =>
		{
			await Load();
			refresh.IsRefreshing = false;
		};
		var top = new VerticalStackLayout { Padding = new Thickness(16, 8), Children = { progress, status } };
		var page = new Grid { RowDefinitions = [new(GridLength.Auto), new(GridLength.Star)] };
		page.Add(top);
		page.Add(refresh, 0, 1);
		Content = page;
	}

	protected override async void OnAppearing()
	{
		base.OnAppearing();
		await Load();
	}

	private Task Load() => Act(() => Account.Current.Home.RefreshAsync());

	/// <summary>Runs one call with the page locked; the answer re-renders, a failure shows beside the spinner and puts the rows back.</summary>
	private Task Act(Func<Task<HomeSnapshot>> call) => Ui.RunInlineAsync(body, progress, status, async () =>
	{
		try { Render(await call()); }
		catch
		{
			if (home is not null) Render(home);
			throw;
		}
	}, restartOnGone: true);

	private void Render(HomeSnapshot snapshot)
	{
		home = snapshot;
		var devices = snapshot.Devices;
		scenesBox.Children.Clear();
		if (snapshot.Scenes.Count == 0) scenesBox.Children.Add(Theme.Card(Ui.Note(AppStrings.T("scenes.empty"))));
		for (var i = 0; i < snapshot.Scenes.Count; i++) scenesBox.Children.Add(SceneRow(snapshot.Scenes[i], i, snapshot.Scenes.Count));

		var automations = snapshot.Automations ?? [];
		automationsBox.Children.Clear();
		automationsBox.Children.Add(Ui.Note(AppStrings.T("common.countItems", ("count", automations.Count))));
		if (automations.Count == 0) automationsBox.Children.Add(Theme.Card(Ui.Note(AppStrings.T("auto.empty"))));
		for (var i = 0; i < automations.Count; i++) automationsBox.Children.Add(AutomationRow(automations[i], i, automations.Count, devices, snapshot.Scenes));
		groups.Render(snapshot);
	}

	private View SceneRow(HomeScene scene, int index, int count)
	{
		var run = new Button { Text = AppStrings.T("common.run"), MinimumHeightRequest = 48 };
		run.Clicked += (_, _) => _ = Act(() => Account.Current.Api.PlaySceneAsync(scene.Id));
		var edit = Tap(Theme.Secondary(AppStrings.T("common.edit")));
		edit.Clicked += async (_, _) => await Navigation.PushAsync(new SceneEditorPage(scene, home));
		var texts = new VerticalStackLayout { Spacing = 2, Children = { new Label { Text = scene.Name, FontSize = 19, FontAttributes = FontAttributes.Bold } } };
		if (!string.IsNullOrEmpty(scene.Hint)) texts.Children.Add(Ui.Note(scene.Hint));
		return Theme.Card(new VerticalStackLayout
		{
			Spacing = 10,
			Children = { texts, Buttons(run, edit, Arrows(scene.Name, "scene", scene.Id, index, count)) },
		});
	}

	private View AutomationRow(HomeAutomation automation, int index, int count, IReadOnlyList<Device> devices, IReadOnlyList<HomeScene> scenes)
	{
		var toggle = new Switch { IsToggled = automation.Enabled, VerticalOptions = LayoutOptions.Center };
		toggle.Toggled += (_, e) => _ = Act(() => Account.Current.Api.ToggleAutomationAsync(automation.Id, e.Value));
		SemanticProperties.SetDescription(toggle, AppStrings.T("common.enableNamed", ("name", automation.Name)));
		var summary = Ui.Note(AutomationSummary.Line(automation, devices, scenes));
		summary.MaxLines = 3;
		summary.LineBreakMode = LineBreakMode.TailTruncation;
		var head = new Grid { ColumnDefinitions = [new(GridLength.Star), new(GridLength.Auto)], ColumnSpacing = 8 };
		head.Add(new VerticalStackLayout
		{
			Spacing = 4,
			Children = { new Label { Text = automation.Name, FontSize = 15, FontAttributes = FontAttributes.Bold, MaxLines = 1, LineBreakMode = LineBreakMode.TailTruncation }, summary },
		});
		head.Add(toggle, 1);
		var edit = Tap(Theme.Secondary(AppStrings.T("common.edit")));
		edit.Clicked += async (_, _) => await Navigation.PushAsync(new AutomationEditorPage(automation, home));
		var run = Tap(Theme.Secondary(AppStrings.T("common.runNow")));
		run.Clicked += (_, _) => _ = Act(() => Account.Current.Api.RunAutomationAsync(automation.Id));
		return Theme.Card(new VerticalStackLayout
		{
			Spacing = 10,
			Children = { head, Buttons(edit, run, Arrows(automation.Name, "automation", automation.Id, index, count)) },
		});
	}

	private static HorizontalStackLayout Buttons(Button first, Button second, Button[] arrows) =>
		new() { Spacing = 8, Children = { first, second, arrows[0], arrows[1] } };

	private Button[] Arrows(string name, string target, string id, int index, int count)
	{
		var up = Arrow("▲", AppStrings.T("common.moveUpNamed", ("name", name)), index > 0);
		up.Clicked += (_, _) => _ = Act(() => Account.Current.Api.ReorderAsync(target, id, -1));
		var down = Arrow("▼", AppStrings.T("common.moveDownNamed", ("name", name)), index < count - 1);
		down.Clicked += (_, _) => _ = Act(() => Account.Current.Api.ReorderAsync(target, id, 1));
		return [up, down];
	}

	private static Button Arrow(string glyph, string description, bool enabled)
	{
		var b = Tap(Theme.Secondary(glyph));
		b.WidthRequest = 48;
		b.Padding = 0;
		b.IsEnabled = enabled;
		SemanticProperties.SetDescription(b, description);
		return b;
	}

	private static Button Tap(Button b)
	{
		b.MinimumHeightRequest = 48;
		return b;
	}
}
