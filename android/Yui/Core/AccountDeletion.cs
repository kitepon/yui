namespace Yui.Core;

/// <summary>Delete account, gated by the live role: only a parent erases the home and the other keys; a child only leaves it. An unknown role deletes nothing.</summary>
public static class AccountDeletion
{
    public static string UnknownRole => AppStrings.T("error.roleCheckFailed");

    public static async Task RunAsync(Func<Task<string?>> liveRole, Func<Task> deleteData, Func<Task> signOutOthers, Func<Task> leave, Action finish)
    {
        var role = await liveRole();
        if (role is not ("parent" or "child")) throw new YuiApiException(409, UnknownRole);
        if (role == "parent")
        {
            await deleteData();
            await signOutOthers();
        }
        await leave();
        finish(); // DeleteKey, SignOutLocal, Forget, clear the signed-out flag
    }
}
