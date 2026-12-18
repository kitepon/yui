using Yui.Core;

namespace Yui.Services;

/// <summary>The last HomeSnapshot with the ETag and bytes it came with. A screen shows <see cref="Latest"/> at once and refreshes; the same instance comes back while the home is unchanged, so a screen can skip its rebuild. Memory only.</summary>
public sealed class HomeStore(YuiApi api)
{
    private string? etag;
    private byte[]? raw;
    private int generation;

    public HomeSnapshot? Latest { get; private set; }

    /// <summary>GET /api/home, conditional while a snapshot is held. Unchanged (304 or identical bytes) returns the held instance.</summary>
    public async Task<HomeSnapshot> RefreshAsync(CancellationToken ct = default)
    {
        var mine = generation;
        var reply = await api.HomeIfChangedAsync(Latest is null ? null : etag, ct);
        if (mine != generation) return reply.Snapshot ?? await api.HomeAsync(ct); // cleared meanwhile (sign-out, leave, 401): hand the caller a fresh home, keep nothing
        if (reply.Snapshot is null || (Latest is not null && raw is not null && reply.Raw.AsSpan().SequenceEqual(raw))) { etag = reply.ETag ?? etag; return Latest!; }
        (Latest, etag, raw) = (reply.Snapshot, reply.ETag, reply.Raw);
        return Latest;
    }

    /// <summary>An op's answer is the newest home; its bytes and ETag are unknown, so the next refresh is unconditional.</summary>
    public HomeSnapshot Set(HomeSnapshot home)
    {
        (Latest, etag, raw) = (home, null, null);
        generation++;
        return home;
    }

    /// <summary>Sign-out, leaving the home, account deletion, 401: the next account must never see this home.</summary>
    public void Clear()
    {
        (Latest, etag, raw) = (null, null, null);
        generation++;
    }
}
