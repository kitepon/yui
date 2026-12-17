import SwiftUI

enum LoginNotice {
    static let subscriptionDisclosure = "購読で家の家電操作・自動化・複数端末同期を利用できます。期間終了の24時間前までに App Store のアカウント設定で解約しない限り自動更新されます。"
    static let dataLoss = "運営サーバーに個人を特定できる情報は保存しません。登録端末をすべて失うと家のデータは復元できません（購読は App Store で管理・復元できます）。"
    static func price(introEligible: Bool, monthly: String) -> String {
        introEligible ? "初回1か月無料・その後は月額 \(monthly)（自動更新）／年額プランは設定から選択可"
                      : "月額 \(monthly)（1か月ごとに自動更新）／年額プランは設定から選択可"
    }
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
                Text("家の照明やエアコンをまとめて操作")
                    .font(.system(size: 15))
                    .foregroundStyle(YuiTheme.muted)
                    .padding(.top, 6)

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

                Button("別の端末から参加する") { joining = true }
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(YuiTheme.accent)
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(YuiTheme.accent, lineWidth: 1) }
                    .disabled(session.busy)
                    .padding(.top, 10)
                if let monthly = session.products.first(where: { $0.id == Hosted.productIds[0] }) {
                    Text(LoginNotice.price(introEligible: session.introEligible, monthly: monthly.displayPrice))
                        .font(.footnote)
                        .foregroundStyle(YuiTheme.muted)
                        .padding(.top, 10)
                }

                if let storeError = session.accountError {
                    Text(storeError).font(.footnote).foregroundStyle(YuiTheme.warning)
                }
                Text(LoginNotice.subscriptionDisclosure)
                    .font(.footnote)
                    .foregroundStyle(YuiTheme.muted)
                    .padding(.top, 6)
                Text(LoginNotice.dataLoss)
                    .font(.footnote)
                    .foregroundStyle(YuiTheme.muted)
                    .padding(.top, 6)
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
            Image("Lantern")
                .resizable()
                .scaledToFill()
                .frame(width: 112, height: 112)
                .clipShape(Circle())
        }
        .accessibilityHidden(true)
    }

}
