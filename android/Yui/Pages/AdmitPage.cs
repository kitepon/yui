using Android.Gms.Extensions;
using Xamarin.Google.MLKit.Vision.Barcode.Common;
using Xamarin.Google.MLKit.Vision.CodeScanner;
using Yui.Services;

namespace Yui.Pages;

/// <summary>The parent uses this Settings screen to scan a QR or paste its text.</summary>
public sealed class AdmitPage : ContentPage
{
	private readonly Entry code = Theme.Raw(new Entry { Placeholder = "参加コード（リンク）を貼り付け" });
	private readonly VerticalStackLayout actions = new() { Spacing = 10 };
	private readonly ActivityIndicator progress = new() { IsVisible = false };
	private readonly Label status = new();

	public AdmitPage(string? incomingCode = null)
	{
		code.Text = incomingCode;
		var scan = Theme.Primary("QRを読み取る");
		scan.Clicked += async (_, _) => await Run(async () =>
		{
			var options = new GmsBarcodeScannerOptions.Builder().SetBarcodeFormats(Barcode.FormatQrCode).Build();
			string? text;
			try { text = (await GmsBarcodeScanning.GetClient(Ui.Activity, options).StartScan().AsAsync<Barcode>()).RawValue; }
			catch (OperationCanceledException) { return; }
			if (text is not null) await Joins.AnswerAsync(this, text, status);
		});
		var paste = Theme.Secondary("貼り付けたコードを読み取る");
		paste.Clicked += async (_, _) => await Run(() => Joins.AnswerAsync(this, code.Text?.Trim() ?? "", status));
		var replace = Theme.Secondary("復旧後に端末を置き換える");
		replace.Clicked += async (_, _) => await Run(async () =>
		{
			var link = await Account.Current.Local.AnswerReplacementCodeAsync(Ui.Activity, code.Text?.Trim() ?? "", role =>
				MainThread.InvokeOnMainThreadAsync(() => DisplayAlertAsync(
					role == "parent" ? "管理を引き継ぐ" : "端末を置き換える",
					role == "parent" ? "この端末の管理端末としての役目を、相手の端末に渡します。" : "相手の端末をこの家の追加端末として追加します。",
					"許可する", "やめる")));
			if (link is null) return;
			await Clipboard.SetTextAsync(link.ToString());
			status.Text = "返信リンクをコピーしました。置き換える端末で開いてください。";
		});
		foreach (var view in new View[] { scan, Theme.Field("参加コード（リンク）", code), paste, replace }) actions.Children.Add(view);

		var close = Theme.Secondary("閉じる");
		close.Clicked += async (_, _) => await Navigation.PopModalAsync();
		var intro = Account.Current.Local.KeptSignIn() is null
			? "最初に端末を追加するときは、Apple か Google を選んでログインしてください。参加する端末と同じアカウントを使います。"
			: "追加したい端末の結に出るQRを読み取るか、コピーしたコードを貼り付けてください。";
		Content = new ScrollView
		{
			Content = new VerticalStackLayout
			{
				Spacing = 10, Padding = 16,
				Children = { Ui.Title("他の端末を追加"), Ui.Note(intro), actions, progress, status, close },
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
