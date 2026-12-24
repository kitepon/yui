using System.Net;
using System.Text;
using Xunit;
using Yui.Core;

public class YuiApiTests
{
    private sealed class Signer : IRequestSigner
    {
        public long? ServerNow; public int Calls; public string? Key = "k1";
        public string? Header(string method, string url, byte[]? body) { Calls++; return Key is null ? null : $"v1 {method} {url} {body?.Length ?? 0} {ServerNow}"; }
        public void UseServerTime(long nowMs) => ServerNow = nowMs;
    }

    private sealed class Handler(params (HttpStatusCode, string)[] answers) : HttpMessageHandler
    {
        public List<HttpRequestMessage> Seen = [];
        public List<string> Bodies = [];
        private int i;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Seen.Add(request);
            Bodies.Add(request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct));
            var (code, text) = answers[Math.Min(i++, answers.Length - 1)];
            return new HttpResponseMessage(code) { Content = new StringContent(text, Encoding.UTF8, "application/json") };
        }
    }

    private sealed class Down : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) => throw new WebException("Unable to resolve host", WebExceptionStatus.NameResolutionFailure);
    }

    [Fact]
    public async Task ADownNetworkIsAnHttpRequestExceptionNotAWebException()
    {
        var api = new YuiApi(new HttpClient(new Down()), new Signer(), new Uri("https://yuihome.kitepon.dev"));
        await Assert.ThrowsAsync<HttpRequestException>(() => api.HomeAsync());
    }

    private static YuiApi Api(Handler h, Signer s) => new(new HttpClient(h), s, new Uri("https://yuihome.kitepon.dev"));

    private const string Home = """{"devices":[{"id":"d1","name":"灯","room":"居間","kind":"light","source":"live","online":true,"on":true,"brightness":60},{"id":"d2","name":"デモ","room":"居間","kind":"plug","source":"demo","online":true}],"scenes":[{"id":"s1","name":"おやすみ"}],"rooms":["居間"],"deviceOrder":{"居間":["d1"]}}""";

    [Fact]
    public async Task HomeSendsTheSignatureAndReadsTheSnapshot()
    {
        var h = new Handler((HttpStatusCode.OK, Home)); var s = new Signer();
        var home = await Api(h, s).HomeAsync();
        Assert.Equal("v1 GET https://yuihome.kitepon.dev/api/home 0 ", h.Seen[0].Headers.GetValues("Login-Billing-Key").Single());
        Assert.Equal("d1", home.LiveDevices.Single().Id); // demo devices are hidden when live ones exist
        Assert.Equal("点灯 · 60%", home.InRoom("居間").Single().Status);
        Assert.Equal("おやすみ", home.Scenes.Single().Name);
    }

    [Fact]
    public async Task SignedBytesAreTheSentBytes()
    {
        var h = new Handler((HttpStatusCode.OK, Home)); var s = new Signer();
        await Api(h, s).PlaySceneAsync("s1");
        Assert.Equal("""{"op":"scene","sceneId":"s1"}""", h.Bodies[0]);
        Assert.Contains($" {Encoding.UTF8.GetByteCount(h.Bodies[0])} ", h.Seen[0].Headers.GetValues("Login-Billing-Key").Single());
    }

    [Fact]
    public async Task TimeOffIsRetriedOnceWithTheServersClock()
    {
        var h = new Handler((HttpStatusCode.Unauthorized, """{"error":"time_off","now":1795000000000}"""), (HttpStatusCode.OK, Home)); var s = new Signer();
        await Api(h, s).HomeAsync();
        Assert.Equal(1795000000000, s.ServerNow);
        Assert.Equal(2, h.Seen.Count);
    }

    [Fact]
    public async Task TimeOffTwiceIsAnError()
    {
        var h = new Handler((HttpStatusCode.Unauthorized, """{"error":"time_off","now":1}""")); var s = new Signer();
        var e = await Assert.ThrowsAsync<YuiApiException>(() => Api(h, s).HomeAsync());
        Assert.Equal(401, e.Status);
        Assert.Equal(2, h.Seen.Count);
    }

    [Fact]
    public async Task NoKeyMeansNoRequest()
    {
        var h = new Handler((HttpStatusCode.OK, Home));
        var e = await Assert.ThrowsAsync<YuiApiException>(() => Api(h, new Signer { Key = null }).HomeAsync());
        Assert.Equal(401, e.Status);
        Assert.Empty(h.Seen);
    }

    [Theory]
    [InlineData(401, "unauthorized", "この端末は家に参加していません。始めるか、別の端末から参加してください")]
    [InlineData(401, "time_off", "端末の時計がずれています。日付と時刻の設定を確かめてください")]
    [InlineData(403, "claim_proof_invalid", "以前のログインを確認できませんでした。もう一度お試しください")]
    [InlineData(404, "claim_window_closed", "以前の結からの引き継ぎの受付は終わりました")]
    [InlineData(404, "no_legacy_home", "引き継げる以前の家が見つかりません")]
    [InlineData(409, "entry_has_home", "この家ではすでに使い始めているため、以前の家を引き継げません")]
    [InlineData(503, "claim_verifier_unavailable", "以前のログインを今は確認できません。少し待ってから、もう一度お試しください")]
    [InlineData(400, "bad_date", "契約の日付を受け付けられませんでした。契約状態を更新してください")]
    [InlineData(400, "date_too_far_ahead", "契約の日付が先すぎます。端末の日付と時刻を確かめてください")]
    [InlineData(429, "too_many_codes", "操作が多すぎます。少し待ってからもう一度お試しください")]
    [InlineData(400, "bad_request", "送った内容を受け付けられませんでした。入力を確かめて、もう一度お試しください")]
    [InlineData(403, "read_only", "契約が確認できないため、家は見るだけになっています。契約状態を確かめてください")]
    [InlineData(500, "server_error", "結のサーバーで問題が起きました。少し待ってから、もう一度お試しください")]
    public async Task EveryServerMachineCodeBecomesJapanese(int status, string code, string expected)
    {
        var h = new Handler(((HttpStatusCode)status, $$"""{"error":"{{code}}"}"""));
        var e = await Assert.ThrowsAsync<YuiApiException>(() => Api(h, new Signer()).ClaimPasswordAsync("a@b", "pw"));
        Assert.Equal(status, e.Status);
        Assert.Equal(code, e.Code);
        Assert.Equal(expected, e.Message);
    }

    [Theory]
    [InlineData(403, """{"error":"not your entry"}""", "この操作は許可されていません。")]
    [InlineData(409, """{"message":"already claimed"}""", "うまくいきませんでした。少し待ってから、もう一度お試しください")]
    [InlineData(500, "oops", "結のサーバーで問題が起きました。少し待ってから、もう一度お試しください")]
    public async Task AnUnknownCodeOrRawEnglishNeverReachesTheScreen(int status, string body, string expected)
    {
        var h = new Handler(((HttpStatusCode)status, body));
        var e = await Assert.ThrowsAsync<YuiApiException>(() => Api(h, new Signer()).StatePaidUntilAsync(1));
        Assert.Equal(expected, e.Message);
    }

    [Fact]
    public async Task MeFor401IsAnErrorNeverANullRole()
    {
        var h = new Handler((HttpStatusCode.Unauthorized, """{"error":"unauthorized"}"""), (HttpStatusCode.OK, """{"entry":"e1","role":"parent"}"""));
        var api = Api(h, new Signer());
        var e = await Assert.ThrowsAsync<YuiApiException>(() => api.MeAsync());
        Assert.Equal(401, e.Status);
        Assert.Equal(new Me("e1", "parent"), await api.MeAsync());
        Assert.Equal("{}", h.Bodies[0]);
    }

    [Theory]
    [InlineData(HttpStatusCode.OK, """{"open":true,"until":"2027-01-02T00:00:00Z"}""", true)]
    [InlineData(HttpStatusCode.OK, """{"open":false,"until":"2027-01-02T00:00:00Z"}""", false)]
    [InlineData(HttpStatusCode.NotFound, "Not Found", false)]
    [InlineData(HttpStatusCode.OK, "not json", false)]
    public async Task ClaimWindowIsOpenOnlyWhenTheServerSaysSoAndIsNotSigned(HttpStatusCode status, string body, bool expected)
    {
        var h = new Handler((status, body)); var s = new Signer();
        Assert.Equal(expected, await Api(h, s).ClaimOpenAsync());
        Assert.Equal(HttpMethod.Get, h.Seen[0].Method);
        Assert.Equal(0, s.Calls);
    }

    [Fact]
    public async Task ClaimWindowUnreachableMeansNotOpen()
    {
        var api = new YuiApi(new HttpClient(new Down()), new Signer(), new Uri("https://yuihome.kitepon.dev"));
        Assert.False(await api.ClaimOpenAsync());
    }

    [Fact]
    public async Task OpenClaimWindowShowsTheClaimBeforeTheHomeIsMade()
    {
        var entered = 0;
        var h = new Handler((HttpStatusCode.OK, """{"open":true}"""));
        Assert.True(await StartFlow.ClaimFirstAsync(true, Api(h, new Signer()), () => { entered++; return Task.CompletedTask; }));
        Assert.Equal(0, entered);
    }

    [Fact]
    public async Task ResumingAnExistingEntryGoesStraightToTheHomeWithoutAskingForTheClaim()
    {
        var entered = 0;
        var h = new Handler((HttpStatusCode.OK, """{"open":true}"""));
        Assert.False(await StartFlow.ClaimFirstAsync(false, Api(h, new Signer()), () => { entered++; return Task.CompletedTask; }));
        Assert.Equal(1, entered);
        Assert.Empty(h.Seen);
    }

    [Theory]
    [InlineData(HttpStatusCode.OK, """{"open":false}""")]
    [InlineData(HttpStatusCode.NotFound, "Not Found")]
    public async Task ClosedOrMissingClaimWindowGoesStraightToTheHome(HttpStatusCode status, string body)
    {
        var entered = 0;
        var h = new Handler((status, body));
        Assert.False(await StartFlow.ClaimFirstAsync(true, Api(h, new Signer()), () => { entered++; return Task.CompletedTask; }));
        Assert.Equal(1, entered);
    }

    [Theory]
    [InlineData(null, false, SubscriptionKind.Unknown)]
    [InlineData("parent", false, SubscriptionKind.Unknown)] // role known but billing unread: no purchase buttons
    public void AnUnknownRoleOrUnreadBillingNeverOffersPurchase(string? role, bool paid, SubscriptionKind expected)
        => Assert.Equal(expected, SubscriptionView.Decide(role, null, paid));

    [Fact]
    public void PurchaseButtonsAppearOnlyOnAnUnpaidParent()
    {
        var active = new Billing(true, "active"); var lapsed = new Billing(false, "past_due");
        Assert.Equal(SubscriptionKind.Unknown, SubscriptionView.Decide(null, active, false));
        Assert.Equal(SubscriptionKind.ParentOffers, SubscriptionView.Decide("parent", lapsed, false));
        Assert.Equal(SubscriptionKind.ParentActive, SubscriptionView.Decide("parent", active, false));
        Assert.Equal(SubscriptionKind.ParentPaid, SubscriptionView.Decide("parent", lapsed, true));
        Assert.Equal(SubscriptionKind.ChildActive, SubscriptionView.Decide("child", active, false));
        Assert.Equal(SubscriptionKind.ChildInactive, SubscriptionView.Decide("child", lapsed, false));
    }

    [Fact]
    public void QuickTapPatchesMatchTheIPhoneApp()
    {
        Device D(string kind, bool? on = null, double? pos = null, string? bot = null) => new("d", "n", "r", kind, "live", true, On: on, Position: pos, BotMode: bot);
        Assert.Equal("{ on = True }", D("bot").QuickPatch().ToString());
        Assert.Equal("{ on = False }", D("light", on: true).QuickPatch().ToString());
        Assert.Equal("{ on = True }", D("plug").QuickPatch().ToString());
        Assert.Equal("{ position = 100, on = True }", D("curtain", pos: 0).QuickPatch().ToString());
        Assert.Equal("{ position = 0, on = False }", D("curtain", pos: 40).QuickPatch().ToString());
    }

    [Fact]
    public async Task DeleteWithNoHomeIsNotAFailure()
    {
        var h = new Handler((HttpStatusCode.NotFound, """{"deleted":false}"""));
        await Api(h, new Signer()).DeleteAccountDataAsync();
        Assert.Equal(HttpMethod.Delete, h.Seen[0].Method);
    }

    [Fact]
    public async Task PaidDateAndClaimBodiesMatchTheServerRoutes()
    {
        var h = new Handler((HttpStatusCode.OK, """{"paidUntil":5}"""), (HttpStatusCode.OK, """{"ok":true}"""), (HttpStatusCode.OK, """{"ok":true}"""));
        var api = Api(h, new Signer());
        await api.StatePaidUntilAsync(1795000000000);
        await api.ClaimGoogleAsync("tok", "n1");
        await api.ClaimPasswordAsync("a@b", "pw");
        Assert.Equal(["""{"paidUntil":1795000000000}""", """{"method":"google","idToken":"tok","nonce":"n1"}""", """{"method":"password","email":"a@b","password":"pw"}"""], h.Bodies);
    }
}
