using Kitepon.LoginBilling;
using QRCoder;
using Yui.Services;

namespace Yui.Pages;

/// <summary>The child join screen and the separate hand-over request in Settings share the QR display.</summary>
public sealed class JoinPage : ContentPage
{
	private readonly bool handOver;
	private LocalRequest? request;
	private bool finishing;
	private readonly Image qr = new() { HeightRequest = 240, WidthRequest = 240, HorizontalOptions = LayoutOptions.Center };
	private readonly Editor code = new() { FontSize = 11, IsReadOnly = true, HeightRequest = 72 };
	private readonly Button makeCode = new() { Text = "離れた端末用のコードを作る" };
	private readonly ActivityIndicator progress = new() { IsVisible = false };
	private readonly Label status = new();
	private readonly VerticalStackLayout choice = new() { Spacing = 10 };
	private readonly VerticalStackLayout result = new() { Spacing = 8, IsVisible = false };

	public JoinPage(bool handOver)
	{
		this.handOver = handOver;
		if (handOver)
		{
			var start = new Button { Text = "親の引き継ぎ用QRを出す" };
			start.Clicked += async (_, _) => await RequestAsync(Account.Current.Local.KeptSignIn()?.Provider);
			choice.Children.Add(start);
		}
		else
		{
			foreach (var (provider, text) in new[] { ("apple", "Appleで参加する"), ("google", "Googleで参加する") })
			{
				var button = new Button { Text = text };
				button.Clicked += async (_, _) => await RequestAsync(provider);
				choice.Children.Add(button);
			}
		}

		var copy = new Button { Text = "コードをコピー" };
		copy.Clicked += async (_, _) => await Clipboard.SetTextAsync(code.Text);
		makeCode.Clicked += async (_, _) => await Ui.RunInlineAsync(makeCode, progress, status, async () =>
		{
			if (request is not { } active) return;
			code.Text = await active.BoundCodeAsync(Ui.Activity);
			status.Text = "このコードを親の端末に貼り付けてください。返信リンクを受け取ったら、この端末で開きます。";
		});
		foreach (var view in new View[] { qr, code, copy, makeCode }) result.Children.Add(view);

		var close = new Button { Text = "戻る" };
		close.Clicked += async (_, _) =>
		{
			if (handOver) await Navigation.PopModalAsync();
			else Ui.Restart();
		};
		Content = new ScrollView
		{
			Content = new VerticalStackLayout
			{
				Spacing = 10, Padding = 16,
				Children =
				{
					Ui.Title(handOver ? "親の役目を引き継ぐ" : "別の端末から参加する"),
					Ui.Note(handOver
						? "現在の親の端末で「他の端末を追加」を開き、下のQRを読み取ってください。"
						: "親の端末で使っている Apple または Google アカウントを選んでください。"),
					choice, progress, status, result, close,
				},
			},
		};
	}

	protected override void OnAppearing()
	{
		base.OnAppearing();
		Joins.Handler = async link =>
		{
			if (!Joins.IsReturnLink(link)) return;
			await Ui.RunInlineAsync(result, progress, status, async () =>
				await Finish(await Account.Current.Local.TakeAsync(link)));
		};
	}

	private async Task RequestAsync(string? provider)
	{
		if (provider is null)
		{
			status.Text = "この端末の参加に使ったアカウントを確認できません。";
			return;
		}

		await Ui.RunInlineAsync(choice, progress, status, async () =>
		{
			request?.Dispose();
			request = null;
			request = await Account.Current.Local.MakeRequestAsync(Ui.Activity, provider, handOver);
			var png = new PngByteQRCode(new QRCodeGenerator().CreateQrCode(request.Qr, QRCodeGenerator.ECCLevel.M)).GetGraphic(8);
			qr.Source = ImageSource.FromStream(() => new MemoryStream(png));
			code.Text = request.Qr;
			choice.IsVisible = false;
			result.IsVisible = true;
			status.Text = "親の端末で、設定の「他の端末を追加」を開いてQRを読み取ります。購入に使うカメラ付きスマートフォンがおすすめです。コピーしたコードを貼り付けてもかまいません。両方の端末を同じネットワーク（同じLAN）につないでください。";
		});

		if (request is not { } active) return;
		try { await Finish(await active.AwaitOutcomeAsync()); }
		catch (Exception e) when (e is LoginBillingException or Core.YuiApiException or HttpRequestException)
		{
			if (request != active) return;
			status.Text = Ui.Describe(e);
			active.Dispose();
			request = null;
			choice.IsVisible = true;
			result.IsVisible = false;
		}
	}

	protected override void OnDisappearing()
	{
		base.OnDisappearing();
		Joins.Handler = null;
		request?.Dispose();
		request = null;
	}

	private async Task Finish(LocalOutcome outcome)
	{
		if (finishing) return;
		if (outcome.Add is not { } add)
		{
			status.Text = "参加の許可を確認できませんでした。QRを出し直してください。";
			choice.IsVisible = true;
			result.IsVisible = false;
			return;
		}

		finishing = true;
		progress.IsRunning = progress.IsVisible = true;
		status.Text = handOver ? "親の役目を引き継いでいます…" : "家に参加しています…";
		try
		{
			await Account.Current.SendAddAsync(add);
			if (handOver) await Navigation.PopModalAsync();
			Ui.Restart();
		}
		finally
		{
			finishing = false;
			progress.IsRunning = progress.IsVisible = false;
		}
	}
}
