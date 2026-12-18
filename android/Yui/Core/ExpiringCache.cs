namespace Yui.Core;

/// <summary>Values by key that are good for <paramref name="ttl"/> after they were put (the analysis ranges: 60 s).</summary>
public sealed class ExpiringCache<TKey, TValue>(TimeSpan ttl, Func<DateTimeOffset>? now = null) where TKey : notnull
{
    private readonly Dictionary<TKey, (DateTimeOffset At, TValue Value)> items = [];
    private DateTimeOffset Now => now?.Invoke() ?? DateTimeOffset.UtcNow;

    public bool TryGet(TKey key, out TValue value)
    {
        if (items.TryGetValue(key, out var item) && Now - item.At < ttl) { value = item.Value; return true; }
        value = default!;
        return false;
    }

    public void Put(TKey key, TValue value) => items[key] = (Now, value);
}
