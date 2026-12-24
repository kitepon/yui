import SwiftUI

struct DeviceGroupEditorView: View {
    @EnvironmentObject private var session: SessionStore
    @Environment(\.dismiss) private var dismiss
    let group: HomeDeviceGroup?
    @State private var draft: DeviceGroupDraft
    @State private var confirmRemove = false
    @State private var attemptedSave = false
    @FocusState private var focusedField: Field?

    private enum Field { case name, minutes }

    init(group: HomeDeviceGroup?) {
        self.group = group
        _draft = State(initialValue: DeviceGroupDraft(group: group))
    }

    private var devices: [Device] { (session.home?.liveDevices ?? []).filter { $0.kind != "sensor" } }
    private var missing: [String] { draft.deviceIds.filter { id in !devices.contains { $0.id == id } } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                HStack {
                    Text(group == nil ? L("group.create") : L("group.edit"))
                        .font(.system(size: 26, weight: .semibold, design: .rounded))
                        .foregroundStyle(YuiTheme.fg)
                    Spacer()
                    Button(L("common.close")) { dismiss() }.foregroundStyle(YuiTheme.accent)
                        .disabled(session.busy)
                }
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(L("group.nameLabel")).font(.system(size: 13)).foregroundStyle(YuiTheme.muted)
                        TextField(L("group.namePlaceholder"), text: $draft.name)
                            .textFieldStyle(.plain)
                            .focused($focusedField, equals: .name)
                            .font(.system(size: 17))
                            .padding(12)
                            .frame(minHeight: 44)
                            .background(YuiTheme.bg, in: RoundedRectangle(cornerRadius: 12))
                            .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(focusedField == .name ? YuiTheme.accent : YuiTheme.border, lineWidth: 1) }
                            .accessibilityLabel(L("group.nameLabel"))
                            .accessibilityIdentifier("device-group-name")
                    }
                    VStack(alignment: .leading, spacing: 8) {
                        Text(L("group.lockMinutesLabel"))
                            .font(.system(size: 13)).foregroundStyle(YuiTheme.muted)
                        HStack(spacing: 10) {
                            TextField("10", text: $draft.lockMinutes)
                                .textFieldStyle(.plain)
                                .focused($focusedField, equals: .minutes)
                                .keyboardType(.numberPad)
                                .font(.system(size: 17).monospacedDigit())
                                .padding(12)
                                .frame(width: 120)
                                .frame(minHeight: 44)
                                .background(YuiTheme.bg, in: RoundedRectangle(cornerRadius: 12))
                                .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(focusedField == .minutes ? YuiTheme.accent : YuiTheme.border, lineWidth: 1) }
                                .accessibilityLabel(L("group.lockMinutesLabel"))
                                .accessibilityIdentifier("device-group-minutes")
                            Text(L("auto.minute")).font(.system(size: 15))
                            Spacer()
                        }
                        Text(L("group.lockMinutesHelp"))
                            .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                    }
                }
                .foregroundStyle(YuiTheme.fg)
                .padding(18)
                .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 21))

                VStack(alignment: .leading, spacing: 10) {
                    Text(L("group.devicesLabel")).font(.system(size: 20, weight: .semibold)).foregroundStyle(YuiTheme.fg)
                    ForEach(devices) { device in
                        deviceChoice(id: device.id, name: device.name, detail: otherGroup(device.id).map { L("group.inOtherGroup", ["name": $0.name]) } ?? device.room,
                                     unavailable: otherGroup(device.id) != nil)
                    }
                    ForEach(missing, id: \.self) { id in
                        deviceChoice(id: id, name: L("group.missingDevice"), detail: L("group.missingDeviceNote", ["id": id]), unavailable: false)
                    }
                    if devices.isEmpty && missing.isEmpty {
                        Text(L("group.connectFirst")).font(.system(size: 13)).foregroundStyle(YuiTheme.muted)
                    }
                    if draft.deviceIds.isEmpty {
                        Text(L("group.errDevices")).font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                    }
                }
                Text(L("group.explanation"))
                    .font(.system(size: 13)).foregroundStyle(YuiTheme.muted)
                if attemptedSave, let issue = draft.validationIssue {
                    Text(issue.message).font(.system(size: 13)).foregroundStyle(YuiTheme.warning)
                        .accessibilityIdentifier("device-group-validation")
                }
                if let error = session.error {
                    Text(error).font(.system(size: 13)).foregroundStyle(YuiTheme.warning)
                        .accessibilityIdentifier("device-group-error")
                }
                Button {
                    attemptedSave = true
                    session.error = nil
                    if let issue = draft.validationIssue {
                        switch issue {
                        case .name: focusedField = .name
                        case .minutes: focusedField = .minutes
                        case .devices: focusedField = nil
                        }
                        return
                    }
                    focusedField = nil
                    Task { if await session.saveDeviceGroup(group, draft: draft) { dismiss() } }
                } label: {
                    Text(session.busy ? L("common.saving") : L("group.save"))
                        .font(.system(size: 16, weight: .semibold)).foregroundStyle(YuiTheme.bg)
                        .frame(maxWidth: .infinity, minHeight: 55)
                        .background(YuiTheme.accent, in: RoundedRectangle(cornerRadius: 17))
                }
                .buttonStyle(.plain)
                .disabled(session.busy)
                .opacity(session.busy ? 0.5 : 1)
                .accessibilityIdentifier("device-group-save")
                if group != nil {
                    Button(role: .destructive) { confirmRemove = true } label: {
                        Label(L("group.delete"), systemImage: "trash")
                            .font(.system(size: 13)).foregroundStyle(YuiTheme.warning)
                            .frame(maxWidth: .infinity, minHeight: 45)
                    }
                    .disabled(session.busy)
                }
            }
            .padding(22)
            .frame(maxWidth: 680)
            .frame(maxWidth: .infinity)
        }
        .background(YuiTheme.bg.ignoresSafeArea())
        .interactiveDismissDisabled(session.busy)
        .confirmationDialog(L("group.deleteConfirm"), isPresented: $confirmRemove) {
            Button(L("common.delete"), role: .destructive) {
                guard let group else { return }
                Task { if await session.removeDeviceGroup(group) { dismiss() } }
            }
        } message: {
            Text(L("group.deleteBody"))
        }
    }

    private func otherGroup(_ deviceId: String) -> HomeDeviceGroup? {
        session.home?.deviceGroups?.first { $0.id != group?.id && $0.deviceIds.contains(deviceId) }
    }

    private func deviceChoice(id: String, name: String, detail: String, unavailable: Bool) -> some View {
        let selected = draft.deviceIds.contains(id)
        return Button { draft.toggle(id) } label: {
            HStack(spacing: 12) {
                Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(selected ? YuiTheme.accent : YuiTheme.muted)
                VStack(alignment: .leading, spacing: 4) {
                    Text(name).font(.system(size: 15, weight: .semibold)).foregroundStyle(YuiTheme.fg)
                    Text(detail).font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .padding(12)
            .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 14))
            .opacity(unavailable ? 0.5 : 1)
        }
        .buttonStyle(.plain)
        .disabled(unavailable || session.busy)
        .accessibilityLabel("\(name), \(detail)")
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier("device-group-device-\(id)")
    }
}
