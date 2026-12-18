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
                    Text("家電とつなぐ")
                        .font(.system(size: 30, weight: .semibold, design: .rounded))
                        .foregroundStyle(YuiTheme.fg)
                    Text("認証情報は結のサーバーに暗号化して保存されます")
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
                        Text("場所を管理")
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
                    secretField("アクセストークン", text: $natureToken, saved: flag(\.natureToken))
                    helpLink("トークンの発行方法", path: "/help/remo")
                }
                connectionCard("SwitchBot", id: "switchbot", symbol: "switch.2") {
                    secretField("トークン", text: $switchbotToken, saved: flag(\.switchbotToken))
                    secretField("シークレット", text: $switchbotSecret, saved: flag(\.switchbotSecret))
                    helpLink("接続方法", path: "/help/switchbot")
                }
                if session.home?.daikinDirect == true {
                    connectionCard("ダイキン · LAN直結", id: "daikin", symbol: "air.conditioner.horizontal") {
                        Text("自宅の無線LAN内蔵エアコンと直接つながります")
                            .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                    }
                }
                if session.home?.odelicBridge == true {
                    connectionCard("オーデリック · ブリッジ", id: "odelec", symbol: "lightbulb") {
                        Text("自宅のブリッジを通して照明を操作します")
                            .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                    }
                }
                connectionCard("Smart Life", id: "smartlife", symbol: "network") {
                    secretField("Access ID", text: $tuyaAccessId, saved: flag(\.tuyaAccessId))
                    secretField("Secret", text: $tuyaSecret, saved: flag(\.tuyaSecret))
                    secretField("UID", text: $tuyaUid, saved: flag(\.tuyaUid))
                    Picker("データセンター", selection: $tuyaRegion) {
                        Text("自動").tag("auto")
                        Text("America").tag("us")
                        Text("Europe").tag("eu")
                        Text("Japan").tag("jp")
                        Text("Western Europe").tag("we")
                        Text("India").tag("in")
                        Text("China").tag("cn")
                    }
                    .tint(YuiTheme.accent)
                    smartLifeLanStatus
                    helpLink("Smart Life の接続方法", path: "/help/tuya")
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
                            notice = "保存しました。必要なサービスを同期してください。"
                        }
                    }
                } label: {
                    Label("認証情報を保存", systemImage: "lock.shield")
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
                    Label("家のデータを書き出す", systemImage: "square.and.arrow.up")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(YuiTheme.accent)
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .accessibilityIdentifier("export-data")
                .disabled(session.busy)
                feedback("export")
                if let file = session.exportFile {
                    ShareLink(item: file) {
                        Label("書き出したファイルを保存・共有", systemImage: "doc")
                            .font(.system(size: 13)).foregroundStyle(YuiTheme.mint)
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                }

                Button(role: .destructive) { Task { await session.signOut() } } label: {
                    Label("ログアウト", systemImage: "rectangle.portrait.and.arrow.right")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(YuiTheme.muted)
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .disabled(session.busy)
                Text(session.signedInProvider == nil
                     ? "この端末だけログアウトします。家のデータとほかの端末はそのまま残り、「この端末で始める・再開」で続けられます。"
                     : "この端末だけログアウトします。家のデータとほかの端末はそのまま残り、同じアカウントでログインし直せば続けられます。")
                    .font(.system(size: 11)).foregroundStyle(YuiTheme.muted)
                feedback("signout")

                Button(role: .destructive) { confirmDelete = true } label: {
                    Label("アカウントを削除", systemImage: "person.crop.circle.badge.minus")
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
        .confirmationDialog("結のアカウントを完全に削除しますか？", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("アカウントを削除", role: .destructive) {
                Task { await session.deleteAccount() }
            }
        } message: {
            Text(session.role == .child
                 ? "この端末だけがこの家から外れ、この端末の鍵が消えます。家とほかの端末はそのまま残ります。"
                 : "この家の設定と記録がすぐに消え、この家につながっている端末はすべて外れます。家に残る端末がこの1台だけの場合、消えた家は元に戻せません。App Storeの契約はAppleのサブスクリプション管理で別途解約してください。削除後もAppleから請求される場合があります。")
        }
        .confirmationDialog("この家から外れますか？", isPresented: $confirmLeave, titleVisibility: .visible) {
            Button("この家から外れる", role: .destructive) { Task { await session.leaveHome() } }
            Button("やめる", role: .cancel) {}
        } message: {
            Text("この端末だけがこの家から外れ、この端末の鍵が消えます。家とほかの端末はそのまま残ります。")
        }
        .sheet(isPresented: $showAnswer, onDismiss: { Task { await session.refreshRole() } }) {
            JoinAnswerView().environmentObject(session)
        }
        .sheet(isPresented: $showHandOver) {
            JoinWantView(handOver: true).environmentObject(session)
        }
        .onDisappear { session.discardExport() } // SEC-244: sharing ends when the person leaves Settings
        .confirmationDialog("この端末を管理端末に切り替えますか？", isPresented: $confirmRecover, titleVisibility: .visible) {
            Button("管理端末に切り替える") { Task { await session.recoverParent() } }
            Button("やめる", role: .cancel) {}
        } message: {
            Text("同じアカウントで、もう一度ログインして確かめます。切り替えると、以前の管理端末はこの家から外れ、操作できなくなります。")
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
            Text("公式スキル「\(AlexaSkill.official.name)」で、結の機器と場面を声で操作できます。")
                .font(.system(size: 12))
                .foregroundStyle(YuiTheme.muted)
            Link(destination: AlexaSkill.official.storeURL) {
                Label("\(AlexaSkill.official.name)を有効にする", systemImage: "arrow.up.right")
                    .font(.system(size: 14, weight: .semibold))
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .background(YuiTheme.accent, in: RoundedRectangle(cornerRadius: 13))
                    .foregroundStyle(YuiTheme.bg)
            }
            .accessibilityIdentifier("alexa-enable-skill")
            Text("1. Amazonのページでスキルを有効にします。\n2. 下のリンクコードを作り、Amazonの画面に入力します。\n3. Alexaでデバイスを検出します。")
                .font(.system(size: 12))
                .foregroundStyle(YuiTheme.muted)
                .lineSpacing(4)
            Button("リンクコードを作る") { Task { await session.makeLinkCode() } }
                .font(.system(size: 14, weight: .semibold)).foregroundStyle(YuiTheme.accent)
                .disabled(session.busy)
            feedback("link")
            if let code = session.linkCode, let expires = session.linkCodeExpiresAt, expires > Date() {
                Text(code.code)
                    .font(.system(size: 28, weight: .bold, design: .monospaced)).foregroundStyle(YuiTheme.fg)
                    .textSelection(.enabled)
                    .accessibilityIdentifier("alexa-link-code")
                Text("\(expires.formatted(date: .omitted, time: .shortened))まで有効。1回だけ使えます")
                    .font(.system(size: 11)).foregroundStyle(YuiTheme.muted)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 22))
    }

    private var accountCard: some View {
        VStack(alignment: .leading, spacing: 7) {
            Text("アカウント")
                .font(.system(size: 11, weight: .bold)).foregroundStyle(YuiTheme.muted)
            Text(signInLine)
                .font(.system(size: 17, weight: .semibold)).foregroundStyle(YuiTheme.fg)
                .accessibilityIdentifier("account-sign-in")
            Text("接続コード  \(session.home?.pairPin ?? "—")")
                .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 22))
    }

    private var devicesCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("端末")
                .font(.system(size: 11, weight: .bold)).foregroundStyle(YuiTheme.muted)
            if session.role == .parent {
                Text("管理端末をなくしたときのために、追加端末を1台以上登録しておいてください。")
                    .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                Button { showAnswer = true } label: {
                    Label("別の端末を追加", systemImage: "qrcode.viewfinder")
                        .font(.system(size: 14, weight: .semibold))
                        .frame(maxWidth: .infinity, minHeight: 50)
                        .background(YuiTheme.accent, in: RoundedRectangle(cornerRadius: 13))
                        .foregroundStyle(YuiTheme.bg)
                }
                Button { Task { await session.signOutOthers() } } label: {
                    Label("ほかの端末をログアウト", systemImage: "rectangle.portrait.and.arrow.right")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(YuiTheme.accent)
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .disabled(session.busy)
                feedback("others")
            }
            if session.role == .child {
                Button { showHandOver = true } label: {
                    Label("管理を引き継ぐ", systemImage: "arrow.left.arrow.right")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(YuiTheme.accent)
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .disabled(session.busy)
                Text("管理端末をなくした・壊れたときは、登録済みの追加端末を管理端末に切り替えられます。以前の管理端末は家から外れます。")
                    .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                Button { confirmRecover = true } label: {
                    Label("管理端末に切り替える", systemImage: "person.badge.key")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(YuiTheme.accent)
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .disabled(session.busy)
                feedback("recover")
                Button { confirmLeave = true } label: {
                    Label("この家から外れる", systemImage: "person.crop.circle.badge.xmark")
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
            Text("この結について")
                .font(.system(size: 11, weight: .bold)).foregroundStyle(YuiTheme.muted)
            if session.role == .child {
                // F5: an added device reads the household subscription from the home; it never offers a purchase.
                let household = session.householdActive
                Text(household ? "この家の契約は有効です" : "この家の契約を確認できません")
                    .font(.system(size: 17, weight: .semibold)).foregroundStyle(YuiTheme.fg)
                Text(household ? "契約と購入は管理端末で行います。この端末では購入できません。" : "契約や購入は管理端末で行います。管理端末で契約状態を確かめてください。")
                    .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
            } else if active || grace || session.householdActive {
                // F11: a 管理端末 whose home is paid by another purchase (hand-over, another OS) shows that and offers no purchase.
                Text(active ? "App Storeで契約中" : session.householdActive ? "この家の契約は有効です" : "契約の更新を確認しています")
                    .font(.system(size: 17, weight: .semibold)).foregroundStyle(YuiTheme.fg)
                Text(active || session.householdActive ? "家を操作できます" : "更新が確認できるまでの猶予期間です。猶予が終わると、家は見るだけになります")
                    .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                if active || grace { Link("Appleのサブスクリプションを管理", destination: URL(string: "https://apps.apple.com/account/subscriptions")!)
                    .font(.system(size: 12)).foregroundStyle(YuiTheme.accent) }
            } else {
                Text("App Storeで利用を始める")
                    .font(.system(size: 17, weight: .semibold)).foregroundStyle(YuiTheme.fg)
                Text("一つの家の機器操作、場面、オートメーション、分析を利用できます。")
                    .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                if session.products.count == Hosted.productIds.count {
                    let monthly = session.products[0], annual = session.products[1]
                    Text(session.introEligible
                         ? "初回1か月無料。その後は月額 \(monthly.displayPrice) または年額 \(annual.displayPrice) で自動更新します。"
                         : "月額 \(monthly.displayPrice) または年額 \(annual.displayPrice) で自動更新します。")
                        .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                    HStack {
                        billingButton("月額 \(monthly.displayPrice)", productId: monthly.id)
                        billingButton("年額 \(annual.displayPrice)", productId: annual.id)
                    }
                } else {
                    ProgressView("商品を確認しています").tint(YuiTheme.accent)
                }
            }
            if session.role != .child {
                feedback("purchase")
                Text(planLine)
                    .font(.system(size: 11)).foregroundStyle(YuiTheme.muted)
                Button("購入を復元・契約状態を更新") {
                    Task { await session.restorePurchases() }
                }
                    .font(.system(size: 11)).foregroundStyle(YuiTheme.accent)
                    .disabled(session.appleBusy)
                feedback("restore")
            }
            feedback("paid")
            HStack(spacing: 12) {
                helpLink("利用規約", path: "/terms")
                helpLink("プライバシー", path: "/privacy")
                helpLink("特商法", path: "/legal")
                helpLink("サポート", path: "/support")
            }
            Text("バージョン \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")")
                .font(.system(size: 11)).foregroundStyle(YuiTheme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 22))
    }

    private var signInLine: String {
        switch session.signedInProvider {
        case "apple": return "Appleでログイン中"
        case "google": return "Googleでログイン中"
        default: return "ログインなし（この端末の鍵だけで利用中）"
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
        guard let checked = session.planCheckedAt else { return "契約はまだ確認していません" }
        let when = checked.formatted(date: .abbreviated, time: .shortened)
        guard let end = session.paidUntil else { return "最後に確認: \(when)。この端末に契約はありません" }
        return "最後に確認: \(when)。この端末の契約は\(end.formatted(date: .abbreviated, time: .omitted))までです"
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
            Text("LAN直結  \(viaLan)/\(devices.count) 台")
                .font(.system(size: 12, weight: .semibold)).foregroundStyle(YuiTheme.fg)
            if let error = session.home?.tuyaLan?.error {
                Text(error).font(.system(size: 11)).foregroundStyle(YuiTheme.warning)
            }
            if !flag(\.tuyaLocal) {
                Text("機器の鍵がありません。同期すると受け取れます。")
                    .font(.system(size: 11)).foregroundStyle(YuiTheme.muted)
            }
            ForEach(devices) { device in
                HStack(alignment: .top) {
                    Text(device.name).lineLimit(1).foregroundStyle(YuiTheme.fg)
                    Spacer()
                    Text(device.lan?.error ?? (device.lan?.recent == true ? "LAN \(device.lan?.host ?? "")" : "クラウド"))
                        .foregroundStyle(device.lan?.error == nil ? YuiTheme.muted : YuiTheme.warning)
                }
                .font(.system(size: 11))
            }
        }
        .padding(13)
        .background(YuiTheme.bg, in: RoundedRectangle(cornerRadius: 13))
    }

    private func helpLink(_ title: String, path: String) -> some View {
        Link(title, destination: URL(string: "https://yuihome.kitepon.dev\(path)")!)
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
                Text("結のサーバー")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(YuiTheme.fg)
                Text(session.home == nil ? "接続を確認しています" : "yuihome.kitepon.dev")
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
                    Text(status?.connected == true ? "\(status?.deviceCount ?? 0) 台接続" : "未接続")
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
                .accessibilityLabel(phase == .syncing ? "\(title)を同期中" : "\(title)を同期")
                .disabled(session.busy)
            }
            if let phase {
                switch phase {
                case .syncing:
                    Text(id == "odelec" ? "照明を探索中… しばらくお待ちください" : "同期中…")
                        .font(.system(size: 12)).foregroundStyle(YuiTheme.accent)
                        .accessibilityIdentifier("sync-progress-\(id)")
                case .completed:
                    Label("同期が完了しました", systemImage: "checkmark.circle.fill")
                        .font(.system(size: 12)).foregroundStyle(YuiTheme.mint)
                        .accessibilityIdentifier("sync-complete-\(id)")
                case .failed(let message):
                    Text(message).font(.system(size: 12)).foregroundStyle(YuiTheme.warning)
                        .accessibilityIdentifier("sync-error-\(id)")
                }
            }
            content()
            if phase == nil, let error = status?.error, !error.isEmpty {
                Text(error).font(.system(size: 11)).foregroundStyle(YuiTheme.warning)
            }
        }
        .padding(17)
        .background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 23))
        .overlay { RoundedRectangle(cornerRadius: 23).strokeBorder(YuiTheme.border, lineWidth: 1) }
    }

    private func secretField(_ title: String, text: Binding<String>, saved: Bool) -> some View {
        HStack {
            SecureField(saved ? "\(title) · 保存済み" : title, text: text)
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
