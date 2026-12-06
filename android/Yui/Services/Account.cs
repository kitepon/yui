using Android.Content;
using Kitepon.LoginBilling;
using Yui.Core;

namespace Yui.Services;

public enum SessionState { SignedOut, NoEntry, Ready }

/// <summary>This device's sign-in, key and the signed client of Yui: the library's LocalForm and Keyholes under one storage name, so they share one device key.</summary>
public sealed class Account : IRequestSigner
{
#if DEBUG
	// Debug builds talk to the isolated staging container; the library allows http only for loopback, so reach it through adb reverse + a relay on the build host (docs). Release never does.
	public const string Origin = "http://127.0.0.1:18869";
#else
	public const string Origin = "https://yuihome.kitepon.dev";
#endif
	public const string AppId = "dev.kitepon.yuihome";
	public const string ProductId = "dev.kitepon.yuihome.hosted";
	/// <summary>The yui-hosted Google Web client: the library's audience and the serverClientId of the claim token.</summary>
	public const string WebClientId = "916284233737-d1526ubmm33ba181rsk68vk91jk3248c.apps.googleusercontent.com";
	/// <summary>The iOS/Mac Google client and the Apple Services ID: audiences too, so this phone can answer an iPhone or Mac join QR (contract 1.68).</summary>
	private const string IosClientId = "916284233737-09v748ukr3f48v56fgfqj8et7kgqt15d.apps.googleusercontent.com";
	public const string AppleServicesId = "dev.kitepon.yuihome.web";
	private const string AppleReturnUrl = "https://login-billing.kitepon.dev/apple-return";

	public static Account Current { get; } = new(Android.App.Application.Context);

	private readonly Keyholes keyholes;
	public LocalForm Local { get; }
	public YuiApi Api { get; }

	private Account(Context context)
	{
		keyholes = new Keyholes(context, Origin + "/api/", AppId);
		// Play stays null: this phone checks its own store only (Mint, 0.28.0).
		Local = new LocalForm(context, WebClientId, new LocalConfig([WebClientId, IosClientId, AppleServicesId], AppleWeb: new LocalAppleWeb(AppleServicesId, AppleReturnUrl), AppId: AppId), keyholes: new LocalKeyholes(AppId));
		Api = new YuiApi(new HttpClient(), this, new Uri(Origin));
	}

	public string? Header(string method, string url, byte[]? body) => keyholes.Header(method, url, body);
	public void UseServerTime(long nowMs) => keyholes.UseServerTime(nowMs);

	public async Task<SessionState> StateAsync()
	{
		if (Local.KeptSignIn() is null || keyholes.PublicKey() is null) return SessionState.SignedOut;
		return await Api.MeAsync() is null ? SessionState.NoEntry : SessionState.Ready;
	}

	/// <summary>The parent button of layer 1: Google only. Apple is offered on the join screen, where the other device's account decides.</summary>
	public Task SignInAsync(Android.App.Activity activity) => Local.SignInLocalAsync(activity, "google");

	/// <summary>Layer 1 in one tap: sign in, then start the entry when this key is in none (single sign-in, §11.12).</summary>
	public async Task SignInAndStartAsync(Android.App.Activity activity)
	{
		await SignInAsync(activity);
		if (await StateAsync() == SessionState.NoEntry) await StartHereAsync();
	}

	/// <summary>"Start here" on the first device: a new entry with this device as its parent.</summary>
	public Task<KeyholeEntry> StartHereAsync() => keyholes.StartAsync();

	/// <summary>The parent's add for this device's key, taken from a QR or a return link: sent to the entry's keys/accept, then this key is in the entry.</summary>
	public Task<KeyholeEntry> SendAddAsync(KeyholeAdd add) => keyholes.SendAddAsync(add);

	/// <summary>Contract 1.69 (c): a registered child promotes itself to parent. The library checks a fresh same-account sign-in against the account bound to this device's key; the prior parent devices are signed out, the other children stay.</summary>
	public Task RecoverParentAsync(Android.App.Activity activity) => Local.RecoverParentAsync(activity, Local.KeptSignIn()!.Provider, keyholes);

	/// <summary>Sign out: the key leaves its entry (the last device leaving deletes the home at once), then the sign-in is dropped.</summary>
	public async Task SignOutAsync()
	{
		await keyholes.LeaveAsync();
		Local.SignOutLocal();
	}

	/// <summary>The contract's order: 1 the data, 2 every other key (a parent only), 3 leave, 4 key and sign-in.</summary>
	public async Task DeleteAccountAsync()
	{
		var me = await Api.MeAsync();
		await Api.DeleteAccountDataAsync();
		if (me?.Role == "parent") await keyholes.SignOutOthersAsync();
		await keyholes.LeaveAsync();
		keyholes.DeleteKey();
		Local.SignOutLocal();
	}
}
