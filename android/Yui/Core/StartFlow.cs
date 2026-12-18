namespace Yui.Core;

public static class StartFlow
{
    /// <summary>After a fresh start registered the key and before the paid date makes the home (<c>enterHome</c>): true when the legacy claim screen must come first. The server answers entry_has_home once the home exists, so the order is the contract.</summary>
    public static async Task<bool> ClaimFirstAsync(YuiApi api, Func<Task> enterHome)
    {
        if (await api.ClaimOpenAsync()) return true;
        await enterHome();
        return false;
    }
}
