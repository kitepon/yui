using Kitepon.LoginBilling;
using Yui.Core;
using Yui.Pages;

namespace Yui.Services;

public static class Ui
{
	public static string NotParent => AppStrings.T("join.errNotAdmin");

	/// <summary>The library's own causes: its Japanese words in Japanese, the catalog elsewhere; null for a code it has no words for.</summary>
	public static string? LibraryWords(string code) => AppStrings.Locale == "ja" ? LocalWords.Ja(code) : code switch
	{
		"local_network_denied" => AppStrings.T("join.errLanDenied"),
		"not_answering" => AppStrings.T("join.errNotAnswering"),
		"unreachable_same_wifi" => AppStrings.T("join.errNotSameLan"),
		_ => null,
	};

	/// <summary>The person closed the sign-in themselves: not a failure. "cancelled" is what GoogleToken and the .NET layer throw.</summary>
	private static bool SignInCancelled(LoginBillingException e) => e.Code is "signin_cancelled" or "cancelled";

	public static string Describe(Exception e) => e switch
	{
		YuiApiException y => y.Message,
		LoginBillingException l when SignInCancelled(l) => AppStrings.T("join.loginCancelled"),
		LoginBillingException { Code: "other_account" } => AppStrings.T("join.errOtherAccount"),
		LoginBillingException { Code: "signer_not_parent" } => NotParent,
		LoginBillingException { Code: "billing_unavailable" } => AppStrings.T("error.playConnectFailed"),
		LoginBillingException { Code: "purchase_failed" } => AppStrings.T("error.playPurchaseSheetFailed"),
		LoginBillingException { Code: "unreachable" } => AppStrings.T("error.network"),
		LoginBillingException l => LibraryWords(l.Code) ?? AppStrings.T("error.contactSupport"),
		HttpRequestException => AppStrings.T("error.network"),
		_ => AppStrings.T("error.generic"),
	};

	/// <summary>Runs a screen action. 401 means the key or the entry is gone: back to the start. Any other known failure is shown as it is.</summary>
	public static async Task RunAsync(Page page, Func<Task> work)
	{
		try { await work(); }
		catch (YuiApiException e) when (e.Status == 401 && e.Code != "time_off") { Restart(); }
		catch (LoginBillingException e) when (SignInCancelled(e)) { }
		catch (Exception e) when (e is YuiApiException or LoginBillingException or HttpRequestException)
		{
			await page.DisplayAlertAsync(AppStrings.T("common.failedTitle"), Describe(e), "OK");
		}
	}

	public static async Task RunInlineAsync(VisualElement action, ActivityIndicator progress, Label status, Func<Task> work, bool restartOnGone = false)
	{
		action.IsEnabled = false;
		progress.IsRunning = progress.IsVisible = true;
		status.Text = "";
		try { await work(); }
		catch (YuiApiException e) when (restartOnGone && e.Status == 401 && e.Code != "time_off") { Restart(); }
		catch (Exception e) when (e is YuiApiException or LoginBillingException or HttpRequestException)
		{
			status.Text = Describe(e);
		}
		finally
		{
			progress.IsRunning = progress.IsVisible = false;
			action.IsEnabled = true;
		}
	}

	public static void Restart()
	{
		Account.Current.Forget();
		MainThread.BeginInvokeOnMainThread(() => Application.Current!.Windows[0].Page = new BootPage());
	}

	public static Android.App.Activity Activity => Platform.CurrentActivity ?? throw new InvalidOperationException("no activity");

	public static Label Title(string text) => new() { Text = text, FontSize = 22, FontAttributes = FontAttributes.Bold, Margin = new Thickness(0, 12, 0, 4) };
	public static Label Note(string text) => new() { Text = text, FontSize = 13, TextColor = Theme.Muted };
}
