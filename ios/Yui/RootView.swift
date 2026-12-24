import SwiftUI

struct RootView: View {
    @StateObject private var session = SessionStore()
    @Environment(\.scenePhase) private var scenePhase
    /// F15: counts returns from the background; Control Center, sheets, Split View and Mac window switches stay inactive and do not count.
    @State private var foregrounds = 0

    var body: some View {
        Group {
            switch session.phase {
            case .ready: MainTabs()
            case .claiming: ClaimView()
            case .signedOut: LoginView()
            }
        }
        .environmentObject(session)
        .background(YuiTheme.bg.ignoresSafeArea())
        .alert(L("common.actionFailedTitle"), isPresented: Binding(
            get: { session.isLoggedIn && session.error != nil },
            set: { if !$0 { session.error = nil } }
        )) {
            Button(L("common.close"), role: .cancel) { session.error = nil }
        } message: {
            Text(session.error ?? "")
        }
        .safeAreaInset(edge: .bottom) {
            if let message = session.homeRefreshError, session.isLoggedIn {
                Text(message).font(.footnote).padding(12).frame(maxWidth: .infinity).background(YuiTheme.surface)
            }
        }
        .task { await session.resume() }
        .onOpenURL { session.openedLink = $0.absoluteString }
        .onChange(of: scenePhase) { old, phase in
            if phase == .background { PaidUntil.scheduleRefresh() }
            if ForegroundCycle.starts(from: old, to: phase) { foregrounds += 1 }
        }
        .sheet(isPresented: Binding(
            get: { session.isLoggedIn && session.role == .parent && session.openedLink != nil },
            set: { if !$0 { session.openedLink = nil } }
        )) {
            JoinAnswerView(link: session.openedLink).environmentObject(session)
        }
        .task(id: HomeRefreshTask(ready: session.isLoggedIn, active: scenePhase == .active)) {
            guard scenePhase == .active && session.isLoggedIn else { return }
            await session.refreshWhileActive()
        }
        .task(id: ForegroundCycle(ready: session.isLoggedIn, foregrounds: foregrounds)) {
            guard session.isLoggedIn else { return }
            // Launch (or entering the home) and each return from the background: restate the date this device holds.
            await session.refreshRole()
            await session.reportPaidUntil()
            await session.loadProducts()
        }
    }
}

private struct HomeRefreshTask: Equatable {
    let ready: Bool
    let active: Bool
}

struct ForegroundCycle: Equatable {
    let ready: Bool
    let foregrounds: Int

    static func starts(from old: ScenePhase, to new: ScenePhase) -> Bool { old == .background && new == .active }
}
