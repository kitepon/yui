using System.Net;
using System.Text.Json;

namespace Yui.Core;

/// <summary>A refused or failed call to Yui. Status 401 means signed out (or no device key); the message is the server's own words when it gave one.</summary>
public sealed class YuiApiException(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}

/// <summary>The only place that sends a request to Yui: signs it, maps the answer. One time_off retry, never a second.</summary>
public sealed class YuiApi(HttpClient http, IRequestSigner signer, Uri origin)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public Task<HomeSnapshot> HomeAsync() => Send<HomeSnapshot>(HttpMethod.Get, "/api/home");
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
    public Task<AnalysisData> AnalysisAsync(int days)
    {
        var to = DateTimeOffset.UtcNow;
        static string Iso(DateTimeOffset t) => Uri.EscapeDataString(t.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'"));
        return Send<AnalysisData>(HttpMethod.Get, $"/api/analysis?from={Iso(to.AddDays(-days))}&to={Iso(to)}");
    }

    /// <summary>States the paid date in epoch milliseconds; the server keeps the later of the stored and the stated.</summary>
    public async Task StatePaidUntilAsync(long paidUntilMs) => await Send<JsonElement>(HttpMethod.Post, "/api/home/paid-until", new { paidUntil = paidUntilMs });

    /// <summary>The nonce is the one the Credential Manager request carried, so the server can match it to the token.</summary>
    public async Task ClaimGoogleAsync(string idToken, string nonce) => await Send<JsonElement>(HttpMethod.Post, "/api/claim", new { method = "google", idToken, nonce });
    public async Task ClaimPasswordAsync(string email, string password) => await Send<JsonElement>(HttpMethod.Post, "/api/claim", new { method = "password", email, password });

    /// <summary>keys/me: the entry of this device's key, or null when the key is in no entry (or no key is kept).</summary>
    public async Task<Me?> MeAsync()
    {
        try { return await Send<Me>(HttpMethod.Post, "/api/keys/me", new { }); }
        catch (YuiApiException e) when (e.Status == 401) { return null; }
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

    private async Task<T> Send<T>(HttpMethod method, string path, object? body = null)
    {
        var bytes = body is null ? null : JsonSerializer.SerializeToUtf8Bytes(body, Json);
        var url = new Uri(origin, path);
        for (var attempt = 0; ; attempt++)
        {
            var header = signer.Header(method.Method, url.ToString(), bytes) ?? throw new YuiApiException(401, "この端末にはログインの鍵がありません");
            using var request = new HttpRequestMessage(method, url);
            request.Headers.TryAddWithoutValidation("Login-Billing-Key", header);
            request.Headers.TryAddWithoutValidation("Accept", "application/json");
            if (bytes is not null)
            {
                request.Content = new ByteArrayContent(bytes);
                request.Content.Headers.ContentType = new("application/json");
            }
            // Android's handler throws WebException (not HttpRequestException) when DNS or the link is down; one type for the screens to catch.
            using var response = await SendOnceAsync(request);
            var text = await response.Content.ReadAsStringAsync();
            if (response.StatusCode == HttpStatusCode.Unauthorized && attempt == 0 && TimeOffNow(text) is { } now)
            {
                signer.UseServerTime(now);
                continue;
            }
            if (!response.IsSuccessStatusCode) throw new YuiApiException((int)response.StatusCode, ErrorText(text, (int)response.StatusCode));
            return JsonSerializer.Deserialize<T>(text, Json)!;
        }
    }

    private async Task<HttpResponseMessage> SendOnceAsync(HttpRequestMessage request)
    {
        try { return await http.SendAsync(request); }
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

    private static string ErrorText(string text, int status)
    {
        try
        {
            using var doc = JsonDocument.Parse(text);
            foreach (var key in new[] { "error", "message" })
                if (doc.RootElement.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String) return v.GetString()!;
        }
        catch (JsonException) { }
        return status switch
        {
            403 => "この操作は許可されていません。",
            404 => "見つかりませんでした。",
            429 => "操作が多すぎます。少し待ってからもう一度お試しください。",
            >= 500 => "結のサーバーで問題が起きました。しばらくしてからもう一度お試しください。",
            _ => "うまくいきませんでした。もう一度お試しください。",
        };
    }
}
