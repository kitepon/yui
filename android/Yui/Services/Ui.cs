using Kitepon.LoginBilling;
using Yui.Core;
using Yui.Pages;

namespace Yui.Services;

public static class Ui
{
	public const string NotParent = "管理端末の「接続」タブから、このQRまたはコードを読み取ってください。";

	public static string Describe(Exception e) => e switch
	{
		YuiApiException y => y.Message,
		LoginBillingException { Code: "other_account" } => "管理端末と同じ Apple または Google アカウントで、もう一度お試しください。",
		LoginBillingException { Code: "signer_not_parent" } => NotParent,
		LoginBillingException { Code: "billing_unavailable" } => "Google Play に接続できません。通信と Google Play の設定を確認してください。",
		LoginBillingException { Code: "purchase_failed" } => "Google Play の購入画面を開けませんでした。もう一度お試しください。",
		LoginBillingException { Code: "unreachable" } => "結のサーバーに接続できません。通信を確かめてください",
		LoginBillingException l => LocalWords.Ja(l.Code) ?? "うまくいきませんでした。通信を確かめて、もう一度お試しください。それでも直らないときは、サポートに連絡してください。",
		HttpRequestException => "結のサーバーに接続できません。通信を確かめてください",
		_ => "うまくいきませんでした。もう一度お試しください。",
	};

	/// <summary>Runs a screen action. 401 means the key or the entry is gone: back to the start. Any other known failure is shown as it is.</summary>
	public static async Task RunAsync(Page page, Func<Task> work)
	{
		try { await work(); }
		catch (YuiApiException e) when (e.Status == 401 && e.Code != "time_off") { Restart(); }
		catch (Exception e) when (e is YuiApiException or LoginBillingException or HttpRequestException)
		{
			await page.DisplayAlertAsync("できませんでした", Describe(e), "OK");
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
