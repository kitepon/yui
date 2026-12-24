using Yui.Core;
using Yui.Services;
using Device = Yui.Core.Device; // MAUI also has a Device

namespace Yui.Pages;

/// <summary>Creates or edits a scene: name, hint and a list of device operations (ios/Yui/SceneEditorView.swift). <paramref name="home"/> is read when not given.</summary>
public sealed class SceneEditorPage : ContentPage
{
	private readonly HomeScene? scene;
	private readonly List<ActionDraft> steps;
	private readonly VerticalStackLayout stepsBox = new() { Spacing = 12 };
	private HomeSnapshot? home;
	private List<Device> devices = [];
	private Button add = null!;
	private Label noDevices = null!;

	public SceneEditorPage(HomeScene? scene, HomeSnapshot? home = null)
	{
		this.scene = scene;
		this.home = home;
		steps = (scene?.Steps ?? []).Select(ActionDraft.FromStep).ToList();
		Title = scene is null ? AppStrings.T("scenes.create") : AppStrings.T("scenes.edit");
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

	private void Build()
	{
		devices = home!.LiveDevices.Where(d => d.Kind != "sensor").ToList();
		var name = new Entry { Text = scene?.Name ?? "", Placeholder = AppStrings.T("scenes.namePlaceholder") };
		var hint = new Entry { Text = scene?.Hint ?? "", Placeholder = AppStrings.T("scenes.descPlaceholder") };
		add = Theme.Secondary(AppStrings.T("scenes.addAction"));
		add.MinimumHeightRequest = 48;
		add.IsEnabled = devices.Count > 0;
		add.Clicked += (_, _) => { steps.Add(ActionDraft.ForDevice(devices[0])); RenderSteps(); };
		noDevices = Ui.Note(AppStrings.T("scenes.connectFirst"));
		noDevices.IsVisible = devices.Count == 0;
		var progress = new ActivityIndicator { IsVisible = false };
		var status = new Label { TextColor = Theme.Danger, FontSize = 13 };
		var save = new Button { Text = AppStrings.T("scenes.save"), MinimumHeightRequest = 48 };
		save.Clicked += async (_, _) =>
		{
			if (string.IsNullOrWhiteSpace(name.Text)) { status.Text = AppStrings.T("scenes.nameRequired"); return; }
			await Ui.RunInlineAsync(save, progress, status, async () =>
			{
				await Account.Current.Api.SaveSceneAsync(scene?.Id, name.Text.Trim(), (hint.Text ?? "").Trim(), steps.Select(s => s.ToSceneBody()).ToList());
				await Navigation.PopAsync();
			}, restartOnGone: true);
		};

		var body = new VerticalStackLayout { Spacing = 12, Padding = 16 };
		body.Children.Add(Theme.Field(AppStrings.T("scenes.nameLabel"), name));
		body.Children.Add(Theme.Field(AppStrings.T("scenes.descLabel"), hint));
		body.Children.Add(Ui.Title(AppStrings.T("scenes.actionsTitle")));
		body.Children.Add(stepsBox);
		body.Children.Add(add);
		body.Children.Add(noDevices);
		body.Children.Add(progress);
		body.Children.Add(status);
		body.Children.Add(save);
		if (scene is not null)
		{
			var remove = Theme.Destructive(AppStrings.T("scenes.delete"));
			remove.MinimumHeightRequest = 48;
			remove.Clicked += async (_, _) =>
			{
				if (!await DisplayAlertAsync(AppStrings.T("scenes.deleteConfirm"), scene.Name, AppStrings.T("common.delete"), AppStrings.T("common.stopAction"))) return;
				await Ui.RunInlineAsync(remove, progress, status, async () =>
				{
					await Account.Current.Api.RemoveSceneAsync(scene.Id);
					await Navigation.PopAsync();
				}, restartOnGone: true);
			};
			body.Children.Add(remove);
		}
		RenderSteps();
		Content = new ScrollView { Content = body };
	}

	private void RenderSteps()
	{
		stepsBox.Children.Clear();
		foreach (var step in steps)
		{
			var remove = Theme.Destructive(AppStrings.T("scenes.removeAction"));
			remove.MinimumHeightRequest = 48;
			remove.Clicked += (_, _) => { steps.Remove(step); RenderSteps(); };
			stepsBox.Children.Add(new VerticalStackLayout { Spacing = 6, Children = { remove, new ActionEditor(step, devices, false) } });
		}
	}
}
