using Kitepon.LoginBilling;
using Yui.Core;
using Yui.Services;

namespace Yui.Pages;

/// <summary>接続: the account and its devices, the subscription (a 追加端末 reads the home's billing), Alexa, vendor connections, data, sign-out, deletion and the legal links.</summary>
public sealed class SettingsPage : ContentPage
{
	private const string AlexaSkillName = "結ホーム";
	private const string AlexaSkillUrl = "https://www.amazon.co.jp/dp/B0HG5VVGYZ";
	private static readonly (string Key, string Label)[] Fields =
	[
		("natureToken", "Nature Remo アクセストークン"), ("switchbotToken", "SwitchBot トークン"), ("switchbotSecret", "SwitchBot シークレット"),
		("tuyaAccessId", "Smart Life Access ID"), ("tuyaSecret", "Smart Life Secret"), ("tuyaUid", "Smart Life UID"),
	];
	private static readonly (string Id, string Label)[] Regions = [("auto", "自動"), ("us", "America"), ("eu", "Europe"), ("jp", "Japan"), ("we", "Western Europe"), ("in", "India"), ("cn", "China")];

	private readonly Dictionary<string, Entry> entries = [];
	private readonly Dictionary<string, Label> saved = [];
	private readonly Dictionary<string, Label> connectorStatus = [];
	private readonly Picker region = new() { Title = "データセンターを選ぶ", ItemsSource = Regions.Select(r => r.Label).ToList(), SelectedIndex = 0 };
	private readonly VerticalStackLayout subscription = new() { Spacing = 8 };
	private readonly Label subscriptionStatus = new();
	private readonly Label codeLabel = new() { FontSize = 28, FontAttributes = FontAttributes.Bold };
	private readonly VerticalStackLayout devices = new() { Spacing = 8 };
	private readonly Label roleStatus = new();
	private readonly Label deviceStatus = new() { TextColor = Theme.Danger };
	private readonly ActivityIndicator deviceProgress = new() { IsVisible = false };
	private readonly ActivityIndicator subscriptionProgress = new() { IsVisible = false };
	private readonly Button addDevice;
	private readonly Button handOver;
	private readonly Button recover;
	private readonly Button leave;
	private readonly Button signOutOthers;
	private readonly Label backup;
	private readonly Label recoverNote;
	private readonly VerticalStackLayout body = new() { Spacing = 12, Padding = 16 };
	private string? role;
	private readonly Label deleteNote = Ui.Note("");
	private HomeSnapshot? home;

	public SettingsPage()
	{
		addDevice = Button("他の端末を追加", () => Navigation.PushModalAsync(new AdmitPage()), primary: true);
		handOver = Button("管理を引き継ぐ", () => Navigation.PushModalAsync(new JoinPage(handOver: true)));
		recover = Button("管理端末に切り替える", Recover);
		recoverNote = Ui.Note("管理端末をなくした・壊れたときは、登録済みの追加端末を管理端末に切り替えられます。以前の管理端末は家から外れます。");
		leave = Button("この家から外れる", LeaveHome, danger: true);
		signOutOthers = Button("他の端末をログアウト", SignOutOthers);
		backup = Ui.Note("管理端末を失っても家を使い続けられるよう、予備の端末を追加端末として登録しておくことをおすすめします。");
		addDevice.IsVisible = handOver.IsVisible = recover.IsVisible = recoverNote.IsVisible = leave.IsVisible = signOutOthers.IsVisible = backup.IsVisible = false;

		body.Children.Add(Ui.Title("接続"));
		body.Children.Add(Ui.Note("認証情報は結のサーバーに暗号化して保存されます。この端末には残りません。"));

		devices.Children.Add(new Label { Text = "端末", FontSize = 13, FontAttributes = FontAttributes.Bold, TextColor = Theme.Muted });
		foreach (var view in new View[] { roleStatus, backup, addDevice, signOutOthers, handOver, recover, recoverNote, leave, deviceProgress, deviceStatus }) devices.Children.Add(view);
		body.Children.Add(Theme.Card(devices));
		body.Children.Add(Section("この結について", subscriptionStatus, subscription, subscriptionProgress));

		var alexa = Theme.Primary(AlexaSkillName + "を有効にする");
		alexa.Clicked += async (_, _) => await Launcher.OpenAsync(AlexaSkillUrl);
		body.Children.Add(Section("Alexa",
			Ui.Note($"公式スキル「{AlexaSkillName}」で、結の機器と場面を声で操作できます。"), alexa,
			Ui.Note("1. Amazonのページでスキルを有効にします。\n2. 下のリンクコードを作り、Amazonの画面に入力します。10分だけ使えます。\n3. Alexaでデバイスを検出します。"),
			Action("リンクコードを作る", MakeCode).Row, codeLabel));

		var rooms = Theme.Secondary("場所を管理");
		rooms.Clicked += async (_, _) => await Navigation.PushAsync(new RoomsPage());
		body.Children.Add(rooms);

		body.Children.Add(Ui.Title("家電とつなぐ"));
		body.Children.Add(Connection("Nature Remo", "nature", ["natureToken"], "/help/remo", "トークンの発行方法"));
		body.Children.Add(Connection("SwitchBot", "switchbot", ["switchbotToken", "switchbotSecret"], "/help/switchbot", "接続方法"));
		body.Children.Add(Connection("Smart Life", "smartlife", ["tuyaAccessId", "tuyaSecret", "tuyaUid"], "/help/tuya", "Smart Life の接続方法", withRegion: true));
		body.Children.Add(Action("認証情報を保存", Save).Row);

		body.Children.Add(Ui.Title("データ"));
		body.Children.Add(Action("データを書き出す", Export).Row);

		body.Children.Add(Ui.Title("アカウント"));
		body.Children.Add(Ui.Note("ログアウトしても、家のデータと他の端末はそのまま残ります。この端末の鍵も残るので、「この端末で始める・再開する」で同じ家に戻れます。"));
		body.Children.Add(Action("ログアウト", SignOut).Row);
		body.Children.Add(deleteNote);
		var delete = Action("アカウントを削除", Delete, danger: true);
		body.Children.Add(delete.Row);

		body.Children.Add(new FlexLayout
		{
			Wrap = Microsoft.Maui.Layouts.FlexWrap.Wrap, JustifyContent = Microsoft.Maui.Layouts.FlexJustify.Center,
			Children = { Theme.Link("利用規約", "/terms"), Theme.Link("プライバシーポリシー", "/privacy"), Theme.Link("特定商取引法に基づく表記", "/legal"), Theme.Link("サポート", "/support") },
		});
		body.Children.Add(new Label { Text = "バージョン " + AppInfo.VersionString, FontSize = 12, TextColor = Theme.Muted, HorizontalTextAlignment = TextAlignment.Center });
		Content = new ScrollView { Content = body };
	}

	protected override async void OnAppearing()
	{
		base.OnAppearing();
		await LoadAsync();
	}

	/// <summary>Role first (a failure leaves it null: no role-bound button, no purchase button), then the home, then the subscription.</summary>
	private async Task LoadAsync()
	{
		role = null;
		home = null;
		ApplyRole("この端末の役割を確認しています…");
		await Ui.RunInlineAsync(devices, deviceProgress, deviceStatus, async () =>
		{
			role = (await Account.Current.Api.MeAsync()).Role;
			ApplyRole(role == "parent" ? "この端末は管理端末です。" : role == "child" ? "この端末は追加端末です。" : "この端末の役割を確認できませんでした。");
			home = await Account.Current.Home.RefreshAsync();
			ShowConnectors(home);
		});
		if (role is not ("parent" or "child")) roleStatus.Text = "この端末の役割を確認できませんでした。";
		await LoadSubscription();
	}

	private void ApplyRole(string text)
	{
		var parent = role == "parent";
		var child = role == "child";
		addDevice.IsVisible = signOutOthers.IsVisible = backup.IsVisible = parent;
		handOver.IsVisible = recover.IsVisible = recoverNote.IsVisible = leave.IsVisible = child;
		roleStatus.Text = text;
		deleteNote.Text = child ? "アカウントを削除すると、この端末だけがこの家から外れ、この端末の鍵が消えます。家とほかの端末はそのまま残ります。"
			: parent ? "アカウントを削除すると、家のデータが消えます。元に戻せません。"
			: "アカウントを削除するには、この端末の役割の確認が必要です。";
	}

	private void ShowConnectors(HomeSnapshot snapshot)
	{
		if (snapshot.TuyaRegion is { } r && Array.FindIndex(Regions, x => x.Id == r) is >= 0 and var i) region.SelectedIndex = i;
		var flags = snapshot.CredentialFlags;
		var set = new Dictionary<string, bool?>
		{
			["natureToken"] = flags?.NatureToken, ["switchbotToken"] = flags?.SwitchbotToken, ["switchbotSecret"] = flags?.SwitchbotSecret,
			["tuyaAccessId"] = flags?.TuyaAccessId, ["tuyaSecret"] = flags?.TuyaSecret, ["tuyaUid"] = flags?.TuyaUid,
		};
		foreach (var (key, label) in saved) label.Text = set[key] == true ? "保存済み（新しい値を入れると上書きします）" : "";
		foreach (var (id, label) in connectorStatus)
			label.Text = snapshot.Connectors?.GetValueOrDefault(id) is { Connected: true } c ? $"{c.DeviceCount ?? 0} 台接続" : snapshot.Connectors?.GetValueOrDefault(id)?.Error ?? "未接続";
	}

	private static View Section(string title, params View[] views)
	{
		var stack = new VerticalStackLayout { Spacing = 8, Children = { new Label { Text = title, FontSize = 13, FontAttributes = FontAttributes.Bold, TextColor = Theme.Muted } } };
		foreach (var v in views) stack.Children.Add(v);
		return Theme.Card(stack);
	}

	/// <summary>One connection card: status, one labelled secret entry per field, the sync button with its inline result, the help link.</summary>
	private View Connection(string title, string brand, string[] keys, string help, string helpText, bool withRegion = false)
	{
		var status = new Label { FontSize = 12, TextColor = Theme.Muted };
		connectorStatus[brand] = status;
		var stack = new VerticalStackLayout { Spacing = 8, Children = { new Label { Text = title, FontSize = 17, FontAttributes = FontAttributes.Bold }, status } };
		foreach (var key in keys)
		{
			var entry = Theme.Raw(new Entry { IsPassword = true });
			entries[key] = entry;
			var hint = new Label { FontSize = 12, TextColor = Theme.Accent };
			saved[key] = hint;
			stack.Children.Add(Theme.Field(Fields.First(f => f.Key == key).Label, new VerticalStackLayout { Children = { entry, hint } }));
		}
		if (withRegion) stack.Children.Add(Theme.Field("データセンター", region));
		stack.Children.Add(Action(title + " を同期", async note =>
		{
			ShowConnectors(home = await Account.Current.Api.SyncAsync(brand));
			note.TextColor = Theme.Accent;
			note.Text = "同期しました。";
		}).Row);
		stack.Children.Add(Theme.Link(helpText, help));
		return Theme.Card(stack);
	}

	/// <summary>管理端末に切り替える (contract 1.69 c): only an 追加端末 sees it; the prior 管理端末 is signed out.</summary>
	private Task Recover() => Ui.RunInlineAsync(devices, deviceProgress, deviceStatus, async () =>
	{
		if (!await DisplayAlertAsync("管理端末に切り替える", "管理端末をなくした場合だけ使います。もう一度ログインして、この端末の鍵を結んだアカウントと同じか確かめます。以前の管理端末はログアウトされ、ほかの追加端末はそのまま残ります。", "続ける", "やめる")) return;
		await Account.Current.RecoverParentAsync(Ui.Activity);
		Ui.Restart();
	});

	private Task LeaveHome() => Ui.RunInlineAsync(devices, deviceProgress, deviceStatus, async () =>
	{
		if (!await DisplayAlertAsync("この家から外れますか？", "この端末だけがこの家から外れ、この端末の鍵が消えます。家とほかの端末はそのまま残ります。", "この家から外れる", "やめる")) return;
		await Account.Current.LeaveHomeAsync();
		Ui.Restart();
	});

	private Task SignOutOthers() => Ui.RunInlineAsync(devices, deviceProgress, deviceStatus, async () =>
	{
		if (!await DisplayAlertAsync("他の端末をログアウト", "この端末以外の端末は家に入り直す必要があります。", "ログアウトする", "やめる")) return;
		await Account.Current.SignOutOthersAsync();
		deviceStatus.TextColor = Theme.Accent;
		deviceStatus.Text = "他の端末をログアウトしました。";
	});

	private static Button Button(string text, Func<Task> click, bool primary = false, bool danger = false)
	{
		var b = danger ? Theme.Destructive(text) : primary ? Theme.Primary(text) : Theme.Secondary(text);
		b.Clicked += async (_, _) => await click();
		return b;
	}

	/// <summary>A button with its spinner and its error beside it (not an alert); a 401 still returns to the start.</summary>
	private static (Button Button, View Row) Action(string text, Func<Label, Task> work, bool danger = false)
	{
		var b = danger ? Theme.Destructive(text) : Theme.Secondary(text);
		var spin = new ActivityIndicator { IsVisible = false };
		var note = new Label { FontSize = 13, TextColor = Theme.Danger };
		b.Clicked += async (_, _) =>
		{
			note.TextColor = Theme.Danger;
			await Ui.RunInlineAsync(b, spin, note, () => work(note), restartOnGone: true);
		};
		return (b, new VerticalStackLayout { Spacing = 4, Children = { new HorizontalStackLayout { Spacing = 8, Children = { b, spin } }, note } });
	}

	private async Task Save(Label note)
	{
		var fields = entries.Where(e => !string.IsNullOrWhiteSpace(e.Value.Text)).ToDictionary(e => e.Key, e => e.Value.Text.Trim());
		if (region.SelectedIndex > 0) fields["tuyaRegion"] = Regions[region.SelectedIndex].Id;
		if (fields.Count == 0) { note.Text = "入力がありません。"; return; }
		ShowConnectors(home = await Account.Current.Api.SaveCredentialsAsync(fields));
		foreach (var e in entries.Values) e.Text = "";
		note.TextColor = Theme.Accent;
		note.Text = "保存しました。必要なサービスを同期してください。";
	}

	private Task LoadSubscription() => Ui.RunInlineAsync(subscription, subscriptionProgress, subscriptionStatus, RefreshSubscriptionAsync);

	/// <summary><see cref="SubscriptionView"/> decides: an 追加端末 never buys and reads the home's billing; a 管理端末 reads its own Play entitlement and is offered the purchase only while the home is not already paid; an unknown role shows a retry, never a purchase.</summary>
	private async Task RefreshSubscriptionAsync()
	{
		subscription.Children.Clear();
		var account = Account.Current;
		var paid = role == "parent" && (await account.Local.OwnPurchasesAsync()).Any(p => p.Products.Contains(Account.ProductId));
		var kind = SubscriptionView.Decide(role, home?.Billing, paid);
		subscriptionStatus.TextColor = Theme.Fg;
		if (kind == SubscriptionKind.Unknown)
		{
			subscriptionStatus.Text = "契約の状態を確認できませんでした。通信を確かめて、もう一度お試しください。";
			subscription.Children.Add(Button("もう一度確かめる", LoadAsync));
			return;
		}
		if (kind is SubscriptionKind.ChildActive or SubscriptionKind.ParentActive)
		{
			var billing = home!.Billing!;
			subscriptionStatus.Text = "この家の契約は有効です。" + (billing.CurrentPeriodEnd is { } end && DateTimeOffset.TryParse(end, out var date) ? $"\n{date.ToLocalTime():yyyy年M月d日}まで" : "");
			return;
		}
		if (kind == SubscriptionKind.ChildInactive)
		{
			subscriptionStatus.Text = "この家の契約は有効ではありません。管理端末の「接続」タブで購読を確認してください。";
			return;
		}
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
			}), primary: true));
		}
		subscription.Children.Add(Ui.Note("更新前に Google Play の「定期購入」から解約しない限り自動更新されます。"));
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
		var path = ExportFile.PathIn(FileSystem.CacheDirectory);
		await File.WriteAllTextAsync(path, json);
		// RequestAsync returns once the chooser is up, not once the target has read the file: delete when Yui is resumed after sharing.
		var window = Window!;
		void Done(object? s, EventArgs e) { window.Resumed -= Done; ExportFile.Delete(FileSystem.CacheDirectory); }
		try { await Share.Default.RequestAsync(new ShareFileRequest("結のデータ", new ShareFile(path))); }
		catch { ExportFile.Delete(FileSystem.CacheDirectory); throw; }
		window.Resumed += Done;
	}

	private async Task SignOut(Label _)
	{
		if (!await DisplayAlertAsync("ログアウト", "この端末のログインだけを外します。家のデータと他の端末はそのまま残ります。「この端末で始める・再開する」で同じ家に戻れます。", "ログアウト", "やめる")) return;
		await Account.Current.SignOutAsync();
		Application.Current!.Windows[0].Page = new StartPage();
	}

	private async Task Delete(Label _)
	{
		if (role is not ("parent" or "child")) throw new YuiApiException(409, AccountDeletion.UnknownRole);
		var message = role == "child"
			? "この端末だけがこの家から外れ、この端末の鍵が消えます。家とほかの端末はそのまま残ります。"
			: "家のデータ、Alexaとのつながり、他の端末の鍵をすべて消します。元に戻せません。購読は、Google Play で別に解約してください。";
		if (!await DisplayAlertAsync("アカウントを削除", message, "削除する", "やめる")) return;
		await Account.Current.DeleteAccountAsync();
		Ui.Restart();
	}
}
