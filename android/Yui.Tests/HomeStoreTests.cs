using System.Net;
using System.Text;
using Xunit;
using Yui.Core;
using Yui.Services;

public class HomeStoreTests
{
    private sealed class Signer : IRequestSigner
    {
        public string? Header(string method, string url, byte[]? body) => "k";
        public void UseServerTime(long nowMs) { }
    }

    // Answers GET /api/home with the next scripted reply; remembers the If-None-Match it was sent.
    private sealed class Server(params (HttpStatusCode, string, string?)[] replies) : HttpMessageHandler
    {
        public List<string?> IfNoneMatch = [];
        private int i;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            IfNoneMatch.Add(request.Headers.TryGetValues("If-None-Match", out var v) ? v.Single() : null);
            var (code, body, etag) = replies[Math.Min(i++, replies.Length - 1)];
            var r = new HttpResponseMessage(code) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
            if (etag is not null) r.Headers.TryAddWithoutValidation("ETag", etag);
            return Task.FromResult(r);
        }
    }

    private const string A = """{"devices":[],"scenes":[{"id":"s1","name":"A"}]}""";
    private const string B = """{"devices":[],"scenes":[{"id":"s1","name":"B"}]}""";

    private static (HomeStore Store, Server Server) Make(params (HttpStatusCode, string, string?)[] replies)
    {
        var server = new Server(replies);
        return (new HomeStore(new YuiApi(new HttpClient(server), new Signer(), new Uri("https://yuihome.kitepon.dev"))), server);
    }

    [Fact]
    public async Task NotModifiedAnd304KeepTheSameInstanceAndSendTheETag()
    {
        var (store, server) = Make((HttpStatusCode.OK, A, "\"e1\""), (HttpStatusCode.NotModified, "", null));
        var first = await store.RefreshAsync();
        var second = await store.RefreshAsync();
        Assert.Same(first, second);
        Assert.Same(first, store.Latest);
        Assert.Equal([null, "\"e1\""], server.IfNoneMatch);
    }

    [Fact]
    public async Task IdenticalBytesWithoutAnETagStillKeepTheInstanceAndChangedBytesReplaceIt()
    {
        var (store, _) = Make((HttpStatusCode.OK, A, null), (HttpStatusCode.OK, A, null), (HttpStatusCode.OK, B, null));
        var first = await store.RefreshAsync();
        Assert.Same(first, await store.RefreshAsync());
        var third = await store.RefreshAsync();
        Assert.NotSame(first, third);
        Assert.Equal("B", third.Scenes.Single().Name);
    }

    [Fact]
    public async Task ClearForgetsTheHomeAndTheETag()
    {
        var (store, server) = Make((HttpStatusCode.OK, A, "\"e1\""), (HttpStatusCode.OK, B, "\"e2\""));
        await store.RefreshAsync();
        store.Clear();
        Assert.Null(store.Latest);
        Assert.Equal("B", (await store.RefreshAsync()).Scenes.Single().Name);
        Assert.Equal([null, null], server.IfNoneMatch);
    }

    [Fact]
    public async Task AnOpAnswerBecomesLatestAndTheNextRefreshIsUnconditional()
    {
        var (store, server) = Make((HttpStatusCode.OK, A, "\"e1\""), (HttpStatusCode.OK, B, "\"e2\""));
        await store.RefreshAsync();
        var op = new HomeSnapshot([], [new("s1", "op")]);
        Assert.Same(op, store.Set(op));
        Assert.Same(op, store.Latest);
        await store.RefreshAsync();
        Assert.Null(server.IfNoneMatch[1]);
    }
}
