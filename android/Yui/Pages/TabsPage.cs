using Yui.Core;
using Yui.Services;

namespace Yui.Pages;

/// <summary>The four tabs of the Apple app: 家 (rooms and devices), 場面 (scenes, automations, device groups), 分析, 接続 (settings). Each tab has its own navigation stack.</summary>
public sealed class TabsPage : TabbedPage
{
	public TabsPage()
	{
		BarBackgroundColor = Theme.Surface;
		SelectedTabColor = Theme.Accent;
		UnselectedTabColor = Theme.Muted;
		Children.Add(Tab(new HomePage(), AppStrings.T("tabs.home")));
		Children.Add(Tab(new ScenesPage(), AppStrings.T("tabs.scenes")));
		Children.Add(Tab(new AnalysisPage(), AppStrings.T("tabs.analysis")));
		Children.Add(Tab(new SettingsPage(), AppStrings.T("tabs.settings")));
	}

	private static NavigationPage Tab(Page root, string title)
	{
		root.Title = title;
		return new NavigationPage(root) { Title = title, BarBackgroundColor = Theme.Surface, BarTextColor = Theme.Fg };
	}

	// A join link opens the same Settings screen as scanning or pasting it.
	protected override void OnAppearing()
	{
		base.OnAppearing();
		Joins.Handler = async text =>
		{
			if (!Joins.IsAnswerable(text)) return;
			var settings = Children.Single(page => page is NavigationPage { RootPage: SettingsPage });
			CurrentPage = settings;
			await settings.Navigation.PushModalAsync(new AdmitPage(text));
		};
	}

	protected override void OnDisappearing()
	{
		base.OnDisappearing();
		Joins.Handler = null;
	}
}
