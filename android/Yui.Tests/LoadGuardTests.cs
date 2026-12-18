using Xunit;
using Yui.Core;

public class LoadGuardTests
{
    [Fact]
    public async Task AnOlderLoadThatAnswersLateIsDroppedAndNeverFails()
    {
        var guard = new LoadGuard();
        var slow = new TaskCompletionSource<int>();
        var shown = new List<int>();
        var first = guard.RunAsync(async ct => { await slow.Task; ct.ThrowIfCancellationRequested(); return 1; }, shown.Add);
        var second = guard.RunAsync(_ => Task.FromResult(2), shown.Add);
        Assert.True(await second);
        slow.SetResult(0);
        Assert.False(await first); // cancelled: false, no OperationCanceledException
        Assert.Equal([2], shown);
        Assert.False(guard.Loading);
    }

    [Fact]
    public async Task ASupersededLoadThatFailsIsDropped()
    {
        var guard = new LoadGuard();
        var slow = new TaskCompletionSource<int>();
        var first = guard.RunAsync<int>(async _ => { await slow.Task; throw new HttpRequestException("down"); }, _ => { });
        await guard.RunAsync(_ => Task.FromResult(2), _ => { });
        slow.SetResult(0);
        Assert.False(await first);
    }

    [Fact]
    public async Task TheLatestLoadsFailureStillReachesTheCaller()
    {
        var guard = new LoadGuard();
        await Assert.ThrowsAsync<HttpRequestException>(() => guard.RunAsync<int>(_ => throw new HttpRequestException("down"), _ => { }));
        Assert.False(guard.Loading);
    }

    [Fact]
    public async Task CancelMakesAnInFlightLoadStale()
    {
        var guard = new LoadGuard();
        var slow = new TaskCompletionSource<int>();
        var shown = new List<int>();
        var run = guard.RunAsync(async _ => await slow.Task, shown.Add);
        Assert.True(guard.Loading);
        guard.Cancel(); // a cached answer took over
        slow.SetResult(1);
        Assert.False(await run);
        Assert.Empty(shown);
    }

    [Fact]
    public void ACachedRangeIsGoodForSixtySecondsOnly()
    {
        var now = DateTimeOffset.Parse("2026-12-18T00:00:00Z");
        var cache = new ExpiringCache<int, string>(TimeSpan.FromSeconds(60), () => now);
        cache.Put(7, "week");
        now = now.AddSeconds(59);
        Assert.True(cache.TryGet(7, out var v) && v == "week");
        Assert.False(cache.TryGet(1, out _)); // ranges are cached apart
        now = now.AddSeconds(1);
        Assert.False(cache.TryGet(7, out _));
    }
}
