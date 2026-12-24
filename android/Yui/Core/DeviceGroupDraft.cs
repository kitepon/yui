using System.Globalization;

namespace Yui.Core;

public enum DeviceGroupIssue { Name, Devices, Minutes }

/// <summary>The editable state of one device group and its validation, mirroring ios/Yui/DeviceGroupDraft.swift and the server's parseNativeDeviceGroup.</summary>
public sealed class DeviceGroupDraft
{
    public const int MinMinutes = 1;
    public const int MaxMinutes = 1440;

    public string Name { get; set; }
    public string LockMinutes { get; set; }
    public List<string> DeviceIds { get; }

    public DeviceGroupDraft(HomeDeviceGroup? group)
    {
        Name = group?.Name ?? "";
        DeviceIds = [.. group?.DeviceIds ?? []];
        LockMinutes = (group?.LockMinutes ?? 10).ToString(CultureInfo.InvariantCulture);
    }

    /// <summary>The minutes as an integer in 1..1440; full-width digits and surrounding spaces count as the same number.</summary>
    public int? Minutes
    {
        get
        {
            var text = new string(LockMinutes.Select(c => c is >= '\uFF10' and <= '\uFF19' ? (char)('0' + (c - '\uFF10')) : c).ToArray()).Trim();
            return int.TryParse(text, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var v) && v is >= MinMinutes and <= MaxMinutes ? v : null;
        }
    }

    public DeviceGroupIssue? Issue =>
        string.IsNullOrWhiteSpace(Name) ? DeviceGroupIssue.Name
        : DeviceIds.Count == 0 ? DeviceGroupIssue.Devices
        : Minutes is null ? DeviceGroupIssue.Minutes
        : null;

    public static string Message(DeviceGroupIssue issue) => issue switch
    {
        DeviceGroupIssue.Name => AppStrings.T("group.errName"),
        DeviceGroupIssue.Devices => AppStrings.T("group.errDevices"),
        _ => AppStrings.T("group.errMinutes"),
    };

    public void Select(string id, bool selected)
    {
        if (selected && !DeviceIds.Contains(id)) DeviceIds.Add(id);
        else if (!selected) DeviceIds.RemoveAll(d => d == id);
    }

    /// <summary>The devices a group can take: the live ones except sensors (the server's activeDevices rule).</summary>
    public static IReadOnlyList<Device> Eligible(HomeSnapshot home) => home.LiveDevices.Where(d => d.Kind != "sensor").ToList();

    /// <summary>The other group that already holds the device, if any (a device belongs to one group).</summary>
    public static HomeDeviceGroup? OtherGroup(HomeSnapshot home, string? groupId, string deviceId) =>
        home.DeviceGroups?.FirstOrDefault(g => g.Id != groupId && g.DeviceIds.Contains(deviceId));

    public static string MemberNames(HomeSnapshot home, HomeDeviceGroup group) =>
        AppStrings.ListJoin(group.DeviceIds.Select(id => home.Devices.FirstOrDefault(d => d.Id == id)?.Name ?? AppStrings.T("group.missingDevice")));

    /// <summary>When the group stops automations until, or null when the stop is over or its time cannot be read.</summary>
    public static DateTimeOffset? LockedUntil(GroupState state, HomeDeviceGroup group, DateTimeOffset now) =>
        AnalysisView.ParseTime(state.OperatedAt)?.AddMinutes(group.LockMinutes) is { } until && until > now ? until : null;
}
