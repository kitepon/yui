import SwiftUI

struct DeviceActionEditor: View {
    @Binding var draft: DeviceActionDraft
    let devices: [Device]
    let isAutomation: Bool

    private var device: Device? { devices.first { $0.id == draft.deviceId } }
    private var modes: [String] {
        guard let device else { return [] }
        let order = ["cool", "heat", "dry", "humidify", "fan", "auto"]
        if let supported = device.acModes { return order.filter { supported[$0] != nil } }
        return order.filter { $0 != "humidify" }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Menu {
                ForEach(devices) { candidate in
                    Button("\(candidate.room) · \(candidate.name)") {
                        draft.deviceId = candidate.id
                        draft.match = ["id": candidate.id]
                        draft.patch = DevicePatchDraft()
                        draft.patch.on = true
                        if candidate.kind == "curtain" { draft.patch.position = 100 }
                    }
                }
            } label: {
                HStack {
                    Text(device.map { "\($0.room) · \($0.name)" } ?? L("auto.existingCondition"))
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(YuiTheme.fg)
                    Spacer()
                    Image(systemName: "chevron.up.chevron.down")
                        .foregroundStyle(YuiTheme.accent)
                }
                .frame(minHeight: 44)
            }

            if device == nil {
                Text(isAutomation ? L("auto.chooseDevice") : L("auto.keepExistingNote"))
                    .font(.system(size: 12))
                    .foregroundStyle(YuiTheme.muted)
            } else if let device {
                if device.isMomentary {
                    Label(L("device.actionPress"), systemImage: "hand.tap")
                        .foregroundStyle(YuiTheme.accent)
                } else if device.kind != "curtain" {
                    Toggle(L("device.power"), isOn: Binding(
                        get: { draft.patch.on ?? device.on ?? true },
                        set: { draft.patch.on = $0 }
                    ))
                    .tint(YuiTheme.accent)
                    .foregroundStyle(YuiTheme.fg)
                }

                if device.kind == "light" {
                    slider(L("device.brightness"), value: Binding(
                        get: { draft.patch.brightness ?? device.brightness ?? 80 },
                        set: { draft.patch.brightness = $0 }
                    ), range: 1...100, unit: "%")
                }
                if device.kind == "curtain" {
                    HStack(spacing: 8) {
                        Button(L("device.actionClose")) { draft.patch.position = 0; draft.patch.on = false }
                        Button(L("device.actionOpen")) { draft.patch.position = 100; draft.patch.on = true }
                    }
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(YuiTheme.accent)
                    slider(L("device.opening"), value: Binding(
                        get: { draft.patch.position ?? device.position ?? 0 },
                        set: { draft.patch.position = $0; draft.patch.on = $0 > 0 }
                    ), range: 0...100, unit: "%")
                }
                if device.kind == "ac" {
                    acFields(device)
                }
                if isAutomation {
                    Toggle(L("auto.skipConsecutive"), isOn: $draft.skipContinuous)
                        .tint(YuiTheme.accent)
                        .foregroundStyle(YuiTheme.fg)
                }
            }
        }
        .padding(16)
        .background(YuiTheme.surfaceRaised, in: RoundedRectangle(cornerRadius: 17))
    }

    private func acFields(_ device: Device) -> some View {
        let mode = draft.patch.mode ?? device.mode ?? modes.first ?? "auto"
        let temps = device.acModes?[mode]?.compactMap(Double.init) ?? (16...32).map(Double.init)
        return VStack(alignment: .leading, spacing: 12) {
            Menu {
                ForEach(modes, id: \.self) { value in
                    Button(modeLabel(value)) { draft.patch.mode = value }
                }
            } label: {
                settingRow(L("device.operation"), value: modeLabel(mode))
            }
            if !temps.isEmpty {
                Menu {
                    ForEach(temps, id: \.self) { value in
                        Button(String(format: "%.0f°", value)) { draft.patch.targetTemp = value }
                    }
                } label: {
                    settingRow(L("device.targetTemp"), value: String(format: "%.0f°", draft.patch.targetTemp ?? device.targetTemp ?? temps[0]))
                }
            }
            if mode == "dry" || mode == "humidify" {
                let choices = mode == "dry" ? [0, 50, 55, 60] : [0, 40, 45, 50]
                if device.targetHumidity != nil || device.connector == "daikin" || mode == "humidify" && device.acModes?["humidify"] != nil {
                    Menu {
                        ForEach(choices, id: \.self) { value in
                            Button(value == 0 ? L("device.continuous") : "\(value)%") { draft.patch.targetHumidity = Double(value) }
                        }
                    } label: {
                        let humidity = Int(draft.patch.targetHumidity ?? device.targetHumidity ?? 50)
                        settingRow(L("device.targetHumidity"), value: humidity == 0 ? L("device.continuous") : "\(humidity)%")
                    }
                }
            }
            if ["auto", "cool", "heat", "fan"].contains(mode) && (device.fanSpeed != nil || device.connector == "daikin") {
                Menu {
                    ForEach(["auto", "quiet", "1", "2", "3", "4", "5"], id: \.self) { value in
                        Button(fanSpeedLabel(value)) { draft.patch.fanSpeed = value }
                    }
                } label: {
                    settingRow(L("device.fanSpeed"), value: fanSpeedLabel(draft.patch.fanSpeed ?? device.fanSpeed ?? "auto"))
                }
            }
            if ["auto", "cool", "heat", "fan", "dry"].contains(mode) && (device.fanSwing != nil || device.connector == "daikin") {
                Menu {
                    ForEach(["auto", "off", "vertical", "horizontal", "both"], id: \.self) { value in
                        Button(swingLabel(value)) { draft.patch.fanSwing = value }
                    }
                } label: {
                    settingRow(L("device.windDirection"), value: swingLabel(draft.patch.fanSwing ?? device.fanSwing ?? "auto"))
                }
            }
        }
    }

    private func slider(_ title: String, value: Binding<Double>, range: ClosedRange<Double>, unit: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(title).foregroundStyle(YuiTheme.fg)
                Spacer()
                Text("\(Int(value.wrappedValue))\(unit)").foregroundStyle(YuiTheme.accent)
            }
            .font(.system(size: 13))
            Slider(value: value, in: range, step: 1).tint(YuiTheme.accent)
        }
    }

    private func settingRow(_ title: String, value: String) -> some View {
        HStack {
            Text(title).foregroundStyle(YuiTheme.fg)
            Spacer()
            Text(value).foregroundStyle(YuiTheme.accent)
            Image(systemName: "chevron.down").foregroundStyle(YuiTheme.muted)
        }
        .font(.system(size: 13))
        .frame(minHeight: 42)
    }

    private func modeLabel(_ mode: String) -> String {
        ["cool": L("device.modeCool"), "heat": L("device.modeHeat"), "dry": L("device.modeDry"), "humidify": L("device.modeHumidify"), "fan": L("device.modeFan"), "auto": L("common.auto")][mode] ?? mode
    }

    private func fanSpeedLabel(_ value: String) -> String {
        ["auto": L("common.auto"), "quiet": L("device.quiet")][value] ?? value
    }

    private func swingLabel(_ value: String) -> String {
        ["auto": L("common.auto"), "off": L("device.dirFixed"), "vertical": L("device.dirVertical"), "horizontal": L("device.dirHorizontal"), "both": L("device.dirBoth")][value] ?? value
    }
}
