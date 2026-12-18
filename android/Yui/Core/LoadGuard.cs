namespace Yui.Core;

/// <summary>One screen's loads: a new load cancels the one in flight, and an answer that is no longer the latest is dropped, so overlapping taps never show stale data or an error.</summary>
public sealed class LoadGuard
{
    private CancellationTokenSource? cts;
    private int revision, inFlight;

    /// <summary>True while any load is still running (a cancelled one counts until it has returned).</summary>
    public bool Loading => inFlight > 0;

    /// <summary>Makes every load in flight stale (a cached answer replaces them).</summary>
    public void Cancel()
    {
        revision++;
        cts?.Cancel();
    }

    /// <summary>Runs <paramref name="fetch"/>, then <paramref name="apply"/> only if no newer load or <see cref="Cancel"/> came meanwhile. Returns whether it was applied. A superseded load's failure (cancellation included) is dropped.</summary>
    public async Task<bool> RunAsync<T>(Func<CancellationToken, Task<T>> fetch, Action<T> apply)
    {
        Cancel();
        var mine = revision;
        var source = cts = new CancellationTokenSource();
        inFlight++;
        try
        {
            var result = await fetch(source.Token);
            if (mine != revision) return false;
            apply(result);
            return true;
        }
        catch (Exception) when (mine != revision) { return false; }
        finally { inFlight--; }
    }
}
