import AuthenticationServices
import Foundation
import LoginBilling
import StoreKit

enum ConnectionSyncPhase: Equatable {
    case syncing
    case completed
    case failed(String)
}

/// Where this device stands with its entry (diagram: ios/docs/apple-function-dataflow.md).
enum EntryPhase: Equatable {
    /// No active local entry.
    case signedOut
    /// Started a new entry; the legacy claim is offered before the first home is made.
    case claiming
    case ready
}

@MainActor
final class SessionStore: ObservableObject {
    @Published var phase: EntryPhase = .signedOut
    @Published var home: HomeSnapshot?
    @Published var error: String?
    @Published var busy = false
    @Published var recoveryNote: String?
    /// This device's role in its entry (nil until known).
    @Published var role: KeyholeRole?
    @Published var syncPhases: [String: ConnectionSyncPhase] = [:]
    @Published var homeRefreshError: String?
    @Published var analysis: AnalysisData?
    @Published var analysisLoading = false
    @Published var analysisError: String?
    /// B7(d): the action in flight and the error of each action, shown beside its own button.
    @Published var pending: String?
    @Published var actionErrors: [String: String] = [:]
    /// The provider of the sign-in this device holds ("apple" or "google"), nil when none.
    @Published var signedInProvider: String?
    /// The end of the subscription this device last stated to the server, and when it last looked.
    @Published var paidUntil: Date? = UserDefaults.standard.object(forKey: "yui.paidUntil") as? Date
    @Published var planCheckedAt: Date? = UserDefaults.standard.object(forKey: "yui.planCheckedAt") as? Date
    @Published var products: [Product] = []
    @Published var introEligible = false
    @Published var appleBusy = false
    @Published var linkCode: LinkCode?
    @Published var linkCodeExpiresAt: Date?
    @Published var exportFile: URL?
    /// A join link opened in this app (Associated Domains); the join screens take it.
    @Published var openedLink: String?
    private var updatesTask: Task<Void, Never>?
    private var homeRevision = 0
    /// F5: the ETag and bytes of the last polled `GET /api/home`, valid only while `homeRevision` is unchanged.
    private var homeTag: (revision: Int, etag: String?, bytes: Data)?
    /// F18: each range's last analysis and when it arrived (sensors tick every 60 s).
    private var analysisCache: [Int: (data: AnalysisData, at: Date)] = [:]
    private var analysisRevision = 0
    static let analysisFreshSeconds: TimeInterval = 60
    static var mayReportInBackground: Bool {
        !UserDefaults.standard.bool(forKey: "yui.signedOutLocally")
            && UserDefaults.standard.string(forKey: "yui.pendingClaimEntry") == nil
    }

    private var signedOutLocally: Bool {
        get { UserDefaults.standard.bool(forKey: "yui.signedOutLocally") }
        set { UserDefaults.standard.set(newValue, forKey: "yui.signedOutLocally") }
    }
    private var pendingClaimEntry: String? {
        get { UserDefaults.standard.string(forKey: "yui.pendingClaimEntry") }
        set { UserDefaults.standard.set(newValue, forKey: "yui.pendingClaimEntry") }
    }

    var isLoggedIn: Bool { phase == .ready }
    #if DEBUG
    var isVisualPreview = false
    #endif

    init() {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-yui-visual-preview") { return }
        #endif
        updatesTask = Task { [weak self] in
            for await _ in Transaction.updates { await self?.reportPaidUntil() }
        }
    }

    /// Ruling 12 Dec: a server action that cannot reach the server says this beside its button; raw codes are never shown.
    static let offlineWords = L("error.network")

    /// F8: an error with no mapped sentence never shows its raw code or system text.
    static let fallbackWords = ServerWords.fallback

    /// The library's codes the person can act on, in the app's language.
    static func localWords(_ code: String) -> String? {
        ["local_network_denied": "join.errLanDenied", "not_answering": "join.errNotAnswering",
         "unreachable_same_wifi": "join.errNotSameLan",
         "other_account": "join.errOtherAccount", "signer_not_parent": "join.errNotAdmin"][code].map { L($0) }
    }

    static func words(_ error: Error) -> String {
        if error is URLError { return offlineWords }
        if let failure = error as? LoginBillingError {
            return failure.code == "network" ? offlineWords : (localWords(failure.code) ?? fallbackWords)
        }
        if let known = error as? YuiError { return known.errorDescription ?? fallbackWords }
        return fallbackWords
    }

    // MARK: sign in, start, join

    func resume() async {
        guard Hosted.shared.hasKey, !signedOutLocally else { return }
        await run {
            do {
                await self.open(try await Hosted.shared.client.me())
            } catch let failure as LoginBillingError where failure.code == "not_signed_in" {
                self.lostEntry()
            }
        }
    }

    func startOrResume() async {
        await run {
            let hosted = Hosted.shared
            if hosted.hasKey {
                do {
                    let entry = try await hosted.client.me()
                    self.signedOutLocally = false
                    await self.open(entry)
                    return
                } catch let failure as LoginBillingError where failure.code == "not_signed_in" {}
            }

            let now = Date()
            if await PaidUntil.dateToState(now: now).map({ $0 > now }) != true {
                switch try await hosted.form.purchaseLocal(Hosted.productIds[0]) {
                case .purchased: break // purchaseLocal returns success only for a verified StoreKit transaction.
                case .cancelled: return
                case .pending:
                    self.error = L("error.purchasePending")
                    return
                }
            }

            _ = try hosted.keys.ensureUnboundKey()
            let entry = try await hosted.client.start()
            if await YuiClient.shared.claimOpen() { self.pendingClaimEntry = entry.entry }
            self.signedOutLocally = false
            await self.open(entry)
        }
    }

    private func open(_ entry: KeyholeEntry) async {
        role = entry.role
        if pendingClaimEntry == entry.entry {
            phase = .claiming
        } else {
            await enter()
        }
    }

    func enter() async {
        do {
            home = try await YuiClient.shared.home()
            phase = .ready
            pendingClaimEntry = nil
            // F15: the paid-date report and products run from RootView's foreground cycle, outside `busy`.
        } catch YuiError.unauthorized {
            lostEntry()
        } catch {
            self.error = Self.words(error)
        }
    }

    func finishClaiming() async {
        await run { await self.enter() }
    }

    func refreshRole() async {
        #if DEBUG
        if isVisualPreview { return }
        #endif
        signedInProvider = await Hosted.shared.form.keptSignIn()?.provider
        do {
            role = try await Hosted.shared.client.me().role
        } catch let failure as LoginBillingError where failure.code == "not_signed_in" {
            lostEntry()
        } catch {
            role = nil
            self.error = Self.words(error)
        }
    }

    /// The wanting device's add was taken: send it, then enter the entry.
    func joined(_ add: Add) async -> Bool {
        let sent = await run {
            let entry = try await Hosted.shared.client.sendAdd(add)
            self.role = entry.role
            self.signedOutLocally = false
            await self.enter()
        }
        return sent && isLoggedIn && error == nil
    }

    /// Contract 1.69 §11.13: a registered child takes the parent role after a fresh same-account sign-in; the former parents leave.
    func recoverParent() async {
        recoveryNote = nil
        _ = await act("recover") {
            guard let kept = await Hosted.shared.form.keptSignIn() else { throw YuiError.message(L("error.loginMissing")) }
            let entry = try await Hosted.shared.form.recoverParent(kept.provider, using: Hosted.shared.client)
            self.role = entry.role
            self.recoveryNote = entry.role == .parent ? L("settings.switchedToAdmin") : L("settings.stillMember")
        }
    }

    func claim(_ body: [String: Any]) async -> Bool {
        await run {
            try await YuiClient.shared.claim(body)
            await self.enter()
        }
        return error == nil
    }

    func claim(method: String, proof: TeamProof) async {
        guard case .provider(_, let signIn) = proof else { return }
        let nonce = Self.nonce()
        await run {
            let token = try await signIn(nonce)
            try await YuiClient.shared.claim(["method": method, "idToken": token, "nonce": nonce])
            await self.enter()
        }
    }

    private static func nonce() -> String {
        Data((0..<16).map { _ in UInt8.random(in: 0...255) }).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    func refresh() async {
        guard isLoggedIn else { return }
        await run {
            self.home = try await YuiClient.shared.home()
        }
    }

    func refreshWhileActive() async {
        while !Task.isCancelled {
            await refreshHomeIfIdle()
            guard let seconds = home?.refreshSeconds, seconds > 0 else {
                if home != nil { homeRefreshError = L("error.pollIntervalMissing") }
                return
            }
            do { try await Task.sleep(for: .seconds(seconds)) }
            catch { return }
        }
    }

    func refreshHomeIfIdle() async {
        guard !busy, isLoggedIn else { return }
        let revision = homeRevision
        let tag = homeTag?.revision == revision ? homeTag : nil
        do {
            let read = try await YuiClient.shared.home(ifNoneMatch: tag?.etag, previous: tag?.bytes)
            guard !Task.isCancelled, isLoggedIn, !busy, homeRevision == revision else { return }
            homeRefreshError = nil
            // F5: 304 or the same bytes leave `home` untouched, so SwiftUI does not re-render every poll.
            guard case .changed(let snapshot, let etag, let bytes) = read else { return }
            home = snapshot
            homeTag = (revision, etag, bytes)
        } catch {
            guard !Task.isCancelled, isLoggedIn, homeRevision == revision else { return }
            if case YuiError.unauthorized = error { lostEntry() }
            homeRefreshError = L("error.refreshFailed", ["reason": Self.words(error)])
        }
    }

    // MARK: subscription

    /// States the end of this device's own subscription to the server (contract: the only writer of the date from this device).
    /// The date is read from StoreKit's verified current entitlements; the server keeps the later of the stored and the stated date.
    func reportPaidUntil() async {
        // F4: shown in the Settings billing card (feedback "paid"), which a signed-in person sees.
        do { try await statePaidUntil(); actionErrors["paid"] = nil } catch { actionErrors["paid"] = Self.words(error) }
    }

    /// F5/F11: the household subscription of `GET /api/home`; while it is active no device of the home offers a purchase.
    var householdActive: Bool { home?.billing?.status == "active" }

    /// Purchase and Restore call this inside their own action so a failed write shows beside the pressed button.
    private func statePaidUntil() async throws {
        guard isLoggedIn else { return }
        let now = Date()
        guard let date = await PaidUntil.dateToState(now: now) else {
            remember(paidUntil: paidUntil, at: now)
            return
        }
        let stored = try await YuiClient.shared.statePaidUntil(date)
        remember(paidUntil: stored ?? date, at: now)
    }

    private func remember(paidUntil date: Date?, at now: Date) {
        paidUntil = date
        planCheckedAt = now
        UserDefaults.standard.set(date, forKey: "yui.paidUntil")
        UserDefaults.standard.set(now, forKey: "yui.planCheckedAt")
    }

    func loadProducts() async {
        do {
            let found = try await Product.products(for: Hosted.productIds)
            products = Hosted.productIds.compactMap { id in found.first { $0.id == id } }
            if let subscription = products.first?.subscription {
                introEligible = await subscription.isEligibleForIntroOffer && products.allSatisfy { product in
                    guard let offer = product.subscription?.introductoryOffer else { return false }
                    return offer.paymentMode == .freeTrial && offer.period.unit == .month &&
                        offer.period.value == 1 && offer.periodCount == 1
                }
            }
        } catch {
            actionErrors["purchase"] = Self.words(error)
        }
    }

    func purchase(productId: String) async {
        guard role != .child, !householdActive else { return } // F5/F11: an added device never buys, and an active home is never bought twice.
        appleBusy = true
        defer { appleBusy = false }
        _ = await act("purchase") {
            switch try await Hosted.shared.form.purchaseLocal(productId) {
            case .purchased: try await self.statePaidUntil()
            case .cancelled: break
            case .pending: self.actionErrors["purchase"] = L("error.purchasePending")
            }
        }
    }

    func restorePurchases() async {
        appleBusy = true
        defer { appleBusy = false }
        _ = await act("restore") {
            try await AppStore.sync()
            try await self.statePaidUntil()
        }
    }

    // MARK: Alexa, export

    func makeLinkCode() async {
        _ = await act("link") {
            let made = try await YuiClient.shared.linkCode()
            self.linkCode = made
            self.linkCodeExpiresAt = Date().addingTimeInterval(Double(made.expiresInSeconds))
        }
    }

    func exportData() async {
        _ = await act("export") {
            let data = try await YuiClient.shared.exportAccountData()
            try data.write(to: Self.exportURL, options: .atomic)
            self.exportFile = Self.exportURL
        }
    }

    /// SEC-244: the export holds the home's data, so it lives only while Settings shows it and never outlives the sign-in.
    static let exportURL = FileManager.default.temporaryDirectory.appending(path: "yui-export.json")

    func discardExport() {
        try? FileManager.default.removeItem(at: Self.exportURL) // absent is the normal case; the app's own temp dir allows the removal otherwise
        exportFile = nil
    }

    /// F18/F29: the shown analysis stays while a newer one loads; a range read within 60 s is reused unless `force` (pull to refresh, retry).
    func loadAnalysis(days: Int, force: Bool = false) async {
        guard isLoggedIn else { return }
        if !force, let cached = analysisCache[days], Date().timeIntervalSince(cached.at) < Self.analysisFreshSeconds {
            analysisRevision += 1 // a slower read of another range must not replace this one
            analysis = cached.data
            analysisError = nil
            analysisLoading = false
            return
        }
        analysisRevision += 1
        let revision = analysisRevision
        analysisLoading = true
        defer { if analysisRevision == revision { analysisLoading = false } }
        do {
            let data = try await YuiClient.shared.analysis(days: days)
            guard analysisRevision == revision, isLoggedIn else { return }
            analysis = data
            analysisCache[days] = (data, Date())
            analysisError = nil
        } catch is CancellationError {
        } catch let failure as URLError where failure.code == .cancelled {
        } catch {
            guard analysisRevision == revision else { return }
            if case YuiError.unauthorized = error { lostEntry() }
            analysisError = Self.words(error)
        }
    }

    func control(_ device: Device, patch: [String: Any]) async {
        guard isLoggedIn else { return }
        await run {
            self.home = try await YuiClient.shared.control(deviceId: device.id, patch: patch)
        }
    }

    func quickAct(_ device: Device) async {
        guard device.canQuickAct else { return }
        let patch: [String: Any]
        if device.isMomentary {
            patch = ["on": true]
        } else if device.kind == "curtain" {
            let open = (device.position ?? 0) == 0
            patch = ["position": open ? 100 : 0, "on": open]
        } else {
            patch = ["on": !(device.on ?? false)]
        }
        await control(device, patch: patch)
    }

    func runScene(_ scene: HomeScene) async {
        guard isLoggedIn else { return }
        await run {
            self.home = try await YuiClient.shared.playScene(sceneId: scene.id)
        }
    }

    func toggleAutomation(_ automation: HomeAutomation) async {
        guard isLoggedIn else { return }
        await run {
            self.home = try await YuiClient.shared.toggleAutomation(
                automationId: automation.id, enabled: !automation.enabled
            )
        }
    }

    func saveAutomation(_ automation: HomeAutomation?, draft: [String: Any]) async -> Bool {
        guard isLoggedIn else { return false }
        await run {
            self.home = try await YuiClient.shared.saveAutomation(id: automation?.id, draft: draft)
        }
        return error == nil
    }

    func automationAction(_ automation: HomeAutomation, op: String) async -> Bool {
        guard isLoggedIn else { return false }
        await run {
            self.home = try await YuiClient.shared.automationAction(id: automation.id, op: op)
        }
        return error == nil
    }

    func updateDeviceMeta(_ device: Device, name: String, room: String) async {
        guard isLoggedIn else { return }
        await run {
            self.home = try await YuiClient.shared.updateDeviceMeta(
                deviceId: device.id, name: name, room: room
            )
        }
    }

    func roomAction(_ op: String, fields: [String: String]) async {
        guard isLoggedIn else { return }
        await run {
            self.home = try await YuiClient.shared.roomAction(op: op, fields: fields)
        }
    }

    func reorder(_ target: String, id: String, direction: Int) async {
        guard isLoggedIn else { return }
        await run {
            self.home = try await YuiClient.shared.reorder(target: target, id: id, direction: direction)
        }
    }

    func saveScene(_ scene: HomeScene?, name: String, hint: String, steps: [[String: Any]]) async -> Bool {
        guard isLoggedIn else { return false }
        await run {
            self.home = try await YuiClient.shared.saveScene(
                sceneId: scene?.id, name: name, hint: hint, steps: steps
            )
        }
        return error == nil
    }

    func removeScene(_ scene: HomeScene) async -> Bool {
        guard isLoggedIn else { return false }
        await run {
            self.home = try await YuiClient.shared.removeScene(sceneId: scene.id)
        }
        return error == nil
    }

    func saveDeviceGroup(_ group: HomeDeviceGroup?, draft: DeviceGroupDraft) async -> Bool {
        guard isLoggedIn, let minutes = draft.minutes, draft.canSave else { return false }
        await run {
            self.home = try await YuiClient.shared.saveDeviceGroup(
                groupId: group?.id, name: draft.name.trimmingCharacters(in: .whitespacesAndNewlines),
                deviceIds: draft.deviceIds, lockMinutes: minutes
            )
        }
        return error == nil
    }

    func removeDeviceGroup(_ group: HomeDeviceGroup) async -> Bool {
        guard isLoggedIn else { return false }
        await run {
            self.home = try await YuiClient.shared.removeDeviceGroup(groupId: group.id)
        }
        return error == nil
    }

    func sync(_ brand: String) async {
        guard isLoggedIn else { return }
        syncPhases[brand] = .syncing
        await run {
            self.home = try await YuiClient.shared.sync(brand: brand)
        }
        if isLoggedIn {
            syncPhases[brand] = error.map(ConnectionSyncPhase.failed) ?? .completed
        }
    }

    func saveCredentials(_ fields: [String: String]) async -> Bool {
        guard isLoggedIn else { return false }
        return await act("save") { self.home = try await YuiClient.shared.saveCredentials(fields: fields) }
    }

    /// This device forgets its sign-in. The key stays, so signing in again with the same Apple account goes on with the same device.
    /// Ruling 12 Dec: with the server unreachable nothing happens locally; the same button works once online.
    func signOut() async {
        _ = await act("signout") {
            _ = try await Hosted.shared.client.me()
            self.signedOutLocally = true
            self.forget()
            self.phase = .signedOut
            try? await Hosted.shared.form.signOutLocal()
        }
    }

    /// The server does not know this device's key: back to Layer 1.
    private func lostEntry() {
        pendingClaimEntry = nil
        forget()
        phase = .signedOut
    }

    func forget() {
        homeRevision += 1
        homeTag = nil
        analysisCache = [:]
        analysisRevision += 1
        homeRefreshError = nil
        home = nil
        role = nil
        syncPhases = [:]
        analysis = nil
        products = []
        introEligible = false
        linkCode = nil
        discardExport()
        paidUntil = nil
        planCheckedAt = nil
        UserDefaults.standard.removeObject(forKey: "yui.paidUntil")
        UserDefaults.standard.removeObject(forKey: "yui.planCheckedAt")
    }

    /// Contract section 2, in order: the data first (404: it had no home, go on), then every other key, then this one, then the device key.
    /// A failure stops the order and the person may retry; once the data is gone a retry starts at step 1 and goes on.
    /// A child never deletes the home: it only leaves and its own key goes (product rule, E1).
    func deleteAccount() async {
        _ = await act("delete") {
            if self.role == nil { await self.refreshRole() }
            guard let role = self.role else { throw YuiError.message(L("error.roleCheckFailed")) }
            if role == .parent {
                _ = try await YuiClient.shared.deleteAccountData()
                _ = try await Hosted.shared.client.signOutOthers()
            }
            try await self.leaveAndForget()
        }
    }

    /// B5: a child leaves the home and its key goes; the home and the other devices stay.
    func leaveHome() async {
        _ = await act("leave") { try await self.leaveAndForget() }
    }

    /// B5: a parent signs every other device out of this home.
    func signOutOthers() async {
        _ = await act("others") {
            _ = try await Hosted.shared.client.signOutOthers()
            self.recoveryNote = L("settings.signOutOthersDone")
        }
    }

    private func leaveAndForget() async throws {
        try await Hosted.shared.client.leave()
        try await Hosted.shared.form.signOutLocal()
        pendingClaimEntry = nil
        forget()
        phase = .signedOut
    }

    /// One settings action at a time: its spinner (`pending`) and its error (`actionErrors`) belong to the button pressed.
    @discardableResult
    private func act(_ id: String, _ work: () async throws -> Void) async -> Bool {
        homeRevision += 1 // F5: an action may write `home`; the polled tag no longer matches what is shown
        pending = id
        busy = true
        actionErrors[id] = nil
        defer { pending = nil; busy = false }
        do {
            try await work()
            return true
        } catch {
            if case YuiError.unauthorized = error { lostEntry() }
            if let failure = error as? LoginBillingError, failure.code == "signin_cancelled" { return false }
            if let authorizationError = error as? ASAuthorizationError, authorizationError.code == .canceled { return false }
            actionErrors[id] = Self.words(error)
            return false
        }
    }

    @discardableResult
    private func run(_ work: () async throws -> Void) async -> Bool {
        homeRevision += 1
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await work()
            return true
        } catch {
            if case YuiError.unauthorized = error { lostEntry() }
            if let failure = error as? LoginBillingError, failure.code == "signin_cancelled" { return false }
            if let authorizationError = error as? ASAuthorizationError {
                if authorizationError.code == .canceled { return false }
                self.error = L("error.appleSignInFailed")
            } else {
                self.error = Self.words(error)
            }
            return false
        }
    }
}
