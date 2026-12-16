using Xunit;
using Yui.Core;

public class DeviceControlsTests
{
	private static Device Ac(string? mode = "cool", double? target = null, Dictionary<string, List<string>>? modes = null, string? connector = null, string? fan = null) =>
		new("a", "エアコン", "居間", "ac", "live", true, Connector: connector, Mode: mode, TargetTemp: target, AcModes: modes, FanSpeed: fan);

	[Fact]
	public void ModesWithoutReportAreEverythingButHumidify() =>
		Assert.Equal(["cool", "heat", "dry", "fan", "auto"], DeviceControls.Modes(Ac()));

	[Fact]
	public void ModesFollowTheUnitInFixedOrder() =>
		Assert.Equal(["cool", "humidify"], DeviceControls.Modes(Ac(modes: new() { ["humidify"] = [], ["cool"] = [] })));

	[Fact]
	public void TemperaturesComeFromTheModeAndSkipJunk()
	{
		var d = Ac(modes: new() { ["cool"] = ["18", "x", "18.5"] });
		Assert.Equal([18.0, 18.5], DeviceControls.Temperatures(d));
		Assert.Empty(DeviceControls.Temperatures(Ac(mode: "heat", modes: new() { ["cool"] = ["18"] })));
		Assert.Equal(17, DeviceControls.Temperatures(Ac()).Count);
	}

	[Fact]
	public void StepGoesToNeighbourNearestAndClamps()
	{
		var modes = new Dictionary<string, List<string>> { ["cool"] = ["18", "20", "22"] };
		Assert.Equal(22, DeviceControls.StepTemperature(Ac(target: 20, modes: modes), 1));
		Assert.Equal(20, DeviceControls.StepTemperature(Ac(target: 19, modes: modes), 1)); // nearest is 18 (first of the ties), then up
		Assert.Equal(22, DeviceControls.StepTemperature(Ac(target: 22, modes: modes), 1));
		Assert.Equal(25, DeviceControls.StepTemperature(Ac(), -1)); // default target 26
		Assert.Null(DeviceControls.StepTemperature(Ac(mode: "heat", modes: modes), 1));
	}

	[Fact]
	public void AvailabilityRules()
	{
		Assert.False(DeviceControls.CanSetHumidity(Ac("cool", connector: "daikin")));
		Assert.True(DeviceControls.CanSetHumidity(Ac("dry", connector: "daikin")));
		Assert.False(DeviceControls.CanSetHumidity(Ac("dry")));
		Assert.True(DeviceControls.CanSetHumidity(Ac("humidify", modes: new() { ["humidify"] = [] })));
		Assert.True(DeviceControls.CanSetFanSpeed(Ac(null, fan: "1")));
		Assert.False(DeviceControls.CanSetFanSpeed(Ac("dry", fan: "1")));
		Assert.True(DeviceControls.CanSetFanSwing(Ac("dry", connector: "daikin")));
		Assert.False(DeviceControls.CanSetFanSwing(Ac("heat")));
	}

	[Fact]
	public void ActionTitleAndPatch()
	{
		var bot = new Device("b", "b", "r", "bot", "live", true, On: true, BotMode: "press");
		Assert.Equal("押す", DeviceControls.ActionTitle(bot));
		Assert.Equal(true, DeviceControls.ActionPatch(bot)["on"]);
		var lockOn = new Device("l", "l", "r", "lock", "live", true, On: true);
		Assert.Equal("解錠する", DeviceControls.ActionTitle(lockOn));
		Assert.Equal(false, DeviceControls.ActionPatch(lockOn)["on"]);
	}

	[Fact]
	public void RoomChoicesIncludeCurrentOnce() =>
		Assert.Equal(["寝室", "居間"], DeviceControls.RoomChoices(["居間", "寝室"], "居間").OrderBy(r => r == "居間").ToList());

	[Fact]
	public void SaveNeedsAChangeAndAName()
	{
		var d = Ac();
		Assert.False(DeviceControls.CanSaveMeta(d, "エアコン", "居間"));
		Assert.False(DeviceControls.CanSaveMeta(d, "  ", "寝室"));
		Assert.True(DeviceControls.CanSaveMeta(d, "エアコン", "寝室"));
	}
}
