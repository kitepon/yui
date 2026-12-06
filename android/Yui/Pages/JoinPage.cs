using QRCoder;
using Yui.Services;

namespace Yui.Pages;

/// <summary>This phone wants to join an entry (or take over as its parent): it shows a QR and a code; the phone that already has a key answers, and the add it returns puts this key in the entry.</summary>
public sealed class JoinPage : ContentPage
{
	private readonly bool handOver;
	private Kitepon.LoginBilling.LocalRequest? request;
	private readonly Image qr = new() { HeightRequest = 280, WidthRequest = 280, HorizontalOptions = LayoutOptions.Center, IsVisible = false };
	private readonly Editor code = new() { FontSize = 11, IsReadOnly = true, AutoSize = EditorAutoSizeOption.TextChanges, IsVisible = false }; // selectable text beside the QR for a device with no camera (contract 1.70 §11.12)
	private readonly Button copy;
	private readonly Label status = new() { Text = "" };
	private readonly VerticalStackLayout choice = new() { Spacing = 10 };

	public JoinPage(bool handOver)
	{
		this.handOver = handOver;
		foreach (var (provider, text) in new[] { ("apple", "Appleで参加する"), ("google", "Googleで参加する") })
		{
			var b = new Button { Text = text };
			b.Clicked += async (_, _) => await RequestAsync(provider);
			choice.Children.Add(b);
		}
		copy = new Button { Text = "参加コードをコピー", IsVisible = false };
		copy.Clicked += async (_, _) => { if (code.Text is { Length: > 0 } t) await Clipboard.SetTextAsync(t); };
		var close = new Button { Text = "戻る" };
		close.Clicked += (_, _) => Ui.Restart();
		Content = new ScrollView
		{
			Content = new VerticalStackLayout
			{
				Spacing = 10, Padding = 16,
				Children =
				{
					Ui.Title(handOver ? "別の端末から引き継ぐ" : "別の端末から参加する"),
					Ui.Note(handOver
						? "前の端末の結で「他の端末を追加」を開き、ここのQRを読み取ってください。親の役目がこの端末に移ります。前の端末と同じネットワーク（同じLAN）につないでおいてください。"
						: "前の端末の結で「他の端末を追加」を開き、ここのQRを読み取ってください。前の端末と同じネットワーク（同じLAN）につないでおいてください。"),
					Ui.Note("参加したい家の親の端末で使っているアカウント（AppleまたはGoogle）を選んでください。"), choice, qr, status, code, copy, close,
				},
			},
		};
	}

	protected override void OnAppearing()
	{
		base.OnAppearing();
		Joins.Handler = async link => await Ui.RunAsync(this, async () =>
		{
			if (!Joins.IsReturnLink(link)) return;
			await Finish(await Account.Current.Local.TakeAsync(link));
		});
	}

	/// <summary>One request per tap, straight from the signed-out state: the library signs in itself for this request.</summary>
	private async Task RequestAsync(string provider)
	{
		await Ui.RunAsync(this, async () =>
		{
			request?.Dispose();
			request = await Account.Current.Local.MakeRequestAsync(Ui.Activity, provider, handOver);
			choice.IsVisible = false;
			qr.IsVisible = copy.IsVisible = code.IsVisible = true;
			var png = new PngByteQRCode(new QRCodeGenerator().CreateQrCode(request.Qr, QRCodeGenerator.ECCLevel.M)).GetGraphic(8);
			qr.Source = ImageSource.FromStream(() => new MemoryStream(png));
			code.Text = await request.BoundCodeAsync(Ui.Activity); // a keyed request has no plain code (contract 1.65)
			status.Text = "親の端末の結で「他の端末を追加」を開き、このQRを読み取ってください。";
			await Finish(await request.AwaitOutcomeAsync());
		});
	}

	protected override void OnDisappearing()
	{
		base.OnDisappearing();
		Joins.Handler = null;
		request?.Dispose();
	}

	private async Task Finish(Kitepon.LoginBilling.LocalOutcome outcome)
	{
		if (outcome.Add is not { } add) { status.Text = "参加できませんでした。もう一度やり直してください。"; return; }
		await Account.Current.SendAddAsync(add);
		Ui.Restart();
	}
}
