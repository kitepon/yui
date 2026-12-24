import SwiftUI

struct AutomationTriggerDraft {
    var type = "time"
    var repeatType = "daily"
    var hour = 7
    var minute = 0
    var everyHours = 2
    var days = Set([0, 6])
    var deviceId = ""
    var deviceOn = true
    var sceneId = ""
    var metric = "temperature"
    var op = "gte"
    var value = 28.0
    var valueMax = 30.0
    var hysteresis = "0"

    init(_ current: AutomationTrigger? = nil) {
        guard let current else { return }
        type = current.type
        repeatType = current.repeat ?? "daily"
        hour = current.hour ?? 7
        minute = current.minute ?? 0
        everyHours = current.everyHours ?? 2
        days = Set(current.days ?? [0, 6])
        deviceId = current.deviceId ?? ""
        deviceOn = current.deviceOn ?? true
        sceneId = current.sceneId ?? ""
        metric = current.metric ?? "temperature"
        op = current.op ?? "gte"
        value = current.value ?? 28
        valueMax = current.valueMax ?? 30
        hysteresis = current.hysteresis.map { String($0) } ?? "0"
    }

    var hysteresisValue: Double? {
        let text = hysteresis.trimmingCharacters(in: .whitespacesAndNewlines)
            .applyingTransform(.fullwidthToHalfwidth, reverse: false)?
            .replacingOccurrences(of: ",", with: ".") ?? hysteresis // the decimal pad types the region's separator
        guard text.range(of: #"^(?:[0-9]+(?:\.[0-9]?)?|\.[0-9])$"#, options: .regularExpression) != nil,
              let value = Double(text), (0...100).contains(value) else { return nil }
        return value
    }

    func dictionary() throws -> [String: Any] {
        switch type {
        case "time":
            if repeatType == "interval" {
                return ["type": "time", "repeat": repeatType, "everyHours": everyHours]
            }
            var result: [String: Any] = ["type": "time", "repeat": repeatType, "hour": hour, "minute": minute]
            if repeatType == "weekly" { result["days"] = days.sorted() }
            return result
        case "device":
            return ["type": "device", "deviceId": deviceId, "deviceOn": deviceOn]
        case "scene":
            return ["type": "scene", "sceneId": sceneId]
        default:
            guard let hysteresisValue else {
                throw YuiError.message(L("auto.errHysteresis"))
            }
            var result: [String: Any] = ["type": "sensor", "deviceId": deviceId, "metric": metric, "op": op, "value": value,
                                         "hysteresis": hysteresisValue]
            if op == "between" { result["valueMax"] = valueMax }
            return result
        }
    }
}

struct AutomationEditorView: View {
    @EnvironmentObject private var session: SessionStore
    @Environment(\.dismiss) private var dismiss
    let automation: HomeAutomation?
    @State private var name: String
    @State private var enabled: Bool
    @State private var stopOnMatch: Bool
    @State private var trigger: AutomationTriggerDraft
    @State private var actions: [DeviceActionDraft]
    @State private var message: String?
    @State private var confirmRemove = false
    @FocusState private var hysteresisFocused: Bool

    init(automation: HomeAutomation?) {
        self.automation = automation
        _name = State(initialValue: automation?.name ?? "")
        _enabled = State(initialValue: automation?.enabled ?? true)
        _stopOnMatch = State(initialValue: automation?.stopOnMatch == true)
        _trigger = State(initialValue: AutomationTriggerDraft(automation?.trigger))
        _actions = State(initialValue: (automation?.actions ?? []).map(DeviceActionDraft.init(automationAction:)))
    }

    private var devices: [Device] { (session.home?.liveDevices ?? []).filter { $0.kind != "sensor" } }
    private var sensors: [Device] {
        (session.home?.liveDevices ?? []).filter { $0.kind == "sensor" || $0.kind == "ac" && ($0.temperature != nil || $0.outdoorTemp != nil) }
    }
    private var scenes: [HomeScene] { session.home?.scenes ?? [] }
    private var actionDevices: [Device] {
        trigger.type == "sensor" && trigger.op == "between" ? devices.filter(\.reportsActuatorState) : devices
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                HStack {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("AUTOMATION EDITOR")
                            .font(.system(size: 11, weight: .bold, design: .rounded))
                            .tracking(3)
                            .foregroundStyle(YuiTheme.accent)
                        Text(automation == nil ? L("auto.createTitle") : L("auto.editTitle"))
                            .font(.system(size: 28, weight: .semibold, design: .rounded))
                            .foregroundStyle(YuiTheme.fg)
                    }
                    Spacer()
                    Button(L("common.close")) { dismiss() }.foregroundStyle(YuiTheme.accent)
                }

                VStack(alignment: .leading, spacing: 14) {
                    TextField(L("auto.namePlaceholder"), text: $name)
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundStyle(YuiTheme.fg)
                    Toggle(L("auto.enabled"), isOn: $enabled)
                        .tint(YuiTheme.accent)
                        .foregroundStyle(YuiTheme.fg)
                }
                .padding(18)
                .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 20))

                triggerSection
                actionSection

                Toggle(L("auto.stopBelow"), isOn: $stopOnMatch)
                    .font(.system(size: 13))
                    .tint(YuiTheme.accent)
                    .foregroundStyle(YuiTheme.fg)
                    .padding(17)
                    .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 18))

                if let message {
                    Text(message).font(.system(size: 12)).foregroundStyle(YuiTheme.warning)
                }
                Button { Task { await save() } } label: {
                    Text(L("auto.save"))
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(YuiTheme.bg)
                        .frame(maxWidth: .infinity, minHeight: 55)
                        .background(YuiTheme.accent, in: RoundedRectangle(cornerRadius: 17))
                }
                .disabled(session.busy)

                if automation != nil {
                    Button(role: .destructive) { confirmRemove = true } label: {
                        Label(L("auto.delete"), systemImage: "trash")
                            .font(.system(size: 13))
                            .foregroundStyle(YuiTheme.warning)
                            .frame(maxWidth: .infinity, minHeight: 45)
                    }
                }
            }
            .padding(22)
            .padding(.top, 14)
        }
        .background(YuiTheme.bg.ignoresSafeArea())
        .confirmationDialog(L("auto.deleteConfirm"), isPresented: $confirmRemove) {
            Button(L("common.delete"), role: .destructive) {
                guard let automation else { return }
                Task { if await session.automationAction(automation, op: "automation-remove") { dismiss() } }
            }
        }
    }

    private var triggerSection: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(L("auto.triggerTitle"))
                .font(.system(size: 20, weight: .semibold, design: .rounded))
                .foregroundStyle(YuiTheme.fg)
            HStack(spacing: 6) {
                ForEach([("time", L("auto.triggerTime")), ("device", L("auto.triggerDevice")), ("sensor", L("auto.triggerSensor")), ("scene", L("auto.triggerScene"))], id: \.0) { item in
                    Button(item.1) {
                        trigger.type = item.0
                        if item.0 == "device" && !devices.contains(where: { $0.id == trigger.deviceId }) {
                            trigger.deviceId = devices.first?.id ?? ""
                        }
                        if item.0 == "sensor" { trigger.deviceId = sensors.first?.id ?? "" }
                        if item.0 == "scene" { trigger.sceneId = scenes.first?.id ?? "" }
                    }
                    .font(.system(size: 12, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.6)
                    .foregroundStyle(trigger.type == item.0 ? YuiTheme.bg : YuiTheme.muted)
                    .frame(maxWidth: .infinity, minHeight: 42)
                    .background(trigger.type == item.0 ? YuiTheme.accent : YuiTheme.surfaceRaised,
                                in: RoundedRectangle(cornerRadius: 12))
                }
            }
            triggerFields
        }
        .padding(17)
        .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 20))
    }

    @ViewBuilder private var triggerFields: some View {
        if trigger.type == "time" {
            Picker(L("auto.repeat"), selection: $trigger.repeatType) {
                Text(L("auto.repeatDaily")).tag("daily")
                Text(L("auto.repeatInterval")).tag("interval")
                Text(L("auto.repeatWeekdays")).tag("weekly")
            }
            .tint(YuiTheme.accent)
            if trigger.repeatType == "interval" {
                Stepper(L("auto.everyHours", ["hours": "\(trigger.everyHours)"]), value: $trigger.everyHours, in: 1...24)
                    .foregroundStyle(YuiTheme.fg)
            } else {
                Stepper("\(String(format: "%02d:%02d", trigger.hour, trigger.minute)) · \(L("auto.hour"))", value: $trigger.hour, in: 0...23)
                    .foregroundStyle(YuiTheme.fg)
                Stepper("\(L("auto.minute")) · \(trigger.minute)", value: $trigger.minute, in: 0...59)
                    .foregroundStyle(YuiTheme.fg)
                if trigger.repeatType == "weekly" {
                    HStack(spacing: 5) {
                        ForEach(0..<7) { day in
                            Button(AutomationTrigger.weekdays[day]) {
                                if trigger.days.contains(day) { trigger.days.remove(day) } else { trigger.days.insert(day) }
                            }
                            .font(.system(size: 12, weight: .bold)).lineLimit(1).minimumScaleFactor(0.6)
                            .foregroundStyle(trigger.days.contains(day) ? YuiTheme.bg : YuiTheme.muted)
                            .frame(maxWidth: .infinity, minHeight: 38)
                            .background(trigger.days.contains(day) ? YuiTheme.accent : YuiTheme.bg,
                                        in: RoundedRectangle(cornerRadius: 10))
                        }
                    }
                }
            }
        } else if trigger.type == "device" {
            Picker(L("auto.triggerDevice"), selection: $trigger.deviceId) {
                ForEach(devices) { device in Text(device.name).tag(device.id) }
            }.tint(YuiTheme.accent)
            Toggle(L("auto.whenTurnedOn"), isOn: $trigger.deviceOn).tint(YuiTheme.accent).foregroundStyle(YuiTheme.fg)
        } else if trigger.type == "scene" {
            Picker(L("auto.triggerScene"), selection: $trigger.sceneId) {
                ForEach(scenes) { scene in Text(scene.name).tag(scene.id) }
            }.tint(YuiTheme.accent)
        } else {
            Picker(L("auto.triggerSensor"), selection: $trigger.deviceId) {
                ForEach(sensors) { device in Text(device.name).tag(device.id) }
            }
            .tint(YuiTheme.accent)
            .onChange(of: trigger.deviceId) { _, _ in
                if !metrics.contains(trigger.metric) { trigger.metric = metrics.first ?? "temperature" }
            }
            Picker(L("metric.value"), selection: $trigger.metric) {
                ForEach(metrics, id: \.self) { metric in Text(metricLabel(metric)).tag(metric) }
            }
            .tint(YuiTheme.accent)
            Picker(L("auto.condition"), selection: $trigger.op) {
                Text(L("auto.opGte")).tag("gte")
                Text(L("auto.opLte")).tag("lte")
                Text(L("auto.opRange")).tag("between")
            }
            .tint(YuiTheme.accent)
            TextField(trigger.op == "between" ? L("auto.min") : L("auto.threshold"), value: $trigger.value, format: .number)
                .keyboardType(.decimalPad)
                .foregroundStyle(YuiTheme.fg)
                .padding(12)
                .background(YuiTheme.bg, in: RoundedRectangle(cornerRadius: 10))
            if trigger.op == "between" {
                TextField(L("auto.max"), value: $trigger.valueMax, format: .number)
                    .keyboardType(.decimalPad)
                    .foregroundStyle(YuiTheme.fg)
                    .padding(12)
                    .background(YuiTheme.bg, in: RoundedRectangle(cornerRadius: 10))
                Text(L("auto.rangeNote"))
                    .font(.system(size: 11))
                    .foregroundStyle(YuiTheme.muted)
            }
            VStack(alignment: .leading, spacing: 8) {
                Text(L("auto.hysteresis"))
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(YuiTheme.fg)
                HStack(spacing: 10) {
                    TextField(L("auto.hysteresisPlaceholder"), text: $trigger.hysteresis)
                        .keyboardType(.decimalPad)
                        .textFieldStyle(.plain)
                        .foregroundStyle(YuiTheme.fg)
                        .padding(12)
                        .frame(width: 120)
                        .background(YuiTheme.bg, in: RoundedRectangle(cornerRadius: 10))
                        .overlay(RoundedRectangle(cornerRadius: 10)
                            .stroke(hysteresisFocused ? YuiTheme.accent : YuiTheme.muted.opacity(0.5), lineWidth: 1))
                        .focused($hysteresisFocused)
                        .accessibilityLabel(L("auto.hysteresisTitle"))
                        .accessibilityIdentifier("automation-hysteresis")
                    Text(["temperature": "℃", "outdoorTemp": "℃", "humidity": "%", "lux": "lx"][trigger.metric] ?? "")
                        .foregroundStyle(YuiTheme.muted)
                }
                Text(L("auto.hysteresisHelp"))
                    .font(.system(size: 11))
                    .foregroundStyle(YuiTheme.muted)
                Text(trigger.op == "between"
                     ? L("auto.hysteresisRangeHelp")
                     : L("auto.hysteresisEdgeHelp"))
                    .font(.system(size: 11))
                    .foregroundStyle(YuiTheme.muted)
            }
        }
    }

    private var actionSection: some View {
        VStack(alignment: .leading, spacing: 13) {
            Text(L("auto.actionsTitle"))
                .font(.system(size: 20, weight: .semibold, design: .rounded))
                .foregroundStyle(YuiTheme.fg)
            ForEach($actions) { $action in
                VStack(alignment: .trailing, spacing: 6) {
                    Button(role: .destructive) { actions.removeAll { $0.id == action.id } } label: {
                        Label(L("scenes.removeAction"), systemImage: "trash")
                            .font(.system(size: 12))
                            .foregroundStyle(YuiTheme.warning)
                    }
                    DeviceActionEditor(draft: $action, devices: actionDevices, isAutomation: true)
                }
            }
            Button {
                if let device = actionDevices.first { actions.append(DeviceActionDraft(device: device)) }
            } label: {
                Label(L("auto.addDevice"), systemImage: "plus")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(YuiTheme.accent)
                    .frame(maxWidth: .infinity, minHeight: 48)
                    .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 16))
            }
            .disabled(actionDevices.isEmpty)
        }
    }

    private var metrics: [String] {
        guard let device = sensors.first(where: { $0.id == trigger.deviceId }) else { return ["temperature"] }
        var result: [String] = []
        if device.temperature != nil { result.append("temperature") }
        if device.humidity != nil { result.append("humidity") }
        if device.lux != nil { result.append("lux") }
        if device.outdoorTemp != nil { result.append("outdoorTemp") }
        return result.isEmpty ? ["temperature"] : result
    }

    private func metricLabel(_ metric: String) -> String {
        ["temperature": L("metric.temperature"), "humidity": L("metric.humidity"), "lux": L("metric.illuminance"), "outdoorTemp": L("metric.outdoorTemp")][metric] ?? metric
    }

    private func save() async {
        message = nil
        if actions.isEmpty { message = L("auto.errNeedAction"); return }
        if trigger.type == "time" && trigger.repeatType == "weekly" && trigger.days.isEmpty {
            message = L("auto.errNeedWeekday"); return
        }
        if trigger.type == "sensor" && trigger.op == "between" && trigger.value > trigger.valueMax {
            message = L("auto.errMinLeMax"); return
        }
        if actions.contains(where: { action in !actionDevices.contains(where: { $0.id == action.deviceId }) }) {
            message = L("auto.errRangeDevice"); return
        }
        let savedTrigger: [String: Any]
        do {
            savedTrigger = try trigger.dictionary()
        } catch {
            message = SessionStore.words(error)
            hysteresisFocused = true
            return
        }
        let draft: [String: Any] = [
            "name": name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? L("auto.title") : name.trimmingCharacters(in: .whitespacesAndNewlines),
            "enabled": enabled,
            "stopOnMatch": stopOnMatch,
            "trigger": savedTrigger,
            "actions": actions.map { $0.automationDictionary() },
        ]
        if await session.saveAutomation(automation, draft: draft) { dismiss() }
    }
}
