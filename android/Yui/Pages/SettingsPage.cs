using Kitepon.LoginBilling;
using Yui.Core;
using Yui.Services;

namespace Yui.Pages;

/// <summary>接続: the account and its devices, the subscription (a 追加端末 reads the home's billing), Alexa, vendor connections, data, sign-out, deletion and the legal links.</summary>
public sealed class SettingsPage : ContentPage
{
	private const string AlexaSkillName = "結ホーム";
	private const string AlexaSkillUrl = "https://www.amazon.co.jp/dp/B0HG5VVGYZ";
	private static (string Key, string Label)[] Fields =>
	[
		("natureToken", $"Nature Remo {AppStrings.T("settings.accessToken")}"), ("switchbotToken", $"SwitchBot {AppStrings.T("settings.token")}"), ("switchbotSecret", $"SwitchBot {AppStrings.T("settings.secret")}"),
		("tuyaAccessId", "Smart Life Access ID"), ("tuyaSecret", "Smart Life Secret"), ("tuyaUid", "Smart Life UID"),
	];
	private static (string Id, string Label)[] Regions => [("auto", AppStrings.T("common.auto")), ("us", "America"), ("eu", "Europe"), ("jp", "Japan"), ("we", "Western Europe"), ("in", "India"), ("cn", "China")];

	private readonly Dictionary<string, Entry> entries = [];
	private readonly Dictionary<string, Label> saved = [];
	private readonly Dictionary<string, Label> connectorStatus = [];
	private readonly Picker region = new() { Title = AppStrings.T("settings.chooseDataCenter"), ItemsSource = Regions.Select(r => r.Label).ToList(), SelectedIndex = 0 };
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
		addDevice = Button(AppStrings.T("join.admitTitle"), () => Navigation.PushModalAsync(new AdmitPage()), primary: true);
		handOver = Button(AppStrings.T("join.takeOverTitle"), () => Navigation.PushModalAsync(new JoinPage(handOver: true)));
		recover = Button(AppStrings.T("settings.switchToAdmin"), Recover);
		recoverNote = Ui.Note(AppStrings.T("settings.switchToAdminHint"));
		leave = Button(AppStrings.T("settings.leaveHome"), LeaveHome, danger: true);
		signOutOthers = Button(AppStrings.T("settings.signOutOthers"), SignOutOthers);
		backup = Ui.Note(AppStrings.T("settings.backupDeviceHint"));
		addDevice.IsVisible = handOver.IsVisible = recover.IsVisible = recoverNote.IsVisible = leave.IsVisible = signOutOthers.IsVisible = backup.IsVisible = false;

		body.Children.Add(Ui.Title(AppStrings.T("tabs.settings")));
		body.Children.Add(Ui.Note(AppStrings.T("settings.encryptionNote")));

		devices.Children.Add(new Label { Text = AppStrings.T("settings.devices"), FontSize = 13, FontAttributes = FontAttributes.Bold, TextColor = Theme.Muted });
		foreach (var view in new View[] { roleStatus, backup, addDevice, signOutOthers, handOver, recover, recoverNote, leave, deviceProgress, deviceStatus }) devices.Children.Add(view);
		body.Children.Add(Theme.Card(devices));
		body.Children.Add(Section(AppStrings.T("settings.aboutYui"), subscriptionStatus, subscription, subscriptionProgress));

		var alexa = Theme.Primary(AppStrings.T("settings.alexaEnable", ("skill", AlexaSkillName)));
		alexa.Clicked += async (_, _) => await Launcher.OpenAsync(AlexaSkillUrl);
		body.Children.Add(Section("Alexa",
			Ui.Note(AppStrings.T("settings.alexaDesc", ("skill", AlexaSkillName))), alexa,
			Ui.Note(AppStrings.T("settings.alexaSteps")),
			Action(AppStrings.T("settings.alexaCreateCode"), MakeCode).Row, codeLabel));

		var rooms = Theme.Secondary(AppStrings.T("home.manageRooms"));
		rooms.Clicked += async (_, _) => await Navigation.PushAsync(new RoomsPage());
		body.Children.Add(rooms);

		body.Children.Add(Ui.Title(AppStrings.T("settings.connectAppliances")));
		body.Children.Add(Connection("Nature Remo", "nature", ["natureToken"], "/help/remo", AppStrings.T("settings.howToGetToken")));
		body.Children.Add(Connection("SwitchBot", "switchbot", ["switchbotToken", "switchbotSecret"], "/help/switchbot", AppStrings.T("settings.connectionMethod")));
		body.Children.Add(Connection("Smart Life", "smartlife", ["tuyaAccessId", "tuyaSecret", "tuyaUid"], "/help/tuya", AppStrings.T("settings.smartLifeMethod"), withRegion: true));
		body.Children.Add(Action(AppStrings.T("settings.saveCredentials"), Save).Row);

		body.Children.Add(Ui.Title(AppStrings.T("settings.dataSection")));
		body.Children.Add(Action(AppStrings.T("settings.exportData"), Export).Row);

		body.Children.Add(Ui.Title(AppStrings.T("settings.account")));
		body.Children.Add(Ui.Note(AppStrings.T("settings.logoutDescLocal")));
		body.Children.Add(Action(AppStrings.T("settings.logout"), SignOut).Row);
		body.Children.Add(deleteNote);
		var delete = Action(AppStrings.T("settings.deleteAccount"), Delete, danger: true);
		body.Children.Add(delete.Row);

		body.Children.Add(new FlexLayout
		{
			Wrap = Microsoft.Maui.Layouts.FlexWrap.Wrap, JustifyContent = Microsoft.Maui.Layouts.FlexJustify.Center,
			Children = { Theme.Link(AppStrings.T("start.terms"), "/terms"), Theme.Link(AppStrings.T("start.privacy"), "/privacy"), Theme.Link(AppStrings.T("start.commerce"), "/legal"), Theme.Link(AppStrings.T("start.support"), "/support") },
		});
		body.Children.Add(new Label { Text = AppStrings.T("app.version", ("version", AppInfo.VersionString)), FontSize = 12, TextColor = Theme.Muted, HorizontalTextAlignment = TextAlignment.Center });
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
		ApplyRole(AppStrings.T("settings.roleChecking"));
		await Ui.RunInlineAsync(devices, deviceProgress, deviceStatus, async () =>
		{
			role = (await Account.Current.Api.MeAsync()).Role;
			ApplyRole(role == "parent" ? AppStrings.T("settings.roleParent") : role == "child" ? AppStrings.T("settings.roleChild") : AppStrings.T("settings.roleUnknown"));
			home = await Account.Current.Home.RefreshAsync();
			ShowConnectors(home);
		});
		if (role is not ("parent" or "child")) roleStatus.Text = AppStrings.T("settings.roleUnknown");
		await LoadSubscription();
	}

	private void ApplyRole(string text)
	{
		var parent = role == "parent";
		var child = role == "child";
		addDevice.IsVisible = signOutOthers.IsVisible = backup.IsVisible = parent;
		handOver.IsVisible = recover.IsVisible = recoverNote.IsVisible = leave.IsVisible = child;
		roleStatus.Text = text;
		deleteNote.Text = child ? AppStrings.T("settings.deleteChildDesc")
			: parent ? AppStrings.T("settings.deleteParentPlayDesc")
			: AppStrings.T("settings.deleteUnknownRole");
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
		foreach (var (key, label) in saved) label.Text = set[key] == true ? AppStrings.T("settings.savedOverwriteHint") : "";
		foreach (var (id, label) in connectorStatus)
			label.Text = snapshot.Connectors?.GetValueOrDefault(id) is { Connected: true } c ? AppStrings.T("common.countConnected", ("count", c.DeviceCount ?? 0)) : snapshot.Connectors?.GetValueOrDefault(id)?.Error ?? AppStrings.T("settings.notConnected");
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
		if (withRegion) stack.Children.Add(Theme.Field(AppStrings.T("settings.dataCenter"), region));
		stack.Children.Add(Action(AppStrings.T("settings.syncNamed", ("title", title)), async note =>
		{
			ShowConnectors(home = await Account.Current.Api.SyncAsync(brand));
			note.TextColor = Theme.Accent;
			note.Text = AppStrings.T("settings.syncDone");
		}).Row);
		stack.Children.Add(Theme.Link(helpText, help));
		return Theme.Card(stack);
	}

	/// <summary>管理端末に切り替える (contract 1.69 c): only an 追加端末 sees it; the prior 管理端末 is signed out.</summary>
	private Task Recover() => Ui.RunInlineAsync(devices, deviceProgress, deviceStatus, async () =>
	{
		if (!await DisplayAlertAsync(AppStrings.T("settings.switchToAdminConfirmTitle"), AppStrings.T("settings.switchToAdminConfirmBody"), AppStrings.T("common.continue"), AppStrings.T("common.stopAction"))) return;
		await Account.Current.RecoverParentAsync(Ui.Activity);
		Ui.Restart();
	});

	private Task LeaveHome() => Ui.RunInlineAsync(devices, deviceProgress, deviceStatus, async () =>
	{
		if (!await DisplayAlertAsync(AppStrings.T("settings.leaveHomeTitle"), AppStrings.T("settings.leaveHomeBody"), AppStrings.T("settings.leaveHome"), AppStrings.T("common.stopAction"))) return;
		await Account.Current.LeaveHomeAsync();
		Ui.Restart();
	});

	private Task SignOutOthers() => Ui.RunInlineAsync(devices, deviceProgress, deviceStatus, async () =>
	{
		if (!await DisplayAlertAsync(AppStrings.T("settings.signOutOthers"), AppStrings.T("settings.signOutOthersConfirm"), AppStrings.T("settings.logoutConfirm"), AppStrings.T("common.stopAction"))) return;
		await Account.Current.SignOutOthersAsync();
		deviceStatus.TextColor = Theme.Accent;
		deviceStatus.Text = AppStrings.T("settings.signOutOthersDone");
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
		if (fields.Count == 0) { note.Text = AppStrings.T("settings.noInput"); return; }
		ShowConnectors(home = await Account.Current.Api.SaveCredentialsAsync(fields));
		foreach (var e in entries.Values) e.Text = "";
		note.TextColor = Theme.Accent;
		note.Text = AppStrings.T("settings.savedSyncHint");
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
			subscriptionStatus.Text = AppStrings.T("settings.subInactive");
			subscription.Children.Add(Button(AppStrings.T("common.retry"), LoadAsync));
			return;
		}
		if (kind is SubscriptionKind.ChildActive or SubscriptionKind.ParentActive)
		{
			var billing = home!.Billing!;
			subscriptionStatus.Text = AppStrings.T("settings.subActive") + (billing.CurrentPeriodEnd is { } end && DateTimeOffset.TryParse(end, out var date) ? "\n" + AppStrings.T("settings.subUntil", ("date", date.ToLocalTime().ToString("d", AppStrings.Culture))) : "");
			return;
		}
		if (kind == SubscriptionKind.ChildInactive)
		{
			subscriptionStatus.Text = $"{AppStrings.T("settings.subInactive")}\n{AppStrings.T("home.readOnlyBanner")}";
			return;
		}
		subscriptionStatus.Text = (paid ? AppStrings.T("settings.subSubscribed") : AppStrings.T("settings.subNotSubscribed")) + (PaidDate.LastError is { } err ? "\n" + AppStrings.T("settings.paidDateReportFailed", ("reason", err)) : "");
		if (paid)
		{
			subscription.Children.Add(Button(AppStrings.T("settings.subManagePlay"), () => Launcher.OpenAsync($"https://play.google.com/store/account/subscriptions?sku={Account.ProductId}&package={Account.AppId}")));
			return;
		}
		foreach (var offer in await account.SubscriptionOffersAsync())
		{
			var phase = offer.Phases.Last();
			var label = AppStrings.T(offer.BasePlanId == Account.AnnualBasePlan ? "settings.subAnnual" : "settings.subMonthly", ("price", phase.FormattedPrice));
			subscription.Children.Add(Button(label, () => Ui.RunInlineAsync(subscription, subscriptionProgress, subscriptionStatus, async () =>
			{
				var purchase = await account.Local.PurchaseAsync(Ui.Activity, Account.ProductId, offer.OfferToken);
				if (purchase is null)
				{
					subscriptionStatus.Text = AppStrings.T("error.purchaseIncomplete");
					return;
				}
				if (!purchase.Products.Contains(Account.ProductId))
					throw new YuiApiException(502, AppStrings.T("error.playVerifyFailed"));
				await PaidDate.ReportPurchaseAsync(account);
				await RefreshSubscriptionAsync();
			}), primary: true));
		}
		subscription.Children.Add(Ui.Note(AppStrings.T("settings.subAutoRenewPlay")));
		subscription.Children.Add(Button(AppStrings.T("settings.subRestore"), () => Ui.RunInlineAsync(subscription, subscriptionProgress, subscriptionStatus, async () =>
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
		try { await Share.Default.RequestAsync(new ShareFileRequest(AppStrings.T("settings.exportData"), new ShareFile(path))); }
		catch { ExportFile.Delete(FileSystem.CacheDirectory); throw; }
		window.Resumed += Done;
	}

	private async Task SignOut(Label _)
	{
		if (!await DisplayAlertAsync(AppStrings.T("settings.logout"), AppStrings.T("settings.logoutDescLocal"), AppStrings.T("settings.logout"), AppStrings.T("common.stopAction"))) return;
		await Account.Current.SignOutAsync();
		Application.Current!.Windows[0].Page = new StartPage();
	}

	private async Task Delete(Label _)
	{
		if (role is not ("parent" or "child")) throw new YuiApiException(409, AccountDeletion.UnknownRole);
		var message = role == "child"
			? AppStrings.T("settings.deleteChildDesc")
			: AppStrings.T("settings.deleteParentPlayDesc");
		if (!await DisplayAlertAsync(AppStrings.T("settings.deleteAccount"), message, AppStrings.T("common.deleteConfirm"), AppStrings.T("common.stopAction"))) return;
		await Account.Current.DeleteAccountAsync();
		Ui.Restart();
	}
}
