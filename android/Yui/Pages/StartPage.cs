using Kitepon.LoginBilling;
using Yui.Core;
using Yui.Services;

namespace Yui.Pages;

/// <summary>Layer 1: start through Google Play or join an existing home. The renewal disclosure sits strictly below both buttons (contract F3): no modal, no checkbox.</summary>
public sealed class StartPage : ContentPage
{
	private readonly Label price = Ui.Note("Google Play から価格を取得しています…");

	public StartPage()
	{
		var start = Theme.Primary("この端末で始める・再開する");
		var progress = new ActivityIndicator { IsVisible = false };
		var status = new Label { TextColor = Theme.Danger };
		var join = Theme.Secondary("別の端末から参加する");
		join.Clicked += (_, _) => Application.Current!.Windows[0].Page = new JoinPage(handOver: false);
		var buttons = new VerticalStackLayout { Spacing = 12, Children = { start, join } };
		start.Clicked += async (_, _) => await Ui.RunInlineAsync(buttons, progress, status, async () =>
		{
			var account = Account.Current;
			var outcome = await account.StartHereAsync(Ui.Activity);
			if (outcome == StartOutcome.Cancelled)
			{
				status.Text = "購入は完了していません。続けるには、もう一度お試しください。";
				return;
			}
			// The claim is offered only on a fresh start, before the paid date makes the home; a resumed entry has its home and the server refuses the claim (entry_has_home).
			Application.Current!.Windows[0].Page = await StartFlow.ClaimFirstAsync(outcome == StartOutcome.Fresh, account.Api, account.EnterHomeAsync) ? new ClaimPage() : new TabsPage();
		});

		Content = new ScrollView
		{
			Content = new VerticalStackLayout
			{
				VerticalOptions = LayoutOptions.Center,
				Spacing = 14,
				Padding = new Thickness(24, 32),
				Children =
				{
					new Border { StrokeThickness = 0, StrokeShape = new Microsoft.Maui.Controls.Shapes.RoundRectangle { CornerRadius = 24 }, HeightRequest = 112, WidthRequest = 112, HorizontalOptions = LayoutOptions.Center, Content = new Image { Source = "yui_lantern.png", Aspect = Aspect.AspectFill } },
					new Label { Text = "結", FontSize = 40, FontAttributes = FontAttributes.Bold, HorizontalTextAlignment = TextAlignment.Center },
					new Label { Text = Disclosure.Tagline, FontSize = 15, TextColor = Theme.Muted, HorizontalTextAlignment = TextAlignment.Center },
					buttons, progress, status,
					price,
					Ui.Note(Disclosure.Renewal),
					Ui.Note(Disclosure.ZeroPii),
					new HorizontalStackLayout
					{
						HorizontalOptions = LayoutOptions.Center,
						Children = { Theme.Link("利用規約", "/terms"), Theme.Link("プライバシーポリシー", "/privacy") },
					},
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
			price.Text = offer is null ? "Google Play から月額プランを取得できませんでした。" : Disclosure.PriceLine(offer.Phases.Last().FormattedPrice, offer.Phases.Any(p => p.PriceMicros == 0));
		}
		catch (Exception e) when (e is LoginBillingException or HttpRequestException) { price.Text = Ui.Describe(e); }
	}

}
