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
		Title = scene is null ? "場面を作る" : "場面を編集";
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
		var name = new Entry { Text = scene?.Name ?? "", Placeholder = "例：おやすみ" };
		var hint = new Entry { Text = scene?.Hint ?? "", Placeholder = "例：照明を消してエアコンを止める" };
		add = Theme.Secondary("操作を追加");
		add.MinimumHeightRequest = 48;
		add.IsEnabled = devices.Count > 0;
		add.Clicked += (_, _) => { steps.Add(ActionDraft.ForDevice(devices[0])); RenderSteps(); };
		noDevices = Ui.Note("機器を接続すると場面を作れます");
		noDevices.IsVisible = devices.Count == 0;
		var progress = new ActivityIndicator { IsVisible = false };
		var status = new Label { TextColor = Theme.Danger, FontSize = 13 };
		var save = new Button { Text = "場面を保存", MinimumHeightRequest = 48 };
		save.Clicked += async (_, _) =>
		{
			if (string.IsNullOrWhiteSpace(name.Text)) { status.Text = "場面の名前を入力してください"; return; }
			await Ui.RunInlineAsync(save, progress, status, async () =>
			{
				await Account.Current.Api.SaveSceneAsync(scene?.Id, name.Text.Trim(), (hint.Text ?? "").Trim(), steps.Select(s => s.ToSceneBody()).ToList());
				await Navigation.PopAsync();
			}, restartOnGone: true);
		};

		var body = new VerticalStackLayout { Spacing = 12, Padding = 16 };
		body.Children.Add(Theme.Field("場面の名前", name));
		body.Children.Add(Theme.Field("ひとこと説明", hint));
		body.Children.Add(Ui.Title("機器の操作"));
		body.Children.Add(stepsBox);
		body.Children.Add(add);
		body.Children.Add(noDevices);
		body.Children.Add(progress);
		body.Children.Add(status);
		body.Children.Add(save);
		if (scene is not null)
		{
			var remove = Theme.Destructive("この場面を削除");
			remove.MinimumHeightRequest = 48;
			remove.Clicked += async (_, _) =>
			{
				if (!await DisplayAlertAsync("場面を削除しますか", scene.Name, "削除", "やめる")) return;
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
			var remove = Theme.Destructive("操作を削除");
			remove.MinimumHeightRequest = 48;
			remove.Clicked += (_, _) => { steps.Remove(step); RenderSteps(); };
			stepsBox.Children.Add(new VerticalStackLayout { Spacing = 6, Children = { remove, new ActionEditor(step, devices, false) } });
		}
	}
}
