import SwiftUI

enum LoginNotice {
    static let dataLoss = "運営サーバーは個人を特定できる情報を一切持ちません。登録端末をすべて失うと、家のデータは復元できません。"
}

struct LoginView: View {
    @EnvironmentObject private var session: SessionStore
    @State private var joining = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                artwork
                    .frame(maxWidth: .infinity)
                    .frame(height: 184)

                Text("結  /  YUI")
                    .font(.system(size: 11, weight: .bold, design: .rounded))
                    .tracking(3.5)
                    .foregroundStyle(YuiTheme.accent)
                    .padding(.top, 6)
                Text("家に、ただいま。")
                    .font(.system(size: 32, weight: .semibold, design: .rounded))
                    .foregroundStyle(YuiTheme.fg)
                    .padding(.top, 12)

                Button {
                    Task { await session.startOrResume() }
                } label: {
                    VStack(spacing: 4) {
                        HStack {
                            if session.busy { ProgressView().tint(YuiTheme.bg) }
                            Label("この端末で始める・再開", systemImage: "house")
                        }
                        .font(.system(size: 16, weight: .semibold))
                        if let error = session.error {
                            Text(error).font(.footnote)
                        }
                    }
                    .frame(maxWidth: .infinity, minHeight: 54)
                    .padding(.horizontal, 12)
                    .foregroundStyle(YuiTheme.bg)
                    .background(YuiTheme.accent, in: RoundedRectangle(cornerRadius: 16))
                }
                .disabled(session.busy)
                .padding(.top, 18)
                if let monthly = session.products.first(where: { $0.id == Hosted.productIds[0] }) {
                    Text(session.introEligible ? "初回1か月無料。その後は月額 \(monthly.displayPrice)" : "月額 \(monthly.displayPrice)")
                        .font(.footnote)
                        .foregroundStyle(YuiTheme.muted)
                        .padding(.top, 4)
                }

                Button("別の端末から参加する") { joining = true }
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(YuiTheme.accent)
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .disabled(session.busy)

                if let storeError = session.accountError {
                    Text(storeError).font(.footnote).foregroundStyle(YuiTheme.warning)
                }
                Text(LoginNotice.dataLoss)
                    .font(.footnote)
                    .foregroundStyle(YuiTheme.muted)
                HStack(spacing: 12) {
                    Link("利用規約", destination: URL(string: "https://yuihome.kitepon.dev/terms")!)
                    Link("プライバシーポリシー", destination: URL(string: "https://yuihome.kitepon.dev/privacy")!)
                }
                .font(.footnote)
                .tint(YuiTheme.accent)
            }
            .padding(.horizontal, 26)
            .padding(.bottom, 28)
            .frame(maxWidth: 480)
            .frame(maxWidth: .infinity)
        }
        .background(YuiTheme.bg.ignoresSafeArea())
        .task { await session.loadProducts() }
        .sheet(isPresented: $joining) {
            JoinWantView().environmentObject(session)
        }
    }

    private var artwork: some View {
        ZStack {
            Circle()
                .fill(YuiTheme.accent.opacity(0.28))
                .frame(width: 150, height: 150)
                .blur(radius: 45)
            Circle()
                .strokeBorder(YuiTheme.accent.opacity(0.17), lineWidth: 1)
                .frame(width: 174, height: 174)
            Circle()
                .strokeBorder(YuiTheme.accent.opacity(0.26), lineWidth: 1)
                .frame(width: 155, height: 155)
            Circle()
                .fill(LinearGradient(colors: [YuiTheme.heroTop, YuiTheme.surface], startPoint: .topLeading, endPoint: .bottomTrailing))
                .frame(width: 112, height: 112)
                .overlay {
                    Image(systemName: "house.fill")
                        .font(.system(size: 39, weight: .ultraLight))
                        .foregroundStyle(YuiTheme.accent)
                }
        }
        .accessibilityHidden(true)
    }

}
