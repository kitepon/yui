import SwiftUI

struct DeviceGroupsSection: View {
    @EnvironmentObject private var session: SessionStore
    @State private var editor: Editor?

    private enum Editor: Identifiable {
        case create
        case edit(HomeDeviceGroup)

        var id: String {
            switch self {
            case .create: "create"
            case .edit(let group): group.id
            }
        }
        var group: HomeDeviceGroup? {
            switch self {
            case .create: nil
            case .edit(let group): group
            }
        }
    }

    private var groups: [HomeDeviceGroup] { session.home?.deviceGroups ?? [] }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                Text(L("group.title"))
                    .font(.system(size: 21, weight: .semibold, design: .rounded))
                    .foregroundStyle(YuiTheme.fg)
                Spacer()
                Text(L("common.countItems", ["count": "\(groups.count)"])).font(.system(size: 11)).foregroundStyle(YuiTheme.muted)
            }
            Text(L("group.subtitle"))
                .font(.system(size: 13)).foregroundStyle(YuiTheme.muted)
            ForEach(groups) { group in
                Button {
                    session.error = nil
                    editor = .edit(group)
                } label: {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text(group.name).font(.system(size: 17, weight: .semibold))
                            Spacer()
                            Image(systemName: "pencil").foregroundStyle(YuiTheme.accent)
                        }
                        Text(group.deviceIds.map { id in
                            session.home?.devices.first { $0.id == id }?.name ?? L("group.missingDevice")
                        }.formatted(AppStrings.list))
                        .font(.system(size: 13)).foregroundStyle(YuiTheme.muted)
                        Text(L("group.lockMinutesSummary", ["minutes": "\(group.lockMinutes)"]))
                            .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                        TimelineView(.periodic(from: .now, by: 1)) { context in
                            if let state = session.home?.deviceGroupStates?[group.id],
                               let until = state.lockedUntil(for: group, now: context.date) {
                                Text(L(state.pending == nil ? "group.pausedUntil" : "group.pausedUntilPending", ["time": AppStrings.date(until, .omitted, .shortened)]))
                                    .font(.system(size: 12)).foregroundStyle(YuiTheme.warning)
                            }
                        }
                    }
                    .foregroundStyle(YuiTheme.fg)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(18)
                    .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 21))
                }
                .buttonStyle(.plain)
                .disabled(session.busy)
                .accessibilityLabel(L("common.editNamed", ["name": group.name]))
            }
            if groups.isEmpty {
                Text(L("group.empty"))
                    .font(.system(size: 13)).foregroundStyle(YuiTheme.muted)
            }
            Button {
                session.error = nil
                editor = .create
            } label: {
                Label(L("group.create"), systemImage: "plus")
                    .font(.system(size: 14, weight: .semibold)).foregroundStyle(YuiTheme.accent)
                    .frame(maxWidth: .infinity, minHeight: 49)
                    .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 16))
            }
            .disabled(session.busy)
            .accessibilityIdentifier("device-group-create")
        }
        .sheet(item: $editor) { destination in
            DeviceGroupEditorView(group: destination.group)
                .environmentObject(session)
                .presentationDragIndicator(.visible)
        }
    }
}
