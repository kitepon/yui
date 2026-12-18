namespace Yui.Core;

/// <summary>What the start tap did: nothing (purchase not completed), registered a new entry, or resumed the entry this device already holds (after a local sign-out).</summary>
public enum StartOutcome { Cancelled, Fresh, Resumed }

public static class StartFlow
{
    /// <summary>After the start tap and before the paid date makes the home (<c>enterHome</c>): true when the legacy claim screen must come first. Only a fresh start can claim; a resumed entry already has its home and goes straight in, since the server answers entry_has_home. The order is the contract.</summary>
    public static async Task<bool> ClaimFirstAsync(bool fresh, YuiApi api, Func<Task> enterHome)
    {
        if (!fresh) { await enterHome(); return false; }
        if (await api.ClaimOpenAsync()) return true;
        await enterHome();
        return false;
    }
}
