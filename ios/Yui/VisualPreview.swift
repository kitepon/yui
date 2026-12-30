#if DEBUG
import Foundation

extension SessionStore {
    static func visualPreview() -> SessionStore {
        let store = SessionStore()
        let json = """
        {
          "devices": [
            {"id":"preview-ac","name":"\(L("device.kindAc"))","room":"\(L("device.roomLiving"))","kind":"ac","source":"demo","online":true,"on":true,"targetTemp":25,"temperature":24.6,"humidity":48,"mode":"cool","connector":"daikin","fanSpeed":"auto","fanSwing":"vertical"},
            {"id":"preview-light","name":"\(L("device.kindLight"))","room":"\(L("device.roomLiving"))","kind":"light","source":"demo","online":true,"on":true,"brightness":72,"connector":"nature"},
            {"id":"preview-curtain","name":"\(L("device.kindCurtain"))","room":"\(L("device.roomLiving"))","kind":"curtain","source":"demo","online":true,"on":false,"position":0,"connector":"switchbot"},
            {"id":"preview-sensor","name":"\(L("device.kindSensor"))","room":"\(L("device.roomBedroom"))","kind":"sensor","source":"demo","online":true,"temperature":23.8,"humidity":52,"connector":"switchbot"},
            {"id":"preview-plug","name":"\(L("device.kindOutlet"))","room":"\(L("device.roomBedroom"))","kind":"plug","source":"demo","online":true,"on":false,"connector":"smartlife"}
          ],
          "climate":{"temperature":24.6,"humidity":48,"lux":286,"label":"\(L("device.roomLiving"))"},
          "scenes":[{"id":"scene-1","name":"\(L("greeting.morning"))","hint":"\(L("device.brightness"))"},{"id":"scene-2","name":"\(L("greeting.evening"))","hint":"\(L("device.lightOff"))"},{"id":"scene-3","name":"\(L("clock.night"))","hint":"\(L("device.lightOff"))"}],
          "automations":[{"id":"auto-1","name":"\(L("clock.morning"))","enabled":true,"trigger":{"type":"time","repeat":"daily","hour":7,"minute":0},"actions":[{"id":"action-1","deviceId":"preview-ac","on":true,"mode":"cool","targetTemp":25}],"stopOnMatch":false}],
          "rooms":["\(L("device.roomLiving"))","\(L("device.roomBedroom"))"],
          "pairPin":"123456",
          "daikinDirect":true,
          "odelicBridge":true,
          "tuyaLan":{"listening":true,"seen":1}
        }
        """
        store.phase = .ready
        store.isVisualPreview = true
        store.home = try! JSONDecoder().decode(HomeSnapshot.self, from: Data(json.utf8))
        store.paidUntil = Date().addingTimeInterval(20 * 86_400)
        store.planCheckedAt = Date()
        let arguments = ProcessInfo.processInfo.arguments
        if arguments.contains("-yui-preview-automation") {
            let automations = """
            [{"id":"preview-sensor-auto","name":"\(L("device.modeCool"))","enabled":true,"trigger":{"type":"sensor","deviceId":"preview-ac","metric":"temperature","op":"gte","value":28,"hysteresis":0.2},"actions":[{"id":"preview-action","deviceId":"preview-ac","on":true,"mode":"cool","targetTemp":25}],"stopOnMatch":true}]
            """
            store.home?.automations = try! JSONDecoder().decode([HomeAutomation].self, from: Data(automations.utf8))
        }
        if arguments.contains("-yui-preview-groups") {
            store.home?.deviceGroups = [
                HomeDeviceGroup(id: "preview-group", name: L("group.title"),
                                deviceIds: ["preview-light", "preview-curtain", "missing-device"], lockMinutes: 2),
                HomeDeviceGroup(id: "preview-other-group", name: L("device.kindLight"),
                                deviceIds: ["preview-plug"], lockMinutes: 10),
            ]
            let now = AnalysisDate.formatter.string(from: Date())
            store.home?.deviceGroupStates = ["preview-group": HomeDeviceGroupState(
                operatedAt: now, deviceId: "preview-light",
                pending: HomeDeviceGroupPending(automationId: "auto-1", actionIds: ["action-1"], at: now)
            )]
        }
        if arguments.contains("-yui-preview-role-parent") { store.role = .parent }
        if arguments.contains("-yui-preview-role-child") { store.role = .child }
        if arguments.contains("-yui-preview-google") { store.signedInProvider = "google" }
        if arguments.contains("-yui-preview-action-errors") {
            store.actionErrors = ["others": L("error.server"), "leave": L("error.server"), "delete": L("settings.deleteFailed")]
            store.pending = "export"
        }
        if arguments.contains("-yui-preview-sync-loading") {
            store.syncPhases = Dictionary(uniqueKeysWithValues: ["nature", "switchbot", "smartlife", "daikin", "odelec"].map { ($0, .syncing) })
            store.busy = true
        } else if arguments.contains("-yui-preview-sync-completed") {
            store.syncPhases = ["nature": .completed, "switchbot": .completed]
        } else if arguments.contains("-yui-preview-sync-failed") {
            store.syncPhases = ["nature": .failed(L("settings.syncFailed"))]
        }
        return store
    }

    static func analysisPreview() -> SessionStore {
        let store = visualPreview()
        let end = Date()
        let points = (0..<1440).map { index -> AnalysisPoint in
            let date = end.addingTimeInterval(Double(index - 1439) * 60)
            return AnalysisPoint(ts: AnalysisDate.formatter.string(from: date), value: 22 + sin(Double(index) / 80) * 2)
        }
        let living = L("device.roomLiving")
        let labels = ["\(living) 室温", "\(living) 湿度", "\(living) 水温", "\(L("device.roomBedroom")) 室温"]
        let series = (0..<25).map { index in
            AnalysisSeries(
                id: "preview-\(index)", deviceId: index == 24 ? "preview-ac" : "preview-sensor-\(index)",
                metric: index == 24 ? "on" : "temperature",
                label: index < labels.count ? labels[index] : "\(L("metric.value")) \(index)",
                unit: index == 24 ? "on" : index == 1 ? "percent" : "celsius",
                points: points.map { AnalysisPoint(ts: $0.ts, value: index == 24 ? ($0.value > 22 ? 1 : 0) : $0.value + Double(index) * 0.1) }
            )
        }
        var events = (0..<224).map { index in
            AnalysisEvent(
                id: "event-\(index)", ts: points[1439 - index * 6].ts, source: "tick",
                automationId: "preview-auto", deviceName: L("device.kindAc"),
                automationName: L("device.modeCool"), outcome: index % 5 == 0 ? "skipped" : "sent",
                reason: index % 5 == 0 ? "already_applied" : nil, detail: nil
            )
        }
        events.insert(AnalysisEvent(
            id: "stopped-event", ts: points[1435].ts, source: "tick",
            automationId: "preview-auto", deviceName: nil, automationName: L("device.modeFan"),
            outcome: "skipped", reason: "stopped_by",
            detail: """
            {"by":"preview-priority","name":"\(L("device.modeCool"))","until":"\(points.last!.ts)"}
            """
        ), at: 0)
        store.analysis = AnalysisData(
            from: points.first!.ts, to: points.last!.ts,
            series: ProcessInfo.processInfo.arguments.contains("-yui-preview-stopped") ? [] : series,
            automations: [AnalysisNamedItem(id: "preview-auto", name: L("device.modeCool"))],
            devices: [AnalysisNamedItem(id: "preview-ac", name: L("device.kindAc"))],
            events: ProcessInfo.processInfo.arguments.contains("-yui-preview-stopped") ? [events[0]] : events
        )
        return store
    }
}
#endif
