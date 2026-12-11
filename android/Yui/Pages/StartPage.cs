using Kitepon.LoginBilling;
using Yui.Services;

namespace Yui.Pages;

/// <summary>Layer 1: start through Google Play or join an existing home.</summary>
public sealed class StartPage : ContentPage
{
	private readonly Label price = Ui.Note("Google Play から価格を取得しています…");

	public StartPage()
	{
		var start = new Button { Text = "この端末で始める・再開する" };
		var progress = new ActivityIndicator { IsVisible = false };
		var status = new Label();
		var join = new Button { Text = "別の端末から参加する" };
		join.Clicked += (_, _) => Application.Current!.Windows[0].Page = new JoinPage(handOver: false);
		var choices = new VerticalStackLayout
		{
			Spacing = 10,
			Children =
			{
				start, price, join, progress, status,
			},
		};
		start.Clicked += async (_, _) => await Ui.RunInlineAsync(choices, progress, status, async () =>
		{
			if (await Account.Current.StartHereAsync(Ui.Activity))
				Application.Current!.Windows[0].Page = new TabsPage();
			else
				status.Text = "購入は完了していません。続けるには、もう一度お試しください。";
		});

		var terms = new Button { Text = "利用規約" };
		terms.Clicked += async (_, _) => await Launcher.OpenAsync(Account.PublicOrigin + "/terms");
		var privacy = new Button { Text = "プライバシー" };
		privacy.Clicked += async (_, _) => await Launcher.OpenAsync(Account.PublicOrigin + "/privacy");
		Content = new ScrollView
		{
			Content = new VerticalStackLayout
			{
				VerticalOptions = LayoutOptions.Center,
				Spacing = 12,
				Padding = 24,
				Children =
				{
					new Label { Text = "結", FontSize = 40, HorizontalTextAlignment = TextAlignment.Center },
					choices,
					Ui.Note("個人情報は保存しません。全端末を失うと家のデータは復元できません。\n購読は Google Play で復元できます。"),
					new HorizontalStackLayout { Spacing = 8, Children = { terms, privacy } },
				},
			},
		};
	}

	protected override async void OnAppearing()
	{
		base.OnAppearing();
		try
		{
			var offer = (await Account.Current.SubscriptionOffersAsync()).FirstOrDefault(o => o.BasePlanId == Account.MonthlyBasePlan);
			price.Text = offer is null ? "Google Play から月額プランを取得できませんでした。" : "月額 " + offer.Phases.Last().FormattedPrice + (offer.Phases.Any(p => p.PriceMicros == 0) ? "（対象の方は初回無料）" : "");
		}
		catch (Exception e) when (e is LoginBillingException or HttpRequestException) { price.Text = Ui.Describe(e); }
	}
}
