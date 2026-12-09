using Yui.Services;

namespace Yui.Pages;

public sealed class TabsPage : TabbedPage
{
	public TabsPage()
	{
		Children.Add(new HomePage { Title = "ホーム" });
		Children.Add(new SettingsPage { Title = "設定" });
	}

	// A join link opens the same Settings screen as scanning or pasting it.
	protected override void OnAppearing()
	{
		base.OnAppearing();
		Joins.Handler = async text =>
		{
			if (!Joins.IsAnswerable(text)) return;
			CurrentPage = Children.Single(page => page is SettingsPage);
			await Navigation.PushModalAsync(new AdmitPage(text));
		};
	}

	protected override void OnDisappearing()
	{
		base.OnDisappearing();
		Joins.Handler = null;
	}
}
