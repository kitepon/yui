import SwiftUI

struct AnalysisView: View {
    @EnvironmentObject private var session: SessionStore
    @AppStorage("analysis.rangeDays") private var rangeDays = 1
    @AppStorage("analysis.hasSelection") private var hasSavedSelection = false
    @AppStorage("analysis.parameters") private var savedParameterIDs = ""
    @AppStorage("analysis.automations") private var savedAutomationIDs = ""
    @AppStorage("analysis.devices") private var savedDeviceIDs = ""
    @State private var selectedParameterIDs = Set<String>()
    @State private var selectedAutomationIDs = Set<String>()
    @State private var selectedDeviceIDs = Set<String>()
    @State private var plotByID = [String: [AnalysisPlotPoint]]()
    @State private var timeStart = 0.0
    @State private var timeEnd = 1.0
    @State private var selectionLoaded = false

    private let units = ["celsius", "percent", "lux", "on"]
    private let colors: [Color] = [YuiTheme.accent, YuiTheme.mint, .cyan, .pink, .orange, .purple, .yellow]

    private var numericSeries: [AnalysisSeries] {
        (session.analysis?.series ?? [])
            .filter { $0.unit != "on" }
            .sorted { $0.priority == $1.priority ? $0.label < $1.label : $0.priority < $1.priority }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 23) {
                header
                HStack(spacing: 8) {
                    rangeButton(1, L("analysis.range24h"))
                    rangeButton(7, L("analysis.range7d"))
                    rangeButton(14, L("analysis.range14d"))
                }

                if let error = session.analysisError {
                    errorCard(error)
                } else if let analysis = session.analysis {
                    selectionSection(L("analysis.parameters"), isEmpty: numericSeries.isEmpty, empty: L("analysis.noValues")) {
                        ForEach(numericSeries) { series in
                            chip(series.displayLabel, selected: selectedParameterIDs.contains(series.id)) {
                                toggle(&selectedParameterIDs, id: series.id)
                                savedParameterIDs = selectedParameterIDs.sorted().joined(separator: "\n")
                                hasSavedSelection = true
                            }
                        }
                    }
                    selectionSection(L("auto.title"), isEmpty: analysis.automations.isEmpty, empty: L("analysis.noneYet")) {
                        ForEach(analysis.automations) { item in
                            chip(item.name, selected: selectedAutomationIDs.contains(item.id)) {
                                toggle(&selectedAutomationIDs, id: item.id)
                                savedAutomationIDs = selectedAutomationIDs.sorted().joined(separator: "\n")
                            }
                        }
                    }
                    selectionSection(L("analysis.devicePower"), isEmpty: analysis.devices.isEmpty, empty: L("analysis.noneYet")) {
                        ForEach(analysis.devices) { item in
                            chip(item.name, selected: selectedDeviceIDs.contains(item.id)) {
                                toggle(&selectedDeviceIDs, id: item.id)
                                savedDeviceIDs = selectedDeviceIDs.sorted().joined(separator: "\n")
                            }
                        }
                    }

                    if let from = AnalysisDate.formatter.date(from: analysis.from),
                       let to = AnalysisDate.formatter.date(from: analysis.to), from < to {
                        chartSection(analysis, from: from, to: to)
                    }
                    eventSection(analysis.events)
                } else {
                    ProgressView(L("analysis.loading"))
                        .tint(YuiTheme.accent)
                        .frame(maxWidth: .infinity, minHeight: 260)
                }
            }
            .padding(.horizontal, 22)
            .padding(.top, 20)
            .padding(.bottom, 36)
            .frame(maxWidth: 1400)
            .frame(maxWidth: .infinity)
        }
        .background(YuiTheme.bg.ignoresSafeArea())
        .refreshable { await reload(force: true) }
        .task(id: rangeDays) {
            #if DEBUG
            if session.isVisualPreview {
                if let analysis = session.analysis { prepare(analysis) }
                return
            }
            #endif
            await reload()
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("INSIGHTS")
                .font(.system(size: 11, weight: .bold, design: .rounded))
                .tracking(3)
                .foregroundStyle(YuiTheme.accent)
            HStack(spacing: 10) {
                Text(L("analysis.title"))
                    .font(.system(size: 30, weight: .semibold, design: .rounded))
                    .foregroundStyle(YuiTheme.fg)
                // F18: the previous record stays shown while the new one loads.
                if session.analysisLoading && session.analysis != nil {
                    ProgressView().controlSize(.small).tint(YuiTheme.accent)
                        .accessibilityLabel(L("analysis.updating"))
                }
            }
            Text(L("analysis.subtitle"))
                .font(.system(size: 13))
                .foregroundStyle(YuiTheme.muted)
        }
    }

    private func rangeButton(_ days: Int, _ title: String) -> some View {
        Button { rangeDays = days } label: {
            Text(title)
                .font(.system(size: 13, weight: .semibold))
                .lineLimit(1).minimumScaleFactor(0.7).padding(.horizontal, 6)
                .foregroundStyle(rangeDays == days ? YuiTheme.bg : YuiTheme.muted)
                .frame(maxWidth: .infinity, minHeight: 42)
                .background(rangeDays == days ? YuiTheme.accent : YuiTheme.surface, in: Capsule())
        }
    }

    private func selectionSection<Content: View>(
        _ title: String, isEmpty: Bool, empty: String, @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(YuiTheme.muted)
            if isEmpty {
                Text(empty).font(.system(size: 13)).foregroundStyle(YuiTheme.muted)
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8, content: content)
                }
            }
        }
    }

    private func chip(_ label: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(label)
                .font(.system(size: 12, weight: .medium))
                .lineLimit(1)
                .foregroundStyle(selected ? YuiTheme.bg : YuiTheme.fg)
                .padding(.horizontal, 14)
                .frame(height: 38)
                .background(selected ? YuiTheme.accent : YuiTheme.surface, in: Capsule())
        }
    }

    private func chartSection(_ analysis: AnalysisData, from: Date, to: Date) -> some View {
        let selected = analysis.series.filter {
            $0.unit == "on" ? selectedDeviceIDs.contains($0.deviceId) : selectedParameterIDs.contains($0.id)
        }
        let overlays = analysis.events.filter {
            guard let id = $0.automationId else { return false }
            return selectedAutomationIDs.contains(id) && ($0.outcome == "sent" || $0.outcome == "failed")
        }
        return VStack(alignment: .leading, spacing: 15) {
            if selected.isEmpty {
                ContentUnavailableView(L("analysis.selectItems"), systemImage: "chart.xyaxis.line")
                    .frame(maxWidth: .infinity, minHeight: 210)
            } else {
                timeControls(from: from, to: to)
                ForEach(units, id: \.self) { unit in
                    let grouped = selected.filter { $0.unit == unit }
                    if !grouped.isEmpty {
                        AnalysisChartCard(
                            title: unitTitle(unit), unit: unit,
                            lines: grouped.enumerated().map { index, series in
                                AnalysisChartLine(
                                    id: series.id, label: series.displayLabel, unit: series.unit,
                                    color: colors[index % colors.count], points: plotByID[series.id] ?? []
                                )
                            },
                            events: overlays, from: from, to: to,
                            timeStart: timeStart, timeEnd: timeEnd
                        )
                    }
                }
            }
        }
    }

    private func timeControls(from: Date, to: Date) -> some View {
        let duration = to.timeIntervalSince(from)
        let gap = min(1, 3600 / duration)
        let first = from.addingTimeInterval(duration * timeStart)
        let last = from.addingTimeInterval(duration * timeEnd)
        return VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(L("analysis.timeRange"))
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(YuiTheme.fg)
                Spacer()
                Button(L("analysis.allRange")) { timeStart = 0; timeEnd = 1 }
                    .font(.system(size: 11))
                    .foregroundStyle(YuiTheme.accent)
            }
            Text("\(first.formatted(.dateTime.month().day().hour().minute().locale(AppStrings.formatLocale))) 〜 \(last.formatted(.dateTime.month().day().hour().minute().locale(AppStrings.formatLocale)))")
                .font(.system(size: 11))
                .monospacedDigit()
                .foregroundStyle(YuiTheme.muted)
            Slider(value: $timeStart, in: 0...max(0, timeEnd - gap))
                .tint(YuiTheme.accent)
                .accessibilityLabel(L("analysis.startTime"))
            Slider(value: $timeEnd, in: min(1, timeStart + gap)...1)
                .tint(YuiTheme.accent)
                .accessibilityLabel(L("analysis.endTime"))
        }
        .padding(17)
        .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 20))
    }

    private func eventSection(_ events: [AnalysisEvent]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text(L("analysis.eventLog"))
                    .font(.system(size: 21, weight: .semibold, design: .rounded))
                    .foregroundStyle(YuiTheme.fg)
                Spacer()
                Text(L("common.countItems", ["count": "\(events.count)"]))
                    .font(.system(size: 11))
                    .foregroundStyle(YuiTheme.muted)
            }
            if events.isEmpty {
                Text(L("analysis.noEvents"))
                    .font(.system(size: 13))
                    .foregroundStyle(YuiTheme.muted)
            }
            LazyVStack(spacing: 8) {
                ForEach(events) { event in
                    HStack(alignment: .top, spacing: 12) {
                        Image(systemName: event.outcome == "sent" ? "checkmark" : "exclamationmark")
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(event.outcome == "sent" ? YuiTheme.mint : YuiTheme.warning)
                            .frame(width: 30, height: 30)
                            .background(YuiTheme.surfaceRaised, in: Circle())
                        VStack(alignment: .leading, spacing: 4) {
                            if let date = event.date {
                                Text(date.formatted(.dateTime.month().day().hour().minute().second().locale(AppStrings.formatLocale)))
                                    .font(.system(size: 10))
                                    .foregroundStyle(YuiTheme.muted)
                            }
                            Text(eventTitle(event))
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(YuiTheme.fg)
                            if let reason = event.reasonText, !reason.isEmpty {
                                Text(reason)
                                    .font(.system(size: 11))
                                    .foregroundStyle(YuiTheme.muted)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(14)
                    .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 17))
                }
            }
        }
    }

    private func errorCard(_ message: String) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(message).font(.system(size: 13)).foregroundStyle(YuiTheme.warning)
            Button(L("common.reload")) { Task { await reload(force: true) } }
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(YuiTheme.accent)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(20)
        .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 20))
    }

    private func eventTitle(_ event: AnalysisEvent) -> String {
        let outcome = ["sent": L("analysis.outcomeSent"), "failed": L("analysis.outcomeFailed"), "skipped": L("analysis.outcomeSkipped"), "left": L("analysis.outcomeCleared")][event.outcome] ?? event.outcome
        return ([outcome, event.automationName, event.deviceName] as [String?])
            .compactMap { $0 }.joined(separator: " · ")
    }

    private func unitTitle(_ unit: String) -> String {
        switch unit {
        case "celsius": L("analysis.unitTemp")
        case "percent": L("analysis.unitRatio")
        case "lux": L("analysis.unitLux")
        case "on": L("analysis.devicePower")
        default: L("analysis.unitRecord")
        }
    }

    private func toggle(_ set: inout Set<String>, id: String) {
        if set.contains(id) { set.remove(id) } else { set.insert(id) }
    }

    private func reload(force: Bool = false) async {
        await session.loadAnalysis(days: rangeDays, force: force)
        if let analysis = session.analysis { prepare(analysis) }
    }

    private func prepare(_ analysis: AnalysisData) {
        if !selectionLoaded {
            selectedParameterIDs = Set(savedParameterIDs.split(separator: "\n").map(String.init))
            selectedAutomationIDs = Set(savedAutomationIDs.split(separator: "\n").map(String.init))
            selectedDeviceIDs = Set(savedDeviceIDs.split(separator: "\n").map(String.init))
            selectionLoaded = true
        }
        let availableParameters = Set(analysis.series.filter { $0.unit != "on" }.map(\.id))
        selectedParameterIDs.formIntersection(availableParameters)
        if !hasSavedSelection {
            let preferred = numericSeries.filter { $0.priority < 4 }.map(\.id)
            selectedParameterIDs = Set(preferred.isEmpty ? Array(numericSeries.prefix(4).map(\.id)) : preferred)
        }
        selectedDeviceIDs.formIntersection(Set(analysis.devices.map(\.id)))
        selectedAutomationIDs.formIntersection(Set(analysis.automations.map(\.id)))
        var dates: [String: Date] = [:]
        plotByID = Dictionary(uniqueKeysWithValues: analysis.series.map {
            ($0.id, AnalysisPlot.points($0.points, limit: 120, dates: &dates))
        })
        timeStart = 0
        timeEnd = 1
    }
}
