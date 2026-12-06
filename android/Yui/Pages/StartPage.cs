using Yui.Services;

namespace Yui.Pages;

/// <summary>Signed in, but this key is in no entry (a relaunch before the start finished): start a new one. Join and hand-over live on layer 2 of the sign-in screen, not after sign-in.</summary>
public sealed class StartPage : ContentPage
{
	public StartPage()
	{
		var start = new Button { Text = "この端末で新しく始める" };
		start.Clicked += async (_, _) => await Ui.RunAsync(this, async () =>
		{
			await Account.Current.StartHereAsync();
			Ui.Restart();
		});
		Content = new VerticalStackLayout
		{
			VerticalOptions = LayoutOptions.Center, Spacing = 16, Padding = 24,
			Children =
			{
				Ui.Title("はじめる"),
				Ui.Note("この端末はログイン済みですが、まだ家に入っていません。新しく始めます。前の家の中身は、結のサーバーが180日後に消します。結は、それ以外の取り戻し方を用意していません。"),
				start,
			},
		};
	}
}
