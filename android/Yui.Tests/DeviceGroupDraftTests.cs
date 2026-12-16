using Xunit;
using Yui.Core;

public class DeviceGroupDraftTests
{
    private static Device Dev(string id, string kind = "plug", string source = "live") => new(id, id, "居間", kind, source, true);

    [Fact]
    public void NewDraftNeedsNameDevicesAndMinutes()
    {
        var d = new DeviceGroupDraft(null);
        Assert.Equal("10", d.LockMinutes);
        Assert.Equal(DeviceGroupIssue.Name, d.Issue);
        d.Name = " 換気扇 ";
        Assert.Equal(DeviceGroupIssue.Devices, d.Issue);
        d.Select("a", true);
        d.Select("a", true);
        Assert.Single(d.DeviceIds);
        Assert.Null(d.Issue);
        d.Select("a", false);
        Assert.Equal(DeviceGroupIssue.Devices, d.Issue);
    }

    [Theory]
    [InlineData("1", 1)] [InlineData("1440", 1440)] [InlineData(" ６０ ", 60)] [InlineData("0", null)]
    [InlineData("1441", null)] [InlineData("1.5", null)] [InlineData("", null)] [InlineData("-3", null)]
    public void MinutesStayInRange(string text, int? expected)
    {
        var d = new DeviceGroupDraft(null) { LockMinutes = text };
        Assert.Equal(expected, d.Minutes);
    }

    [Fact]
    public void EditingKeepsTheGroupAsItIs()
    {
        var d = new DeviceGroupDraft(new HomeDeviceGroup("g", "換気扇", ["a", "gone"], 60));
        Assert.Equal(["a", "gone"], d.DeviceIds);
        Assert.Equal(60, d.Minutes);
    }

    [Fact]
    public void EligibleAreLiveNonSensors_AndOtherGroupsAreFound()
    {
        var home = new HomeSnapshot([Dev("a"), Dev("s", "sensor"), Dev("demo", source: "demo")], [], DeviceGroups: [new("g1", "A", ["a"], 5), new("g2", "B", ["x"], 5)]);
        Assert.Equal(["a"], DeviceGroupDraft.Eligible(home).Select(x => x.Id));
        Assert.Equal("g1", DeviceGroupDraft.OtherGroup(home, "g2", "a")?.Id);
        Assert.Null(DeviceGroupDraft.OtherGroup(home, "g1", "a"));
        Assert.Equal("a、見つからない機器", DeviceGroupDraft.MemberNames(home, new("g", "G", ["a", "zz"], 1)));
    }

    [Fact]
    public void LockEndsAfterTheMinutes()
    {
        var g = new HomeDeviceGroup("g", "G", ["a"], 10);
        var s = new GroupState("2026-10-11T12:00:00.000Z", "a");
        Assert.Equal(DateTimeOffset.Parse("2026-10-11T12:10:00Z"), DeviceGroupDraft.LockedUntil(s, g, DateTimeOffset.Parse("2026-10-11T12:05:00Z")));
        Assert.Null(DeviceGroupDraft.LockedUntil(s, g, DateTimeOffset.Parse("2026-10-11T12:10:00Z")));
        Assert.Null(DeviceGroupDraft.LockedUntil(s with { OperatedAt = "bad" }, g, DateTimeOffset.Parse("2026-10-11T12:05:00Z")));
    }
}
