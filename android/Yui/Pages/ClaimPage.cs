using Kitepon.LoginBilling;
using Yui.Core;
using Yui.Services;

namespace Yui.Pages;

/// <summary>Move a home of the old login to this entry: prove the old login once (Google, or e-mail and password). Shown once, right after a fresh start and before the home exists; "あとで" starts a new home.</summary>
public sealed class ClaimPage : ContentPage
{
	public ClaimPage()
	{
		var email = Theme.Raw(new Entry { Keyboard = Keyboard.Email });
		var password = Theme.Raw(new Entry { IsPassword = true });
		var progress = new ActivityIndicator { IsVisible = false };
		var status = new Label { TextColor = Theme.Danger };
		var form = new VerticalStackLayout { Spacing = 10 };
		var google = Theme.Primary("Googleで確かめる");
		google.Clicked += async (_, _) => await Claim(form, progress, status, async () =>
		{
			var (token, nonce) = await GoogleToken.GetAsync(Ui.Activity);
			await Account.Current.Api.ClaimGoogleAsync(token, nonce);
		});
		var mail = Theme.Secondary("メールとパスワードで確かめる");
		mail.Clicked += async (_, _) => await Claim(form, progress, status, () => Account.Current.Api.ClaimPasswordAsync(email.Text?.Trim() ?? "", password.Text ?? ""));
		var later = Theme.Secondary("あとで（新しく始める）");
		later.Clicked += async (_, _) => await Ui.RunInlineAsync(form, progress, status, Enter);
		foreach (var view in new View[]
		{
			Ui.Title("前の結のデータを引き継ぐ"),
			Ui.Note("以前、GoogleかAppleかメールで結にログインしていた方は、そのログインを一度だけ確かめて、家のデータをこのアカウントに移せます。移したあと、前のログインは結のサーバーから消えます。Appleでログインしていた方は、iPhoneやMacの結から引き継げます。"),
			google, Theme.Field("メールアドレス", email), Theme.Field("パスワード", password), mail, later, progress, status,
		}) form.Children.Add(view);
		Content = new ScrollView { Content = new VerticalStackLayout { Padding = 16, Children = { form } } };
	}

	private static Task Enter() => MainThread.InvokeOnMainThreadAsync(async () =>
	{
		await Account.Current.EnterHomeAsync();
		Application.Current!.Windows[0].Page = new TabsPage();
	});

	/// <summary>A refusal (403 proof, 404 closed or none, 409, 503) is an inline sentence: nothing is dropped and the person can retry or choose あとで.</summary>
	private async Task Claim(VisualElement form, ActivityIndicator progress, Label status, Func<Task> call) => await Ui.RunInlineAsync(form, progress, status, async () =>
	{
		try { await call(); }
		catch (LoginBillingException e) when (e.Code == "cancelled") { return; }
		await DisplayAlertAsync("引き継ぎました", "前の家のデータが、このアカウントに移りました。", "OK");
		await Enter();
	});
}
