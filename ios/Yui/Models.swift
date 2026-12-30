import Foundation

struct ExternalURLResponse: Decodable {
    let url: URL
}

struct Climate: Decodable {
    let temperature: Double?
    let humidity: Double?
    let lux: Double?
    let label: String?
}

struct ConnectorStatus: Decodable {
    let id: String
    let connected: Bool
    let deviceCount: Int?
    let error: String?
}

struct Device: Decodable, Identifiable {
    let id: String
    var name: String
    var room: String
    var brand: String?
    var connector: String?
    var kind: String
    var source: String
    var online: Bool
    var on: Bool?
    var brightness: Double?
    var temperature: Double?
    var humidity: Double?
    var outdoorTemp: Double?
    var lux: Double?
    var targetTemp: Double?
    var targetHumidity: Double?
    var fanSpeed: String?
    var fanSwing: String?
    var mode: String?
    var acModes: [String: [String]]?
    var position: Double?
    var extra: String?
    var botMode: String?
    var lan: DeviceLan?

    var isMomentary: Bool { kind == "bot" && botMode != "switch" }
    var canQuickAct: Bool { online && ["light", "plug", "bot", "curtain", "ac", "ir", "lock"].contains(kind) }
    var reportsActuatorState: Bool {
        if ["sensor", "ir", "other"].contains(kind) || id.hasPrefix("switchbot-ir:") || connector == "odelec" { return false }
        if source == "demo" { return true }
        if ["daikin", "smartlife", "switchbot"].contains(connector ?? "") { return true }
        return connector == "nature" && ["ac", "light", "plug"].contains(kind)
    }

    var symbol: String {
        switch kind {
        case "light": "lightbulb.fill"
        case "ac": "air.conditioner.horizontal.fill"
        case "plug": "powerplug.fill"
        case "curtain": "curtains.closed"
        case "bot": "hand.tap.fill"
        case "sensor": "sensor.fill"
        case "lock": "lock.fill"
        case "ir": "remote.fill"
        default: "square.grid.2x2.fill"
        }
    }

    var status: String {
        if !online { return L("device.offline") }
        if connector == "odelec", extra == "状態未取得" { return L("device.stateUnknown") } // server value
        switch kind {
        case "ac":
            let modes = ["cool": L("device.modeCool"), "heat": L("device.modeHeat"), "dry": L("device.modeDry"), "fan": L("device.modeFan"), "auto": L("common.auto"), "humidify": L("device.modeHumidify")]
            var parts = [on == false ? L("device.stopped") : (modes[mode ?? ""] ?? L("device.running"))]
            if on != false, let targetTemp { parts.append("\(Int(targetTemp))°") }
            if let temperature { parts.append(L("device.roomTemp", ["temp": String(format: "%.1f", temperature)])) }
            if let humidity { parts.append("\(Int(humidity))%") }
            if let outdoorTemp { parts.append(L("device.outdoorTempShort", ["temp": String(format: "%.1f", outdoorTemp)])) }
            return parts.joined(separator: " · ")
        case "light":
            if on != true { return L("device.lightOff") }
            return brightness.map { L("device.lightOnPct", ["percent": "\(Int($0))"]) } ?? L("device.lightOn")
        case "curtain": return L("device.curtainOpenPct", ["percent": "\(Int(position ?? 0))"])
        case "sensor":
            let values = [temperature.map { String(format: "%.1f°", $0) }, humidity.map { "\(Int($0))%" }].compactMap { $0 }
            return values.isEmpty ? L("device.measuring") : values.joined(separator: " · ")
        case "bot": return isMomentary ? L("device.pressToOperate") : (on == true ? L("device.stateOn") : L("device.stateOff"))
        case "lock": return on == true ? L("device.locked") : L("device.unlocked")
        default: return on == true ? L("device.stateOn") : L("device.stateOff")
        }
    }
}

struct DeviceLan: Decodable {
    let host: String
    let version: String
    let readAt: String?
    let error: String?

    var recent: Bool {
        guard let readAt, let date = AnalysisDate.formatter.date(from: readAt) else { return false }
        return Date().timeIntervalSince(date) <= 30 * 60
    }
}

struct TuyaLanStatus: Decodable {
    let listening: Bool
    let error: String?
    let seen: Int
}

struct HomeScene: Decodable, Identifiable {
    let id: String
    let name: String
    let hint: String?
    let steps: [HomeSceneStep]?
}

struct HomeSceneStep: Decodable {
    let match: HomeSceneMatch
    let patch: HomeScenePatch
}

struct HomeSceneMatch: Decodable {
    let id: String?
    let room: String?
    let kind: String?
    let brand: String?
}

struct HomeScenePatch: Decodable {
    let on: Bool?
    let brightness: Double?
    let targetTemp: Double?
    let targetHumidity: Double?
    let fanSpeed: String?
    let fanSwing: String?
    let mode: String?
    let position: Double?
}

struct CredentialFlags: Decodable {
    var natureToken: Bool?
    var switchbotToken: Bool?
    var switchbotSecret: Bool?
    var tuyaAccessId: Bool?
    var tuyaSecret: Bool?
    var tuyaUid: Bool?
    var tuyaLocal: Bool?
}

struct HomeSnapshot: Decodable {
    var devices: [Device]
    var climate: Climate?
    var connectors: [String: ConnectorStatus]?
    var scenes: [HomeScene]
    var automations: [HomeAutomation]?
    var deviceGroups: [HomeDeviceGroup]?
    var deviceGroupStates: [String: HomeDeviceGroupState]?
    var rooms: [String]?
    var deviceOrder: [String: [String]]?
    var lastScene: String?
    var savedAt: String?
    var refreshSeconds: Int?
    var pairPin: String?
    var credentialFlags: CredentialFlags?
    var tuyaRegion: String?
    var billing: HomeBilling?
    var tuyaLan: TuyaLanStatus?
    var daikinDirect: Bool?
    var odelicBridge: Bool?
    var host: String?
    var error: String?

    var liveDevices: [Device] {
        let live = devices.filter { $0.source == "live" }
        return live.isEmpty ? devices : live
    }

    func orderedDevices(in room: String) -> [Device] {
        let items = liveDevices.filter { $0.room == room }
        let order = deviceOrder?[room] ?? []
        return items.sorted {
            let left = order.firstIndex(of: $0.id) ?? Int.max
            let right = order.firstIndex(of: $1.id) ?? Int.max
            return left < right
        }
    }
}

/// `billing` of `GET /api/home`: the household subscription, read by every device (F5).
struct HomeBilling: Decodable {
    var status: String
    var currentPeriodEnd: String?
}

struct HomeDeviceGroup: Decodable, Identifiable {
    let id: String
    let name: String
    let deviceIds: [String]
    let lockMinutes: Int
}

struct HomeDeviceGroupState: Decodable {
    let operatedAt: String
    let deviceId: String
    let pending: HomeDeviceGroupPending?

    func lockedUntil(for group: HomeDeviceGroup, now: Date) -> Date? {
        guard let operated = AnalysisDate.formatter.date(from: operatedAt) else { return nil }
        let until = operated.addingTimeInterval(Double(group.lockMinutes) * 60)
        return until > now ? until : nil
    }
}

struct HomeDeviceGroupPending: Decodable {
    let automationId: String
    let actionIds: [String]
    let at: String
}

struct HomeAutomation: Decodable, Identifiable {
    let id: String
    let name: String
    let enabled: Bool
    let trigger: AutomationTrigger
    let actions: [AutomationAction]
    let stopOnMatch: Bool?
}

struct AutomationTrigger: Decodable {
    let type: String
    let `repeat`: String?
    let hour: Int?
    let minute: Int?
    let everyHours: Int?
    let days: [Int]?
    let deviceId: String?
    let deviceOn: Bool?
    let sceneId: String?
    let metric: String?
    let op: String?
    let value: Double?
    let valueMax: Double?
    let hysteresis: Double?

    static let weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map { L("auto.weekday\($0)") }

    func summary(devices: [Device], scenes: [HomeScene]) -> String {
        switch type {
        case "time":
            if `repeat` == "interval" { return L("auto.everyHours", ["hours": "\(everyHours ?? 2)"]) }
            let clock = String(format: "%02d:%02d", hour ?? 7, minute ?? 0)
            if `repeat` == "weekly" {
                let names = (days ?? []).filter { (0..<7).contains($0) }.map { Self.weekdays[$0] }.joined(separator: AppStrings.localeId == "ja" ? "" : " ")
                return "\(names) \(clock)"
            }
            return L("auto.dailyAt", ["time": clock])
        case "device":
            let name = devices.first { $0.id == deviceId }?.name ?? L("auto.triggerDevice")
            return L(deviceOn == false ? "auto.deviceTurnedOff" : "auto.deviceTurnedOn", ["name": name])
        case "scene":
            let name = scenes.first { $0.id == sceneId }?.name ?? L("auto.triggerScene")
            return L("auto.sceneSummary", ["name": name])
        case "sensor":
            let name = devices.first { $0.id == deviceId }?.name ?? L("auto.triggerSensor")
            let label = ["temperature": L("metric.temperature"), "humidity": L("metric.humidity"), "lux": L("metric.illuminance"), "outdoorTemp": L("metric.outdoorTemp")][metric ?? ""] ?? L("metric.value")
            let width = (hysteresis ?? 0) > 0
                ? L("auto.hysteresisSummary", ["value": (hysteresis ?? 0).formatted(.number.precision(.fractionLength(0...1)).locale(AppStrings.formatLocale))]) : ""
            if op == "between" { return L("auto.rangeSummary", ["name": name, "label": label, "min": "\(value ?? 0)", "max": "\(valueMax ?? 0)", "hysteresis": width]) }
            if AppStrings.localeId == "ja" { return "\(name) \(label)\(value ?? 0)\(L(op == "lte" ? "auto.opLte" : "auto.opGte"))\(width)" }
            return "\(name) \(label) \(op == "lte" ? "≤" : "≥") \(value ?? 0)\(width)" // "at or above" follows the number only in Japanese
        default: return L("auto.condition")
        }
    }
}

struct AutomationAction: Decodable {
    let id: String
    let deviceId: String?
    let on: Bool?
    let brightness: Double?
    let targetTemp: Double?
    let targetHumidity: Double?
    let fanSpeed: String?
    let fanSwing: String?
    let mode: String?
    let position: Double?
    let skipContinuous: Bool?

    func summary(devices: [Device]) -> String {
        let name = devices.first { $0.id == deviceId }?.name ?? L("auto.triggerDevice")
        let modeName = ["cool": L("device.modeCool"), "heat": L("device.modeHeat"), "dry": L("device.modeDry"), "fan": L("device.modeFan"), "auto": L("common.auto"), "humidify": L("device.modeHumidify")]
        let details: [String?] = [
            on.map { $0 ? L("common.on") : L("common.off") },
            mode.flatMap { modeName[$0] },
            targetTemp.map { "\(Int($0))°" },
            targetHumidity.map { "\(Int($0))%" },
            brightness.map { L("auto.brightnessSummary", ["percent": "\(Int($0))"]) },
            position.map { L("auto.openingSummary", ["percent": "\(Int($0))"]) },
            skipContinuous == true ? L("auto.skipConsecutiveShort") : nil,
        ]
        return ([name] + details.compactMap { $0 }).joined(separator: " ")
    }
}

struct APIError: Decodable {
    let error: String?
    let message: String?
    let code: String?
}

struct AnalysisData: Decodable {
    let from: String
    let to: String
    let series: [AnalysisSeries]
    let automations: [AnalysisNamedItem]
    let devices: [AnalysisNamedItem]
    let events: [AnalysisEvent]
}

struct AnalysisNamedItem: Decodable, Identifiable {
    let id: String
    let name: String
}

struct AnalysisSeries: Decodable, Identifiable {
    let id: String
    let deviceId: String
    let metric: String
    let label: String
    let unit: String
    let points: [AnalysisPoint]

    /// The metric words the server appends to the device name (src/lib/home/analysis-series.ts), alone or after a space.
    static let serverWords = [
        "室温": "metric.roomTemp", "外気温": "metric.outdoorTemp", "湿度": "metric.humidity", "水温": "metric.waterTemp",
        "気温": "metric.temperature", "照度": "metric.illuminance", "入切": "device.power",
    ]

    /// The four shown first and preselected.
    var priority: Int {
        ["室温", "外気温", "湿度", "水温"].firstIndex { label == $0 || label.hasSuffix(" \($0)") } ?? 4
    }

    /// `label` for the screen; sorting and saved selections use the server's value.
    var displayLabel: String {
        guard let word = label.split(separator: " ").last.map(String.init), let key = Self.serverWords[word] else { return label }
        let name = label.dropLast(word.count)
        return (name == "機器 " ? L("auto.triggerDevice") + " " : String(name)) + L(key)
    }
}

struct AnalysisPoint: Decodable {
    let ts: String
    let value: Double

    var date: Date? { AnalysisDate.formatter.date(from: ts) }
}

struct AnalysisEvent: Decodable, Identifiable {
    let id: String
    let ts: String
    let source: String?
    let automationId: String?
    let deviceName: String?
    let automationName: String?
    let outcome: String
    let reason: String?
    let detail: String?

    var date: Date? { AnalysisDate.formatter.date(from: ts) }

    /// "unknown": the command was handed over but its result could not be confirmed, so it is shown like a failure.
    var isFailure: Bool { outcome == "failed" || outcome == "unknown" }

    var outcomeText: String {
        ["sent": L("analysis.outcomeSent"), "failed": L("analysis.outcomeFailed"), "unknown": L("analysis.outcomeUnknown"), "skipped": L("analysis.outcomeSkipped"), "left": L("analysis.outcomeCleared")][outcome] ?? outcome
    }

    var reasonText: String? {
        if reason == "stopped_by" {
            guard let data = detail?.data(using: .utf8) else { return L("analysis.skipStoppedDetailErr") }
            do {
                let stopped = try JSONDecoder().decode(StoppedAnalysisDetail.self, from: data)
                var continuation = ""
                if let rawUntil = stopped.until {
                    guard let until = AnalysisDate.formatter.date(from: rawUntil), let start = date else {
                        return L("analysis.skipStoppedTimeErr")
                    }
                    if until.timeIntervalSince(start) >= 60 {
                        continuation = L("analysis.skipStoppedUntil", ["time": until.formatted(.dateTime.month().day().hour().minute().locale(AppStrings.formatLocale))])
                    }
                }
                return L("analysis.skipStoppedDetail", ["name": stopped.name, "continuation": continuation])
            } catch {
                return L("analysis.skipStoppedDetailErr")
            }
        }
        let labels = [
            "skip_continuous": L("analysis.skipConsecutive"),
            "claimed_by": L("analysis.skipHigherPriority"),
            "already_applied": L("analysis.skipSameSetting"),
            "unreadable": L("analysis.skipUnreadable"),
            "group_locked": L("analysis.skipGroupLocked"),
        ]
        if let reason { return labels[reason] ?? reason }
        return detail
    }
}

private struct StoppedAnalysisDetail: Decodable {
    let by: String
    let name: String
    let until: String?
}

enum AnalysisDate {
    static let formatter: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()
}
