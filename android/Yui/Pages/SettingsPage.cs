using System.Text.Json;
using Kitepon.LoginBilling;
using Yui.Core;
using Yui.Services;

namespace Yui.Pages;

/// <summary>Vendor keys and sync, the subscription, the Alexa link code, export, sign-out and deletion.</summary>
public sealed class SettingsPage : ContentPage
{
	private static readonly (string Key, string Label)[] Fields =
	[
		("natureToken", "Nature Remo アクセストークン"), ("switchbotToken", "SwitchBot トークン"), ("switchbotSecret", "SwitchBot シークレット"),
		("tuyaAccessId", "Smart Life Access ID"), ("tuyaSecret", "Smart Life Secret"), ("tuyaUid", "Smart Life UID"),
	];
	private static readonly (string Id, string Label)[] Regions = [("auto", "自動"), ("us", "America"), ("eu", "Europe"), ("jp", "Japan"), ("we", "Western Europe"), ("in", "India"), ("cn", "China")];

	private readonly Dictionary<string, Entry> entries = [];
	private readonly Picker region = new() { Title = "Smart Life のデータセンター", ItemsSource = Regions.Select(r => r.Label).ToList(), SelectedIndex = 0 };
	private readonly VerticalStackLayout subscription = new() { Spacing = 8 };
	private readonly Label subscriptionStatus = new();
	private readonly Label codeLabel = new() { FontSize = 28, FontAttributes = FontAttributes.Bold };
	private readonly VerticalStackLayout devices = new() { Spacing = 8 };
	private readonly Label roleStatus = new();
	private readonly Label deviceStatus = new();
	private readonly ActivityIndicator deviceProgress = new() { IsVisible = false };
	private readonly ActivityIndicator subscriptionProgress = new() { IsVisible = false };
	private readonly Button addDevice;
	private readonly Button handOver;
	private readonly Button recover;
	private readonly Button signOutOthers;
	private readonly Label backup;
	private readonly VerticalStackLayout body = new() { Spacing = 10, Padding = 16 };

	public SettingsPage()
	{
		addDevice = Button("他の端末を追加", () => Navigation.PushModalAsync(new AdmitPage()));
		handOver = Button("今の親から役目を引き継ぐ", () => Navigation.PushModalAsync(new JoinPage(handOver: true)));
		recover = Button("親の端末を失った（この端末を親にする）", Recover);
		signOutOthers = Button("他の端末をログアウト", SignOutOthers);
		backup = Ui.Note("親の端末を失っても家を使い続けられるよう、予備の端末を子として登録しておくことをおすすめします。");
		addDevice.IsVisible = handOver.IsVisible = recover.IsVisible = signOutOthers.IsVisible = backup.IsVisible = false;
		body.Children.Add(Ui.Title("家電とつなぐ"));
		body.Children.Add(Ui.Note("認証情報は結のサーバーに暗号化して保存されます。この端末には残りません。"));
		foreach (var (key, label) in Fields)
		{
			entries[key] = new Entry { Placeholder = label, IsPassword = true };
			body.Children.Add(entries[key]);
		}
		body.Children.Add(region);
		body.Children.Add(Action("認証情報を保存", Save).Row);
		foreach (var (id, label) in new[] { ("nature", "Nature Remo"), ("switchbot", "SwitchBot"), ("smartlife", "Smart Life") })
			body.Children.Add(Action(label + " を同期", _ => Account.Current.Api.SyncAsync(id)).Row);

		body.Children.Add(Ui.Title("購読"));
		body.Children.Add(subscriptionStatus);
		body.Children.Add(subscription);
		body.Children.Add(subscriptionProgress);

		body.Children.Add(Ui.Title("Alexa"));
		body.Children.Add(Ui.Note("Alexaのアプリでスキルを有効にし、出てきた画面にこのコードを入力します。10分だけ使えます。"));
		body.Children.Add(codeLabel);
		body.Children.Add(Action("リンクコードを出す", MakeCode).Row);

		body.Children.Add(Ui.Title("他の端末"));
		foreach (var view in new View[] { roleStatus, backup, addDevice, signOutOthers, handOver, recover, deviceProgress, deviceStatus })
			devices.Children.Add(view);
		body.Children.Add(devices);
		body.Children.Add(Button("前の結のデータを引き継ぐ", () => Navigation.PushModalAsync(new ClaimPage())));

		body.Children.Add(Ui.Title("データ"));
		body.Children.Add(Action("データを書き出す", Export).Row);

		body.Children.Add(Ui.Title("アカウント"));
		body.Children.Add(Action("ログアウト", SignOut).Row);
		var delete = Action("アカウントを削除", Delete);
		delete.Button.TextColor = Colors.OrangeRed;
		body.Children.Add(delete.Row);
		Content = new ScrollView { Content = body };
	}

	protected override async void OnAppearing()
	{
		base.OnAppearing();
		await Task.WhenAll(LoadSubscription(), Ui.RunInlineAsync(devices, deviceProgress, deviceStatus, async () =>
		{
			var role = (await Account.Current.Api.MeAsync())?.Role;
			var parent = role == "parent";
			var child = role == "child";
			addDevice.IsVisible = signOutOthers.IsVisible = backup.IsVisible = parent;
			handOver.IsVisible = recover.IsVisible = child;
			roleStatus.Text = parent ? "この端末は親です。" : child ? "この端末は子です。" : "この端末の役割を確認できませんでした。";
		}));
	}

	/// <summary>Child to parent (contract 1.69 c): only a child sees the button; the prior parent devices are signed out.</summary>
	private Task Recover() => Ui.RunInlineAsync(devices, deviceProgress, deviceStatus, async () =>
	{
		if (!await DisplayAlertAsync("この端末を親にする", "親の端末をなくした場合だけ使います。もう一度ログインして、この端末の鍵を結んだアカウントと同じか確かめます。以前の親の端末はログアウトされ、ほかの子の端末はそのまま残ります。", "続ける", "やめる")) return;
		await Account.Current.RecoverParentAsync(Ui.Activity);
		Ui.Restart();
	});

	private Task SignOutOthers() => Ui.RunInlineAsync(devices, deviceProgress, deviceStatus, async () =>
	{
		if (!await DisplayAlertAsync("他の端末をログアウト", "この端末以外の端末は家に入り直す必要があります。", "ログアウトする", "やめる")) return;
		await Account.Current.SignOutOthersAsync();
		deviceStatus.Text = "他の端末をログアウトしました。";
	});

	private static Button Button(string text, Func<Task> click)
	{
		var b = new Button { Text = text };
		b.Clicked += async (_, _) => await click();
		return b;
	}

	/// <summary>A button with its spinner and its error beside it (not an alert); a 401 still returns to the start.</summary>
	private static (Button Button, View Row) Action(string text, Func<Label, Task> work)
	{
		var b = new Button { Text = text };
		var spin = new ActivityIndicator { IsVisible = false };
		var note = new Label { FontSize = 13 };
		b.Clicked += async (_, _) => await Ui.RunInlineAsync(b, spin, note, () => work(note), restartOnGone: true);
		return (b, new VerticalStackLayout { Spacing = 4, Children = { new HorizontalStackLayout { Spacing = 8, Children = { b, spin } }, note } });
	}

	private async Task Save(Label note)
	{
		var fields = entries.Where(e => !string.IsNullOrWhiteSpace(e.Value.Text)).ToDictionary(e => e.Key, e => e.Value.Text.Trim());
		if (region.SelectedIndex > 0) fields["tuyaRegion"] = Regions[region.SelectedIndex].Id;
		if (fields.Count == 0) { note.Text = "入力がありません。"; return; }
		await Account.Current.Api.SaveCredentialsAsync(fields);
		foreach (var e in entries.Values) e.Text = "";
		note.Text = "保存しました。必要なサービスを同期してください。";
	}

	private Task LoadSubscription() => Ui.RunInlineAsync(subscription, subscriptionProgress, subscriptionStatus, RefreshSubscriptionAsync);

	private async Task RefreshSubscriptionAsync()
	{
		subscription.Children.Clear();
		var account = Account.Current;
		var own = await account.Local.OwnPurchasesAsync();
		var paid = own.Any(p => p.Products.Contains(Account.ProductId));
		subscriptionStatus.Text = (paid ? "購読中です。" : "購読していません。") + (PaidDate.LastError is { } err ? "\n支払い期日を結のサーバーに送れていません: " + err : "");
		if (paid)
		{
			subscription.Children.Add(Button("購読を管理（Google Play）", () => Launcher.OpenAsync($"https://play.google.com/store/account/subscriptions?sku={Account.ProductId}&package={Account.AppId}")));
			return;
		}
		foreach (var offer in await account.SubscriptionOffersAsync())
		{
			var phase = offer.Phases.Last();
			var label = (offer.BasePlanId == Account.AnnualBasePlan ? "年額 " : "月額 ") + phase.FormattedPrice;
			subscription.Children.Add(Button(label + " で購読", () => Ui.RunInlineAsync(subscription, subscriptionProgress, subscriptionStatus, async () =>
			{
				var purchase = await account.Local.PurchaseAsync(Ui.Activity, Account.ProductId, offer.OfferToken);
				if (purchase is null)
				{
					subscriptionStatus.Text = "購入は完了していません。";
					return;
				}
				if (!purchase.Products.Contains(Account.ProductId))
					throw new YuiApiException(502, "Google Play の購入内容を確認できませんでした。");
				await PaidDate.ReportPurchaseAsync(account);
				await RefreshSubscriptionAsync();
			})));
		}
		subscription.Children.Add(Button("購読を復元", () => Ui.RunInlineAsync(subscription, subscriptionProgress, subscriptionStatus, async () =>
		{
			await PaidDate.ReportAsync();
			await RefreshSubscriptionAsync();
		})));
	}

	private async Task MakeCode(Label _) => codeLabel.Text = (await Account.Current.Api.MakeLinkCodeAsync()).Code;

	private async Task Export(Label _)
	{
		var json = await Account.Current.Api.ExportAsync();
		var path = Path.Combine(FileSystem.CacheDirectory, "yui-export.json");
		await File.WriteAllTextAsync(path, json);
		await Share.Default.RequestAsync(new ShareFileRequest("結のデータ", new ShareFile(path)));
	}

	private const string LastDevice = "この端末が最後の1台なら、ログアウトすると結のサーバーから家のデータが今すぐ消えます。";

	private async Task SignOut(Label _)
	{
		if (!await DisplayAlertAsync("ログアウト", LastDevice + "\n新しい端末では、新しく始めるか、この端末から参加します。", "ログアウト", "やめる")) return;
		await Account.Current.SignOutAsync();
		Ui.Restart();
	}

	private async Task Delete(Label _)
	{
		if (!await DisplayAlertAsync("アカウントを削除", "家のデータ、Alexaとのつながり、他の端末の鍵をすべて消します。元に戻せません。購読は、Google Play で別に解約してください。", "削除する", "やめる")) return;
		await Account.Current.DeleteAccountAsync();
		Ui.Restart();
	}
}
