using Kitepon.LoginBilling;

namespace Yui.Services;

/// <summary>Join codes and links: the phone that already has a key answers them, the wanting phone takes the return link. The visible page sets Handler; a link that arrives earlier waits in Pending.</summary>
public static class Joins
{
	private static Func<string, Task>? handler;
	private static string? pending;

	public static Func<string, Task>? Handler
	{
		get => handler;
		set
		{
			handler = value;
			if (value is not null && pending is { } text) { pending = null; _ = value(text); }
		}
	}

	/// <summary>A tapped link (App Link intent).</summary>
	public static void Arrived(string text)
	{
		if (handler is { } h) _ = MainThread.InvokeOnMainThreadAsync(() => h(text));
		else pending = text;
	}

	public static bool IsReturnLink(string text) => text.Contains("#lbr1:", StringComparison.Ordinal);
	public static bool IsAnswerable(string text) => LocalForm.IsLibraryQR(text) || text.Contains("#lbc1:", StringComparison.Ordinal);

	/// <summary>This phone answers a QR or a join code: the person confirms, then the library sends the answer.</summary>
	public static async Task AnswerAsync(Page page, string text, Label status)
	{
		if (!IsAnswerable(text))
		{
			status.Text = "結の参加用のQRやコードを読み取ってください。";
			return;
		}

		var account = Account.Current;
		if ((await account.Api.MeAsync())?.Role != "parent")
		{
			status.Text = "管理端末の「接続」タブから、このQRまたはコードを読み取ってください。";
			return;
		}

		if (account.Local.KeptSignIn() is null)
		{
			var pick = await page.DisplayActionSheetAsync("ログインに使うアカウント", "やめる", null, "Apple", "Google");
			if (pick is not ("Apple" or "Google")) { status.Text = "ログインを取り消しました。"; return; }
			await account.SignInAsync(Ui.Activity, pick.ToLowerInvariant());
		}
		var answered = await account.Local.AnswerAsync(Ui.Activity, text, async (string? role) =>
			await MainThread.InvokeOnMainThreadAsync(() => page.DisplayAlertAsync(
				role == "parent" ? "管理を引き継ぐ" : "端末を参加させる",
				role == "parent" ? "この端末の管理端末としての役目を、相手の端末に渡します。" : "この端末のホームに、相手の端末を参加させます。心当たりのある端末だけ許可してください。",
				"許可する", "やめる")));
		switch (answered.Answered)
		{
			case LocalAnswered.Taken:
				status.Text = "相手の端末が受け取りました。";
				break;
			case LocalAnswered.NoPurchase:
				status.Text = "この端末に購読がないと相手の端末に伝えました。";
				break;
			case LocalAnswered.Declined:
				status.Text = "追加を取り消しました。";
				break;
			case LocalAnswered.ReturnLink:
				await Clipboard.SetTextAsync(answered.ReturnLink);
				var cause = LocalWords.Ja(answered.Cause ?? "");
				status.Text = (cause is null ? "" : cause + "\n") + "返信リンクをコピーしました。参加したい端末で開いてください。";
				break;
		}
	}
}
