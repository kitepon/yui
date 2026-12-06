using Yui.Services;

namespace Yui.Pages;

/// <summary>Layer 1: the parent signs in with Google and starts a home; a person who already has one on another device (iPhone, Mac, another phone) joins from layer 2 without signing in first.</summary>
public sealed class SignInPage : ContentPage
{
	public SignInPage()
	{
		var button = new Button { Text = "Googleでログイン" };
		button.Clicked += async (_, _) => await Ui.RunAsync(this, async () =>
		{
			await Account.Current.SignInAndStartAsync(Ui.Activity);
			Ui.Restart();
		});
		var join = new Button { Text = "別の端末から参加する" };
		join.Clicked += (_, _) => Application.Current!.Windows[0].Page = new JoinPage(handOver: false);
		var takeOver = new Button { Text = "別の端末から引き継ぐ" };
		takeOver.Clicked += (_, _) => Application.Current!.Windows[0].Page = new JoinPage(handOver: true);
		Content = new VerticalStackLayout
		{
			VerticalOptions = LayoutOptions.Center, Spacing = 16, Padding = 24,
			Children =
			{
				new Label { Text = "結", FontSize = 40, HorizontalTextAlignment = TextAlignment.Center },
				Ui.Note("結のサーバーはGoogleのアカウントもメールアドレスも持ちません。ログインはこの端末の中で完結します。"),
				button,
				Ui.Note("初回 1 か月無料（無料期間のあとは月額 100 円 / 年額 1,000 円。Google Play でいつでも解約できます）"),
				Ui.Note("すでにiPhone・Mac・ほかのスマホで結を使っている場合は、ログインせずに下のボタンから参加してください。ここでログインすると、別の新しい家ができてしまいます。親の役目を新しい端末に移すときも、下のボタンから引き継いでください。"),
				join, takeOver,
			},
		};
	}
}
