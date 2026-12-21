using Xunit;
using Yui.Core;

public class AccountDeletionTests
{
    private static Task Step(List<string> log, string name) { log.Add(name); return Task.CompletedTask; }

    private static Task Run(List<string> log, Func<Task<string?>> role) =>
        AccountDeletion.RunAsync(role, () => Step(log, "data"), () => Step(log, "others"), () => Step(log, "leave"), () => log.Add("finish"));

    [Fact]
    public async Task ParentRunsAllFourStepsInOrder()
    {
        var log = new List<string>();
        await Run(log, () => Task.FromResult<string?>("parent"));
        Assert.Equal(["data", "others", "leave", "finish"], log);
    }

    [Fact]
    public async Task ChildNeverTouchesTheHomeOrOtherDevices()
    {
        var log = new List<string>();
        await Run(log, () => Task.FromResult<string?>("child"));
        Assert.Equal(["leave", "finish"], log);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("guest")]
    public async Task UnknownRoleDeletesNothing(string? role)
    {
        var log = new List<string>();
        var e = await Assert.ThrowsAsync<YuiApiException>(() => Run(log, () => Task.FromResult(role)));
        Assert.Empty(log);
        Assert.Equal(AccountDeletion.UnknownRole, e.Message);
    }

    [Fact]
    public async Task UnreachableServerDeletesNothing()
    {
        var log = new List<string>();
        await Assert.ThrowsAsync<HttpRequestException>(() => Run(log, () => throw new HttpRequestException()));
        Assert.Empty(log);
    }
}
