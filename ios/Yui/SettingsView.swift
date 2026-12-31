import SwiftUI

struct SettingsView: View {
    @EnvironmentObject private var session: SessionStore
    @State private var natureToken = ""
    @State private var switchbotToken = ""
    @State private var switchbotSecret = ""
    @State private var tuyaAccessId = ""
    @State private var tuyaSecret = ""
    @State private var tuyaUid = ""
    @State private var tuyaRegion = "auto"
    @State private var notice: String?
    @State private var showRooms = false
    @State private var confirmDelete = false
    @State private var showAnswer = false
    @State private var showHandOver = false
    @State private var confirmRecover = false
    @State private var confirmLeave = false

    private var newCredentials: [String: String] {
        [
            "natureToken": natureToken,
            "switchbotToken": switchbotToken,
            "switchbotSecret": switchbotSecret,
            "tuyaAccessId": tuyaAccessId,
            "tuyaSecret": tuyaSecret,
            "tuyaUid": tuyaUid,
            "tuyaRegion": tuyaRegion == session.home?.tuyaRegion ? "" : tuyaRegion,
        ].filter { !$0.value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("CONNECTIONS")
                        .font(.system(size: 11, weight: .bold, design: .rounded))
                        .tracking(3)
                        .foregroundStyle(YuiTheme.accent)
                    Text(L("settings.connectAppliances"))
                        .font(.system(size: 30, weight: .semibold, design: .rounded))
                        .foregroundStyle(YuiTheme.fg)
                    Text(L("settings.encryptionNote"))
                        .font(.system(size: 12))
                        .foregroundStyle(YuiTheme.muted)
                }

                accountCard
                devicesCard
                alexaCard
                billingCard
                serverCard

                Button { showRooms = true } label: {
                    HStack(spacing: 14) {
                        Image(systemName: "square.grid.2x2")
                            .frame(width: 44, height: 44)
                            .foregroundStyle(YuiTheme.accent)
                        Text(L("home.manageRooms"))
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(YuiTheme.fg)
                        Spacer()
                        Image(systemName: "chevron.right")
                            .foregroundStyle(YuiTheme.muted)
                    }
                    .padding(14)
                    .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 21))
                }

                connectionCard("Nature Remo", id: "nature", symbol: "thermometer.medium") {
                    secretField(L("settings.accessToken"), text: $natureToken, saved: flag(\.natureToken))
                    helpLink(L("settings.howToGetToken"), path: "/help/remo")
                }
                connectionCard("SwitchBot", id: "switchbot", symbol: "switch.2") {
                    secretField(L("settings.token"), text: $switchbotToken, saved: flag(\.switchbotToken))
                    secretField(L("settings.secret"), text: $switchbotSecret, saved: flag(\.switchbotSecret))
                    helpLink(L("settings.connectionMethod"), path: "/help/switchbot")
                }
                if session.home?.daikinDirect == true {
                    connectionCard(L("settings.daikinLan"), id: "daikin", symbol: "air.conditioner.horizontal") {
                        Text(L("settings.daikinDesc"))
                            .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                    }
                }
                if session.home?.odelicBridge == true {
                    connectionCard(L("settings.odelicBridge"), id: "odelec", symbol: "lightbulb") {
                        Text(L("settings.odelicDesc"))
                            .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                    }
                }
                connectionCard("Smart Life", id: "smartlife", symbol: "network") {
                    secretField("Access ID", text: $tuyaAccessId, saved: flag(\.tuyaAccessId))
                    secretField("Secret", text: $tuyaSecret, saved: flag(\.tuyaSecret))
                    secretField("UID", text: $tuyaUid, saved: flag(\.tuyaUid))
                    Picker(L("settings.dataCenter"), selection: $tuyaRegion) {
                        Text(L("common.auto")).tag("auto")
                        Text("America").tag("us")
                        Text("Europe").tag("eu")
                        Text("Western Europe").tag("we")
                        Text("India").tag("in")
                        Text("China").tag("cn")
                    }
                    .tint(YuiTheme.accent)
                    smartLifeLanStatus
                    helpLink(L("settings.smartLifeMethod"), path: "/help/tuya")
                }

                Button {
                    Task {
                        let saved = await session.saveCredentials(newCredentials)
                        if saved {
                            natureToken = ""
                            switchbotToken = ""
                            switchbotSecret = ""
                            tuyaAccessId = ""
                            tuyaSecret = ""
                            tuyaUid = ""
                            notice = L("settings.savedSyncHint")
                        }
                    }
                } label: {
                    Label(L("settings.saveCredentials"), systemImage: "lock.shield")
                        .font(.system(size: 15, weight: .semibold))
                        .frame(maxWidth: .infinity, minHeight: 55)
                        .background(YuiTheme.accent, in: RoundedRectangle(cornerRadius: 17))
                        .foregroundStyle(YuiTheme.bg)
                }
                .disabled(session.busy || newCredentials.isEmpty)
                .opacity(session.busy || newCredentials.isEmpty ? 0.6 : 1)
                feedback("save")

                if let notice {
                    Text(notice)
                        .font(.system(size: 12))
                        .foregroundStyle(YuiTheme.mint)
                }

                Button { Task { await session.exportData() } } label: {
                    Label(L("settings.exportData"), systemImage: "square.and.arrow.up")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(YuiTheme.accent)
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .accessibilityIdentifier("export-data")
                .disabled(session.busy)
                feedback("export")
                if let file = session.exportFile {
                    ShareLink(item: file) {
                        Label(L("settings.exportShare"), systemImage: "doc")
                            .font(.system(size: 13)).foregroundStyle(YuiTheme.mint)
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                }

                Button(role: .destructive) { Task { await session.signOut() } } label: {
                    Label(L("settings.logout"), systemImage: "rectangle.portrait.and.arrow.right")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(YuiTheme.muted)
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .disabled(session.busy)
                Text(session.signedInProvider == nil
                     ? L("settings.logoutDescLocal")
                     : L("settings.logoutDescAccount"))
                    .font(.system(size: 11)).foregroundStyle(YuiTheme.muted)
                feedback("signout")

                Button(role: .destructive) { confirmDelete = true } label: {
                    Label(L("settings.deleteAccount"), systemImage: "person.crop.circle.badge.minus")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(YuiTheme.warning)
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .disabled(session.busy)
                feedback("delete")
            }
            .padding(.horizontal, 22)
            .padding(.top, 20)
            .padding(.bottom, 36)
            .frame(maxWidth: 840)
            .frame(maxWidth: .infinity)
        }
        .background(YuiTheme.bg.ignoresSafeArea())
        .sheet(isPresented: $showRooms) {
            RoomManagementView()
                .environmentObject(session)
                .presentationDragIndicator(.visible)
        }
        .confirmationDialog(L("settings.deleteConfirmTitle"), isPresented: $confirmDelete, titleVisibility: .visible) {
            Button(L("settings.deleteAccount"), role: .destructive) {
                Task { await session.deleteAccount() }
            }
        } message: {
            Text(session.role == .child
                 ? L("settings.deleteChildDesc")
                 : L("settings.deleteParentAppleDesc"))
        }
        .confirmationDialog(L("settings.leaveHomeTitle"), isPresented: $confirmLeave, titleVisibility: .visible) {
            Button(L("settings.leaveHome"), role: .destructive) { Task { await session.leaveHome() } }
            Button(L("common.stopAction"), role: .cancel) {}
        } message: {
            Text(L("settings.leaveHomeBody"))
        }
        .sheet(isPresented: $showAnswer, onDismiss: { Task { await session.refreshRole() } }) {
            JoinAnswerView().environmentObject(session)
        }
        .sheet(isPresented: $showHandOver) {
            JoinWantView(handOver: true).environmentObject(session)
        }
        .onDisappear { session.discardExport() } // SEC-244: sharing ends when the person leaves Settings
        .confirmationDialog(L("settings.switchToAdminConfirmTitle"), isPresented: $confirmRecover, titleVisibility: .visible) {
            Button(L("settings.switchToAdmin")) { Task { await session.recoverParent() } }
            Button(L("common.stopAction"), role: .cancel) {}
        } message: {
            Text(L("settings.switchToAdminConfirmBody"))
        }
        .task {
            await session.refreshRole()
            tuyaRegion = session.home?.tuyaRegion ?? "auto"
        }
        .onChange(of: session.home?.tuyaRegion) { _, region in
            if let region { tuyaRegion = region }
        }
    }

    private var alexaCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label("Alexa", systemImage: "waveform")
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(YuiTheme.fg)
            Text(L("settings.alexaDesc", ["skill": AlexaSkill.official.name]))
                .font(.system(size: 12))
                .foregroundStyle(YuiTheme.muted)
            Link(destination: AlexaSkill.official.storeURL) {
                Label(L("settings.alexaEnable", ["skill": AlexaSkill.official.name]), systemImage: "arrow.up.right")
                    .font(.system(size: 14, weight: .semibold))
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .background(YuiTheme.accent, in: RoundedRectangle(cornerRadius: 13))
                    .foregroundStyle(YuiTheme.bg)
            }
            .accessibilityIdentifier("alexa-enable-skill")
            Text(L("settings.alexaSteps"))
                .font(.system(size: 12))
                .foregroundStyle(YuiTheme.muted)
                .lineSpacing(4)
            Button(L("settings.alexaCreateCode")) { Task { await session.makeLinkCode() } }
                .font(.system(size: 14, weight: .semibold)).foregroundStyle(YuiTheme.accent)
                .disabled(session.busy)
            feedback("link")
            if let code = session.linkCode, let expires = session.linkCodeExpiresAt, expires > Date() {
                Text(code.code)
                    .font(.system(size: 28, weight: .bold, design: .monospaced)).foregroundStyle(YuiTheme.fg)
                    .textSelection(.enabled)
                    .accessibilityIdentifier("alexa-link-code")
                Text(L("settings.alexaValidUntil", ["time": AppStrings.date(expires, .omitted, .shortened)]))
                    .font(.system(size: 11)).foregroundStyle(YuiTheme.muted)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 22))
    }

    private var accountCard: some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(L("settings.account"))
                .font(.system(size: 11, weight: .bold)).foregroundStyle(YuiTheme.muted)
            Text(signInLine)
                .font(.system(size: 17, weight: .semibold)).foregroundStyle(YuiTheme.fg)
                .accessibilityIdentifier("account-sign-in")
            Text(L("settings.pairPin", ["pin": session.home?.pairPin ?? "—"]))
                .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 22))
    }

    private var devicesCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(L("settings.devices"))
                .font(.system(size: 11, weight: .bold)).foregroundStyle(YuiTheme.muted)
            if session.role == nil {
                Text(L("settings.roleUnknown"))
                    .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
            }
            if session.role == .parent {
                Text(L("settings.backupDeviceHint"))
                    .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                Button { showAnswer = true } label: {
                    Label(L("join.admitTitle"), systemImage: "qrcode.viewfinder")
                        .font(.system(size: 14, weight: .semibold))
                        .frame(maxWidth: .infinity, minHeight: 50)
                        .background(YuiTheme.accent, in: RoundedRectangle(cornerRadius: 13))
                        .foregroundStyle(YuiTheme.bg)
                }
                Button { Task { await session.signOutOthers() } } label: {
                    Label(L("settings.signOutOthers"), systemImage: "rectangle.portrait.and.arrow.right")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(YuiTheme.accent)
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .disabled(session.busy)
                feedback("others")
            }
            if session.role == .child {
                Button { showHandOver = true } label: {
                    Label(L("join.takeOverTitle"), systemImage: "arrow.left.arrow.right")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(YuiTheme.accent)
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .disabled(session.busy)
                Text(L("settings.switchToAdminHint"))
                    .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                Button { confirmRecover = true } label: {
                    Label(L("settings.switchToAdmin"), systemImage: "person.badge.key")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(YuiTheme.accent)
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .disabled(session.busy)
                feedback("recover")
                Button { confirmLeave = true } label: {
                    Label(L("settings.leaveHome"), systemImage: "person.crop.circle.badge.xmark")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(YuiTheme.warning)
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .disabled(session.busy)
                feedback("leave")
            }
            if let note = session.recoveryNote {
                Text(note).font(.system(size: 12)).foregroundStyle(YuiTheme.mint)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 22))
    }

    private var billingCard: some View {
        let now = Date()
        let end = session.paidUntil
        let active = end.map { $0 > now } ?? false
        let grace = end.map { $0 <= now && $0.addingTimeInterval(7 * 86_400) > now } ?? false
        return VStack(alignment: .leading, spacing: 10) {
            Text(L("settings.aboutYui"))
                .font(.system(size: 11, weight: .bold)).foregroundStyle(YuiTheme.muted)
            if session.role == .child {
                // F5: an added device reads the household subscription from the home; it never offers a purchase.
                let household = session.householdActive
                Text(household ? L("settings.subActive") : L("settings.subInactive"))
                    .font(.system(size: 17, weight: .semibold)).foregroundStyle(YuiTheme.fg)
                Text(L("settings.subAdminOnly"))
                    .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
            } else if active || grace || session.householdActive {
                // F11: a 管理端末 whose home is paid by another purchase (hand-over, another OS) shows that and offers no purchase.
                Text(active ? L("settings.subAppleActive") : session.householdActive ? L("settings.subActive") : L("settings.subCheckingRenewal"))
                    .font(.system(size: 17, weight: .semibold)).foregroundStyle(YuiTheme.fg)
                Text(active || session.householdActive ? L("settings.subCanOperate") : L("settings.subGrace"))
                    .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                if active || grace { Link(L("settings.subManageApple"), destination: URL(string: "https://apps.apple.com/account/subscriptions")!)
                    .font(.system(size: 12)).foregroundStyle(YuiTheme.accent) }
            } else {
                Text(L("settings.subStartApple"))
                    .font(.system(size: 17, weight: .semibold)).foregroundStyle(YuiTheme.fg)
                Text(L("settings.subFeatures"))
                    .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                if session.products.count == Hosted.productIds.count {
                    let monthly = session.products[0], annual = session.products[1]
                    Text(L(session.introEligible ? "settings.subOfferTrial" : "settings.subOfferRegular",
                           ["monthly": monthly.displayPrice, "annual": annual.displayPrice]))
                        .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                    HStack {
                        billingButton(L("settings.subMonthly", ["price": monthly.displayPrice]), productId: monthly.id)
                        billingButton(L("settings.subAnnual", ["price": annual.displayPrice]), productId: annual.id)
                    }
                } else {
                    ProgressView(L("settings.subCheckingProducts")).tint(YuiTheme.accent)
                }
            }
            if session.role != .child {
                feedback("purchase")
                Text(planLine)
                    .font(.system(size: 11)).foregroundStyle(YuiTheme.muted)
                Button(L("settings.subRestore")) {
                    Task { await session.restorePurchases() }
                }
                    .font(.system(size: 11)).foregroundStyle(YuiTheme.accent)
                    .disabled(session.appleBusy)
                feedback("restore")
            }
            feedback("paid")
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) { aboutLinks }
                VStack(alignment: .leading, spacing: 12) { aboutLinks }
            }
            Text(L("app.version", ["version": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""]))
                .font(.system(size: 11)).foregroundStyle(YuiTheme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 22))
    }

    @ViewBuilder private var aboutLinks: some View {
        helpLink(L("start.terms"), path: "/terms").lineLimit(1)
        helpLink(L("start.privacyShort"), path: "/privacy").lineLimit(1)
        helpLink(L("start.commerceShort"), path: "/legal").lineLimit(1)
        helpLink(L("start.support"), path: "/support").lineLimit(1)
    }

    private var signInLine: String {
        switch session.signedInProvider {
        case "apple": return L("settings.signedInApple")
        case "google": return L("settings.signedInGoogle")
        default: return L("settings.signedInLocal")
        }
    }

    /// B7(d): the spinner and the error of the button just pressed.
    private func feedback(_ id: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            if session.pending == id { ProgressView().tint(YuiTheme.accent) }
            if let message = session.actionErrors[id] {
                Text(message).font(.system(size: 11)).foregroundStyle(YuiTheme.warning)
                    .accessibilityIdentifier("error-\(id)")
            }
        }
    }

    private var planLine: String {
        guard let checked = session.planCheckedAt else { return L("settings.subNotChecked") }
        let when = AppStrings.date(checked, .abbreviated, .shortened)
        guard let end = session.paidUntil else { return L("settings.subLastCheckedNone", ["time": when]) }
        return L("settings.subLastCheckedUntil", ["time": when, "date": AppStrings.date(end, .abbreviated, .omitted)])
    }

    private func billingButton(_ title: String, productId: String) -> some View {
        Button {
            Task { await session.purchase(productId: productId) }
        } label: {
            Text(title)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(YuiTheme.bg)
                .frame(maxWidth: .infinity, minHeight: 45)
                .background(YuiTheme.accent, in: RoundedRectangle(cornerRadius: 13))
        }
        .disabled(session.appleBusy)
    }

    private var smartLifeLanStatus: some View {
        let devices = (session.home?.liveDevices ?? []).filter { $0.connector == "smartlife" }
        let viaLan = devices.filter { $0.lan?.recent == true && $0.lan?.error == nil }.count
        return VStack(alignment: .leading, spacing: 8) {
            Text(L("settings.lanDirectCount", ["viaLan": "\(viaLan)", "total": "\(devices.count)"]))
                .font(.system(size: 12, weight: .semibold)).foregroundStyle(YuiTheme.fg)
            if let error = session.home?.tuyaLan?.error {
                Text(AppStrings.serverSentence(error, else: "home.lanUnavailable")).font(.system(size: 11)).foregroundStyle(YuiTheme.warning)
            }
            if !flag(\.tuyaLocal) {
                Text(L("settings.noDeviceKeys"))
                    .font(.system(size: 11)).foregroundStyle(YuiTheme.muted)
            }
            ForEach(devices) { device in
                HStack(alignment: .top) {
                    Text(device.name).lineLimit(1).foregroundStyle(YuiTheme.fg)
                    Spacer()
                    Text(device.lan?.error.map { AppStrings.serverSentence($0, else: "home.lanUnavailable") } ?? (device.lan?.recent == true ? "LAN \(device.lan?.host ?? "")" : L("settings.cloud")))
                        .foregroundStyle(device.lan?.error == nil ? YuiTheme.muted : YuiTheme.warning)
                }
                .font(.system(size: 11))
            }
        }
        .padding(13)
        .background(YuiTheme.bg, in: RoundedRectangle(cornerRadius: 13))
    }

    private func helpLink(_ title: String, path: String) -> some View {
        Link(title, destination: AppStrings.webURL(path))
            .font(.system(size: 11))
            .foregroundStyle(YuiTheme.accent)
    }

    private var serverCard: some View {
        HStack(spacing: 14) {
            Image(systemName: "house.fill")
                .foregroundStyle(YuiTheme.mint)
                .frame(width: 46, height: 46)
                .background(YuiTheme.mint.opacity(0.12), in: RoundedRectangle(cornerRadius: 15))
            VStack(alignment: .leading, spacing: 4) {
                Text(L("settings.yuiServer"))
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(YuiTheme.fg)
                Text(session.home == nil ? L("settings.checkingConnection") : "yuihome.kitepon.dev")
                    .font(.system(size: 11))
                    .foregroundStyle(YuiTheme.muted)
            }
            Spacer()
            Circle().fill(session.home == nil ? YuiTheme.warning : YuiTheme.mint).frame(width: 8, height: 8)
        }
        .padding(16)
        .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 22))
    }

    private func connectionCard<Content: View>(_ title: String, id: String, symbol: String, @ViewBuilder content: () -> Content) -> some View {
        let status = session.home?.connectors?[id]
        let phase = session.syncPhases[id]
        return VStack(alignment: .leading, spacing: 15) {
            HStack(spacing: 13) {
                Image(systemName: symbol)
                    .font(.system(size: 18))
                    .foregroundStyle(YuiTheme.accent)
                    .frame(width: 42, height: 42)
                    .background(YuiTheme.surfaceRaised, in: RoundedRectangle(cornerRadius: 14))
                VStack(alignment: .leading, spacing: 3) {
                    Text(title)
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(YuiTheme.fg)
                    Text(status?.connected == true ? L("common.countConnected", ["count": "\(status?.deviceCount ?? 0)"]) : L("settings.notConnected"))
                        .font(.system(size: 11))
                        .foregroundStyle(status?.connected == true ? YuiTheme.mint : YuiTheme.muted)
                }
                Spacer()
                Button {
                    Task { await session.sync(id) }
                } label: {
                    Group {
                        if phase == .syncing {
                            ProgressView().tint(YuiTheme.accent)
                        } else {
                            Image(systemName: "arrow.triangle.2.circlepath")
                                .font(.system(size: 15, weight: .medium))
                                .foregroundStyle(YuiTheme.accent)
                        }
                    }
                    .frame(width: 42, height: 42)
                    .background(YuiTheme.surfaceRaised, in: Circle())
                }
                .accessibilityLabel(phase == .syncing ? L("settings.syncingNamed", ["title": title]) : L("settings.syncNamed", ["title": title]))
                .disabled(session.busy)
            }
            if let phase {
                switch phase {
                case .syncing:
                    Text(id == "odelec" ? L("settings.discoveringLights") : L("settings.syncing"))
                        .font(.system(size: 12)).foregroundStyle(YuiTheme.accent)
                        .accessibilityIdentifier("sync-progress-\(id)")
                case .completed:
                    Label(L("settings.syncDone"), systemImage: "checkmark.circle.fill")
                        .font(.system(size: 12)).foregroundStyle(YuiTheme.mint)
                        .accessibilityIdentifier("sync-complete-\(id)")
                case .failed(let message):
                    Text(message).font(.system(size: 12)).foregroundStyle(YuiTheme.warning)
                        .accessibilityIdentifier("sync-error-\(id)")
                }
            }
            content()
            if phase == nil, let error = status?.error, !error.isEmpty {
                Text(AppStrings.serverSentence(error, else: "settings.syncFailed")).font(.system(size: 11)).foregroundStyle(YuiTheme.warning)
            }
        }
        .padding(17)
        .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 23))
        .overlay { RoundedRectangle(cornerRadius: 23).strokeBorder(YuiTheme.border, lineWidth: 1) }
    }

    private func secretField(_ title: String, text: Binding<String>, saved: Bool) -> some View {
        HStack {
            SecureField(saved ? L("settings.savedTitle", ["title": title]) : title, text: text)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .font(.system(size: 13))
                .foregroundStyle(YuiTheme.fg)
            if saved && text.wrappedValue.isEmpty {
                Image(systemName: "checkmark.circle.fill")
                    .foregroundStyle(YuiTheme.mint)
            }
        }
        .padding(.horizontal, 14)
        .frame(height: 45)
        .background(YuiTheme.bg, in: RoundedRectangle(cornerRadius: 12))
    }

    private func flag(_ keyPath: KeyPath<CredentialFlags, Bool?>) -> Bool {
        session.home?.credentialFlags?[keyPath: keyPath] ?? false
    }
}
