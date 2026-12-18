using System.Net;
using System.Text.Json;

namespace Yui.Core;

/// <summary>A refused or failed call to Yui. Status 401 means signed out (or no device key). The message is always Japanese: the server sends machine codes only, and <see cref="Code"/> keeps the code.</summary>
public sealed class YuiApiException(int status, string message, string? code = null) : Exception(message)
{
    public int Status { get; } = status;
    public string? Code { get; } = code;
}

/// <summary>The only place that sends a request to Yui: signs it, maps the answer. One time_off retry, never a second.</summary>
public sealed class YuiApi(HttpClient http, IRequestSigner signer, Uri origin)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    // The library's Keyholes was only ever called from the UI thread; signing now runs on the pool, so keep it one at a time.
    private readonly object signLock = new();

    /// <summary>What the server answered to GET /api/home: the snapshot with its ETag and exact bytes, or null Snapshot for 304 Not Modified.</summary>
    public sealed record HomeReply(HomeSnapshot? Snapshot, string? ETag, byte[] Raw);

    public Task<HomeSnapshot> HomeAsync(CancellationToken ct = default) => Send<HomeSnapshot>(HttpMethod.Get, "/api/home", ct: ct);

    /// <summary>GET /api/home with If-None-Match when <paramref name="etag"/> is known; the server answers 304 when nothing changed.</summary>
    public async Task<HomeReply> HomeIfChangedAsync(string? etag, CancellationToken ct = default)
    {
        var r = await Exchange(HttpMethod.Get, "/api/home", null, etag, ct).ConfigureAwait(false);
        return r.NotModified ? new(null, etag, []) : new(JsonSerializer.Deserialize<HomeSnapshot>(r.Content, Json)!, r.ETag, r.Content);
    }
    public Task<HomeSnapshot> ControlAsync(string deviceId, object patch) => Send<HomeSnapshot>(HttpMethod.Post, "/api/home", new { op = "control", deviceId, patch });
    public Task<HomeSnapshot> PlaySceneAsync(string sceneId) => Send<HomeSnapshot>(HttpMethod.Post, "/api/home", new { op = "scene", sceneId });
    public Task<HomeSnapshot> SyncAsync(string brand) => Send<HomeSnapshot>(HttpMethod.Post, "/api/home", new { op = "sync", brand });
    public Task<HomeSnapshot> SaveCredentialsAsync(Dictionary<string, string> fields) => Send<HomeSnapshot>(HttpMethod.Post, "/api/home", new { op = "credentials", credentials = fields });
    public Task<HomeSnapshot> ToggleAutomationAsync(string automationId, bool enabled) => Send<HomeSnapshot>(HttpMethod.Post, "/api/home", new { op = "automation-toggle", automationId, enabled });

    /// <summary>Any other <c>POST /api/home</c> op of the Web/Apple client: the body is the op and the public properties of <paramref name="fields"/>, named as the server's route reads them.</summary>
    public Task<HomeSnapshot> OpAsync(string op, object? fields = null)
    {
        var body = new Dictionary<string, object?> { ["op"] = op };
        if (fields is not null)
            foreach (var p in fields.GetType().GetProperties()) body[p.Name] = p.GetValue(fields);
        return Send<HomeSnapshot>(HttpMethod.Post, "/api/home", body);
    }

    public Task<HomeSnapshot> ControlAsync(string deviceId, IReadOnlyDictionary<string, object?> patch) => OpAsync("control", new { deviceId, patch });
    public Task<HomeSnapshot> UpdateDeviceAsync(string deviceId, string name, string room) => OpAsync("device-meta", new { deviceId, name, room });
    public Task<HomeSnapshot> AddRoomAsync(string name) => OpAsync("room-add", new { name });
    public Task<HomeSnapshot> RenameRoomAsync(string from, string to) => OpAsync("room-rename", new { from, to });
    public Task<HomeSnapshot> RemoveRoomAsync(string from) => OpAsync("room-remove", new { from });
    public Task<HomeSnapshot> ReorderAsync(string target, string id, int direction) => OpAsync("reorder", new { target, id, direction });
    public Task<HomeSnapshot> SaveSceneAsync(string? sceneId, string name, string hint, object steps) => OpAsync("scene-save", new { sceneId, name, hint, steps });
    public Task<HomeSnapshot> RemoveSceneAsync(string sceneId) => OpAsync("scene-remove", new { sceneId });
    public Task<HomeSnapshot> SaveAutomationAsync(string? automationId, object automation) => OpAsync("automation-save", new { automationId, automation });
    public Task<HomeSnapshot> RemoveAutomationAsync(string automationId) => OpAsync("automation-remove", new { automationId });
    public Task<HomeSnapshot> RunAutomationAsync(string automationId) => OpAsync("automation-run", new { automationId });
    public Task<HomeSnapshot> SaveGroupAsync(string? groupId, string name, IReadOnlyList<string> deviceIds, int lockMinutes) => OpAsync("group-save", new { groupId, group = new { name, deviceIds, lockMinutes } });
    public Task<HomeSnapshot> RemoveGroupAsync(string groupId) => OpAsync("group-remove", new { groupId });

    /// <summary>The device readings and automation events of the last <paramref name="days"/> days (<c>GET /api/analysis</c>).</summary>
    public Task<AnalysisData> AnalysisAsync(int days, CancellationToken ct = default)
    {
        var to = DateTimeOffset.UtcNow;
        static string Iso(DateTimeOffset t) => Uri.EscapeDataString(t.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'"));
        return Send<AnalysisData>(HttpMethod.Get, $"/api/analysis?from={Iso(to.AddDays(-days))}&to={Iso(to)}", ct: ct);
    }

    /// <summary>States the paid date in epoch milliseconds; the server keeps the later of the stored and the stated.</summary>
    public async Task StatePaidUntilAsync(long paidUntilMs) => await Send<JsonElement>(HttpMethod.Post, "/api/home/paid-until", new { paidUntil = paidUntilMs });

    /// <summary>The nonce is the one the Credential Manager request carried, so the server can match it to the token.</summary>
    public async Task ClaimGoogleAsync(string idToken, string nonce) => await Send<JsonElement>(HttpMethod.Post, "/api/claim", new { method = "google", idToken, nonce });
    public async Task ClaimPasswordAsync(string email, string password) => await Send<JsonElement>(HttpMethod.Post, "/api/claim", new { method = "password", email, password });

    /// <summary>keys/me: the entry and role of this device's key. A key in no entry is a 401 <see cref="YuiApiException"/>, never a null role.</summary>
    public Task<Me> MeAsync() => Send<Me>(HttpMethod.Post, "/api/keys/me", new { });

    /// <summary>GET /api/claim (no signature): true only while the server says the legacy claim window is open. A 404 or an unreachable server is "not open", so the app goes straight to the home.</summary>
    public async Task<bool> ClaimOpenAsync()
    {
        try
        {
            using var response = await http.GetAsync(new Uri(origin, "/api/claim"));
            if (!response.IsSuccessStatusCode) return false;
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.TryGetProperty("open", out var open) && open.ValueKind == JsonValueKind.True;
        }
        catch (Exception e) when (e is HttpRequestException or WebException or JsonException or TaskCanceledException) { return false; }
    }

    public Task<LinkCode> MakeLinkCodeAsync() => Send<LinkCode>(HttpMethod.Post, "/api/alexa/link-code");

    /// <summary>The home as JSON text, without vendor secrets.</summary>
    public async Task<string> ExportAsync() => (await Send<JsonElement>(HttpMethod.Get, "/api/account-data")).GetRawText();

    /// <summary>Step 1 of account deletion. No home (404) is not a failure: there is nothing left to delete.</summary>
    public async Task DeleteAccountDataAsync()
    {
        try { await Send<JsonElement>(HttpMethod.Delete, "/api/account-data"); }
        catch (YuiApiException e) when (e.Status == 404) { }
    }

    private readonly record struct Reply(bool NotModified, string? ETag, byte[] Content);

    // Every await is ConfigureAwait(false): signing, the wait and the JSON parse all stay off the UI thread.
    private async Task<T> Send<T>(HttpMethod method, string path, object? body = null, CancellationToken ct = default)
        => JsonSerializer.Deserialize<T>((await Exchange(method, path, body, null, ct).ConfigureAwait(false)).Content, Json)!;

    private async Task<Reply> Exchange(HttpMethod method, string path, object? body, string? ifNoneMatch, CancellationToken ct)
    {
        var bytes = body is null ? null : JsonSerializer.SerializeToUtf8Bytes(body, Json);
        var url = new Uri(origin, path);
        for (var attempt = 0; ; attempt++)
        {
            var header = await Task.Run(() => { lock (signLock) return signer.Header(method.Method, url.ToString(), bytes); }, ct).ConfigureAwait(false)
                ?? throw new YuiApiException(401, "この端末にはログインの鍵がありません");
            using var request = new HttpRequestMessage(method, url);
            request.Headers.TryAddWithoutValidation("Login-Billing-Key", header);
            request.Headers.TryAddWithoutValidation("Accept", "application/json");
            if (ifNoneMatch is not null) request.Headers.TryAddWithoutValidation("If-None-Match", ifNoneMatch);
            if (bytes is not null)
            {
                request.Content = new ByteArrayContent(bytes);
                request.Content.Headers.ContentType = new("application/json");
            }
            // Android's handler throws WebException (not HttpRequestException) when DNS or the link is down; one type for the screens to catch.
            using var response = await SendOnceAsync(request, ct).ConfigureAwait(false);
            if (response.StatusCode == HttpStatusCode.NotModified && ifNoneMatch is not null) return new(true, ifNoneMatch, []);
            var content = await response.Content.ReadAsByteArrayAsync(ct).ConfigureAwait(false);
            if (response.IsSuccessStatusCode) return new(false, response.Headers.ETag?.ToString(), content);
            var text = System.Text.Encoding.UTF8.GetString(content);
            if (response.StatusCode == HttpStatusCode.Unauthorized && attempt == 0 && TimeOffNow(text) is { } now)
            {
                lock (signLock) signer.UseServerTime(now);
                continue;
            }
            var code = ErrorCode(text);
            throw new YuiApiException((int)response.StatusCode, Japanese(code, (int)response.StatusCode), code);
        }
    }

    private async Task<HttpResponseMessage> SendOnceAsync(HttpRequestMessage request, CancellationToken ct)
    {
        try { return await http.SendAsync(request, ct).ConfigureAwait(false); }
        catch (WebException e) { throw new HttpRequestException(e.Message, e); }
    }

    private static long? TimeOffNow(string text)
    {
        try
        {
            using var doc = JsonDocument.Parse(text);
            var root = doc.RootElement;
            return root.TryGetProperty("error", out var e) && e.GetString() == "time_off" && root.TryGetProperty("now", out var n) ? n.GetInt64() : null;
        }
        catch (JsonException) { return null; }
    }

    private static string? ErrorCode(string text)
    {
        try
        {
            using var doc = JsonDocument.Parse(text);
            return doc.RootElement.ValueKind == JsonValueKind.Object && doc.RootElement.TryGetProperty("error", out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
        }
        catch (JsonException) { return null; }
    }

    /// <summary>The server sends machine codes only; every one becomes plain Japanese here. An unknown code falls back to the status text, never to the server's words.</summary>
    public static string Japanese(string? code, int status) => code switch
    {
        "unauthorized" => "この端末のログインを確認できませんでした。もう一度始めてください。",
        "time_off" => "この端末の時計がずれています。日時の設定を確かめてください。",
        "claim_proof_invalid" => "前のログインを確認できませんでした。もう一度お試しください。",
        "claim_window_closed" => "引き継ぎの受け付け期間は終了しました。",
        "no_legacy_home" => "このアカウントに以前の結のデータは見つかりませんでした。",
        "entry_has_home" => "この端末にはすでに家があるため、引き継げません。",
        "claim_verifier_unavailable" => "引き継ぎの確認サービスに接続できません。しばらくしてからもう一度お試しください。",
        "bad_date" => "日付が正しくありません。",
        "date_too_far_ahead" => "日付が先すぎます。もっと近い日付にしてください。",
        "too_many_codes" => "コードの作成が多すぎます。少し待ってからもう一度お試しください。",
        "bad_request" => "入力内容を確かめて、もう一度お試しください。",
        "read_only" => "この家の契約期限が切れているため、いまは見ることだけできます。",
        "server_error" => "結のサーバーで問題が起きました。しばらくしてからもう一度お試しください。",
        _ => status switch
        {
            401 => "この端末のログインを確認できませんでした。もう一度始めてください。",
            403 => "この操作は許可されていません。",
            404 => "見つかりませんでした。",
            429 => "操作が多すぎます。少し待ってからもう一度お試しください。",
            >= 500 => "結のサーバーで問題が起きました。しばらくしてからもう一度お試しください。",
            _ => "うまくいきませんでした。もう一度お試しください。",
        },
    };
}
