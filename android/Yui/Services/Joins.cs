using Yui.Core;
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
			status.Text = AppStrings.T("join.errUnreadable");
			return;
		}

		var account = Account.Current;
		if ((await account.Api.MeAsync()).Role != "parent")
		{
			status.Text = Ui.NotParent;
			return;
		}

		if (account.Local.KeptSignIn() is null)
		{
			var pick = await page.DisplayActionSheetAsync(AppStrings.T("join.chooseLoginAccount"), AppStrings.T("common.stopAction"), null, "Apple", "Google");
			if (pick is not ("Apple" or "Google")) { status.Text = AppStrings.T("join.loginCancelled"); return; }
			await account.SignInAsync(Ui.Activity, pick.ToLowerInvariant());
		}
		var answered = await account.Local.AnswerAsync(Ui.Activity, text, async (string? role) =>
			await MainThread.InvokeOnMainThreadAsync(() => page.DisplayAlertAsync(
				role == "parent" ? AppStrings.T("join.takeOverTitle") : AppStrings.T("join.confirmAdmitTitle"),
				role == "parent" ? AppStrings.T("join.confirmTakeOverBody") : AppStrings.T("join.confirmAdmitBody"),
				AppStrings.T("common.allow"), AppStrings.T("common.stopAction"))));
		switch (answered.Answered)
		{
			case LocalAnswered.Taken:
				status.Text = AppStrings.T("join.admitDone");
				break;
			case LocalAnswered.NoPurchase:
				status.Text = AppStrings.T("join.noSubTold");
				break;
			case LocalAnswered.Declined:
				status.Text = AppStrings.T("join.admitCancelled");
				break;
			case LocalAnswered.ReturnLink:
				await Clipboard.SetTextAsync(answered.ReturnLink);
				var cause = Ui.LibraryWords(answered.Cause ?? "");
				status.Text = (cause is null ? "" : cause + "\n") + AppStrings.T("join.replyLinkCopied");
				break;
		}
	}
}
