using Yui.Core;
using Android.Gms.Extensions;
using Xamarin.Google.MLKit.Vision.Barcode.Common;
using Xamarin.Google.MLKit.Vision.CodeScanner;
using Yui.Services;

namespace Yui.Pages;

/// <summary>The parent uses this Settings screen to scan a QR or paste its text.</summary>
public sealed class AdmitPage : ContentPage
{
	private readonly Entry code = Theme.Raw(new Entry { Placeholder = AppStrings.T("join.pasteCode") });
	private readonly VerticalStackLayout actions = new() { Spacing = 10 };
	private readonly ActivityIndicator progress = new() { IsVisible = false };
	private readonly Label status = new();

	public AdmitPage(string? incomingCode = null)
	{
		code.Text = incomingCode;
		var scan = Theme.Primary(AppStrings.T("join.scanQr"));
		scan.Clicked += async (_, _) => await Run(async () =>
		{
			var options = new GmsBarcodeScannerOptions.Builder().SetBarcodeFormats(Barcode.FormatQrCode).Build();
			string? text;
			try { text = (await GmsBarcodeScanning.GetClient(Ui.Activity, options).StartScan().AsAsync<Barcode>()).RawValue; }
			catch (OperationCanceledException) { return; }
			if (text is not null) await Joins.AnswerAsync(this, text, status);
		});
		var paste = Theme.Secondary(AppStrings.T("join.submitCode"));
		paste.Clicked += async (_, _) => await Run(() => Joins.AnswerAsync(this, code.Text?.Trim() ?? "", status));
		var replace = Theme.Secondary(AppStrings.T("join.replaceAfterRecovery"));
		replace.Clicked += async (_, _) => await Run(async () =>
		{
			var link = await Account.Current.Local.AnswerReplacementCodeAsync(Ui.Activity, code.Text?.Trim() ?? "", role =>
				MainThread.InvokeOnMainThreadAsync(() => DisplayAlertAsync(
					role == "parent" ? AppStrings.T("join.takeOverTitle") : AppStrings.T("join.replaceAfterRecovery"),
					role == "parent" ? AppStrings.T("join.confirmTakeOverBody") : AppStrings.T("join.confirmAdmitBody"),
					AppStrings.T("common.allow"), AppStrings.T("common.stopAction"))));
			if (link is null) return;
			await Clipboard.SetTextAsync(link.ToString());
			status.Text = AppStrings.T("join.replyLinkCopied");
		});
		foreach (var view in new View[] { scan, Theme.Field(AppStrings.T("join.pasteCode"), code), paste, replace }) actions.Children.Add(view);

		var close = Theme.Secondary(AppStrings.T("common.close"));
		close.Clicked += async (_, _) => await Navigation.PopModalAsync();
		var intro = Account.Current.Local.KeptSignIn() is null
			? AppStrings.T("join.admitFirstPrompt")
			: AppStrings.T("join.admitInstructions");
		Content = new ScrollView
		{
			Content = new VerticalStackLayout
			{
				Spacing = 10, Padding = 16,
				Children = { Ui.Title(AppStrings.T("join.admitTitle")), Ui.Note(intro), actions, progress, status, close },
			},
		};
	}

	private Task Run(Func<Task> work) => Ui.RunInlineAsync(actions, progress, status, work);

	protected override void OnAppearing()
	{
		base.OnAppearing();
		Joins.Handler = text =>
		{
			if (Joins.IsAnswerable(text)) code.Text = text;
			return Task.CompletedTask;
		};
	}

	protected override void OnDisappearing()
	{
		base.OnDisappearing();
		Joins.Handler = null;
	}
}
