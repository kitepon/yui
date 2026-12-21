using Android.Content;
using Kitepon.LoginBilling;
using Yui.Core;

namespace Yui.Services;

public enum SessionState { NoEntry, Ready }

/// <summary>This device's sign-in, key and the signed client of Yui: the library's LocalForm and Keyholes under one storage name, so they share one device key.</summary>
public sealed class Account : IRequestSigner
{
#if DEBUG
	// Debug builds talk to the isolated staging container; the library allows http only for loopback, so reach it through adb reverse + a relay on the build host (docs). Release never does.
	public const string Origin = "http://127.0.0.1:18869";
#else
	public const string Origin = PublicOrigin;
#endif
	public const string PublicOrigin = "https://yuihome.kitepon.dev";
	public const string AppId = "dev.kitepon.yuihome";
	public const string MonthlyBasePlan = "monthly";
	public const string AnnualBasePlan = "annual";
	public const string ProductId = "dev.kitepon.yuihome.hosted";
	/// <summary>The yui-hosted Google Web client: the library's audience and the serverClientId of the claim token.</summary>
	public const string WebClientId = "916284233737-d1526ubmm33ba181rsk68vk91jk3248c.apps.googleusercontent.com";
	/// <summary>The iOS/Mac Google client, the Apple Services ID and the iOS bundle id (native Apple's audience): audiences too, so this phone can answer an iPhone or Mac join QR (contract 1.68).</summary>
	private const string IosClientId = "916284233737-09v748ukr3f48v56fgfqj8et7kgqt15d.apps.googleusercontent.com";
	public const string AppleServicesId = "dev.kitepon.yuihome.web";
	private const string AppleReturnUrl = "https://login-billing.kitepon.dev/apple-return";

	public static Account Current { get; } = new(Android.App.Application.Context);

	private readonly Keyholes keyholes;
	public LocalForm Local { get; }
	public YuiApi Api { get; }
	public HomeStore Home { get; }
	// Ready is remembered so the paid-date report does not ask keys/me again right after the launch check; NoEntry is never kept.
	private bool ready;

	private Account(Context context)
	{
		keyholes = new Keyholes(context, Origin + "/api/", AppId);
		// Play stays null: this phone checks its own store only (Mint, 0.28.0).
		Local = new LocalForm(context, WebClientId, new LocalConfig([WebClientId, IosClientId, AppleServicesId, AppId], AppleWeb: new LocalAppleWeb(AppleServicesId, AppleReturnUrl), AppId: AppId), keyholes: new LocalKeyholes(AppId));
		Api = new YuiApi(new HttpClient(), this, new Uri(Origin));
		Home = new HomeStore(Api);
		ExportFile.Delete(FileSystem.CacheDirectory); // a share the OS killed mid-way leaves the export behind
	}

	/// <summary>The device is no longer signed in to its home (sign-out, leave, delete, 401): forget the session and the cached home.</summary>
	public void Forget()
	{
		ready = false;
		Home.Clear();
		ExportFile.Delete(FileSystem.CacheDirectory);
	}

	public string? Header(string method, string url, byte[]? body) => keyholes.Header(method, url, body);
	public void UseServerTime(long nowMs) => keyholes.UseServerTime(nowMs);

	public async Task<SessionState> StateAsync()
	{
		if (keyholes.PublicKey() is null) return SessionState.NoEntry;
		ready = await TryMeAsync() is not null;
		return ready ? SessionState.Ready : SessionState.NoEntry;
	}

	public async Task<SessionState> CachedStateAsync() => ready ? SessionState.Ready : await StateAsync();

	/// <summary>keys/me where "this key is in no entry" (401, not time_off) is a normal answer: null. Settings and joins use <c>Api.MeAsync</c> directly and see the 401.</summary>
	private async Task<Me?> TryMeAsync()
	{
		try { return await Api.MeAsync(); }
		catch (YuiApiException e) when (e.Status == 401 && e.Code != "time_off") { return null; }
	}

	public Task SignInAsync(Android.App.Activity activity, string provider) => Local.SignInLocalAsync(activity, provider);

	public async Task<StartOutcome> StartHereAsync(Android.App.Activity activity)
	{
		var purchase = (await Local.OwnPurchasesAsync()).FirstOrDefault(p => p.Products.Contains(ProductId));
		if (purchase is null)
		{
			var offer = (await SubscriptionOffersAsync()).FirstOrDefault(offer => offer.BasePlanId == MonthlyBasePlan);
			if (offer is null) throw new YuiApiException(503, "Google Play の月額プランを取得できませんでした。");
			purchase = await Local.PurchaseAsync(activity, ProductId, offer.OfferToken);
			if (purchase is null) return StartOutcome.Cancelled;
		}

		if (!purchase.Products.Contains(ProductId))
			throw new YuiApiException(502, "Google Play の購入内容を確認できませんでした。");

		keyholes.EnsureUnboundKey();
		var fresh = await StateAsync() == SessionState.NoEntry;
		if (fresh) await keyholes.StartAsync();
		Preferences.Default.Remove(SignedOutKey);
		return fresh ? StartOutcome.Fresh : StartOutcome.Resumed;
	}

	/// <summary>The last step of a fresh start: the paid date, which makes the home. The legacy claim (when offered) comes before it.</summary>
	public Task EnterHomeAsync() => PaidDate.ReportPurchaseAsync(this);

	public async Task<Offer[]> SubscriptionOffersAsync()
	{
		var product = (await Local.ProductDetailsAsync([ProductId], subscription: true))
			.FirstOrDefault(p => p.ProductId == ProductId);
		return (product?.Offers ?? [])
			.Where(offer => offer.BasePlanId is MonthlyBasePlan or AnnualBasePlan)
			.GroupBy(offer => offer.BasePlanId)
			.Select(plan => plan.OrderByDescending(offer => offer.Phases.Any(phase => phase.PriceMicros == 0))
				.ThenBy(offer => offer.OfferId is not null).First())
			.ToArray();
	}

	public Task<int> SignOutOthersAsync() => keyholes.SignOutOthersAsync();

	/// <summary>The parent's add for this device's key, taken from a QR or a return link: sent to the entry's keys/accept, then this key is in the entry.</summary>
	public async Task<KeyholeEntry> SendAddAsync(KeyholeAdd add)
	{
		var entry = await keyholes.SendAddAsync(add);
		Home.Clear();
		Preferences.Default.Remove(SignedOutKey);
		return entry;
	}

	/// <summary>Contract 1.69 (c): a registered child promotes itself to parent. The library checks a fresh same-account sign-in against the account bound to this device's key; the prior parent devices are signed out, the other children stay.</summary>
	public Task RecoverParentAsync(Android.App.Activity activity)
	{
		var kept = Local.KeptSignIn() ?? throw new YuiApiException(409, "この端末には Apple / Google のログインが残っていません。管理端末に切り替えるには、先にこの家に参加し直してください。");
		return Local.RecoverParentAsync(activity, kept.Provider, keyholes);
	}

	private const string SignedOutKey = "signed_out_locally";

	/// <summary>True after a sign-out: the next launch shows the start screen, though the device key is still in its home.</summary>
	public bool SignedOutLocally => Preferences.Default.Get(SignedOutKey, false);

	/// <summary>Sign out is non-destructive (contract F7): only this device's sign-in is dropped. The key stays in its home, so the home and the other devices are untouched and "start / resume" comes back to the same home. It needs the server so that an offline tap does nothing (ruling 12 Dec).</summary>
	public async Task SignOutAsync()
	{
		await TryMeAsync();
		Local.SignOutLocal();
		Forget();
		Preferences.Default.Set(SignedOutKey, true);
	}

	/// <summary>An added device leaves its home on purpose (the only action that removes the key from the entry; the last device leaving deletes the home at once, which is why parents never get it).</summary>
	public async Task LeaveHomeAsync()
	{
		await TryMeAsync(); // offline the library would drop the key and orphan the home on the server (ruling 12 Dec): fail here, keep the sign-in
		await keyholes.LeaveAsync();
		Local.SignOutLocal();
		Forget();
		Preferences.Default.Remove(SignedOutKey);
	}

	/// <summary>The contract's order, by the live role (<see cref="AccountDeletion"/>): a parent 1 the data, 2 every other key, 3 leave, 4 key and sign-in; a child only 3 and 4, so the home and the other devices stay.</summary>
	public Task DeleteAccountAsync() => AccountDeletion.RunAsync(
		async () => (await TryMeAsync())?.Role,
		Api.DeleteAccountDataAsync,
		() => keyholes.SignOutOthersAsync(),
		keyholes.LeaveAsync,
		() =>
		{
			keyholes.DeleteKey();
			Local.SignOutLocal();
			Forget();
			Preferences.Default.Remove(SignedOutKey);
		});
}
