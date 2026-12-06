import SwiftUI

/// Shown on layer 1 (Contract 1.68 addendum): the App Store free trial, announced before sign-in.
enum LoginNotice {
    static let freeTrial = "初回 1 か月無料（無料期間のあとは月額 100 円 / 年額 1,000 円。App Store でいつでも解約できます）"
}

/// Sign in with Apple, then (when the server knows no key of this device) start a new entry or join one.
struct LoginView: View {
    @EnvironmentObject private var session: SessionStore
    @State private var joining = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                artwork
                    .frame(maxWidth: .infinity)
                    .frame(height: 236)

                Text("結  /  YUI")
                    .font(.system(size: 11, weight: .bold, design: .rounded))
                    .tracking(3.5)
                    .foregroundStyle(YuiTheme.accent)
                    .padding(.top, 6)
                Text("家に、ただいま。")
                    .font(.system(size: 32, weight: .semibold, design: .rounded))
                    .foregroundStyle(YuiTheme.fg)
                    .padding(.top, 12)

                Text("はじめての方は、Appleでログインして始めます。以前の結のアカウントがある方も、まずここから入って引き継ぎます。")
                    .font(.system(size: 14))
                    .foregroundStyle(YuiTheme.muted)
                    .padding(.top, 7)
                Text(LoginNotice.freeTrial)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(YuiTheme.mint)
                    .padding(.top, 14)
                    .accessibilityIdentifier("free-trial-banner")
                AppleSignInButton {
                    Task { await session.signInWithApple() }
                }
                .frame(maxWidth: .infinity)
                .frame(height: 57)
                .disabled(session.busy)
                .padding(.top, 14)
                Text("すでに結を使っている方（Androidの方を含む）は、ここでは新しく始めず、下のボタンからお使いの家に参加してください。")
                    .font(.system(size: 13))
                    .foregroundStyle(YuiTheme.muted)
                    .padding(.top, 22)
                Button("別の端末から参加する") { joining = true }
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(YuiTheme.accent)
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .padding(.top, 4)
                    .disabled(session.busy)

                if let error = session.error {
                    Text(error)
                        .font(.system(size: 12))
                        .foregroundStyle(YuiTheme.warning)
                        .padding(.top, 12)
                }
            }
            .padding(.horizontal, 26)
            .padding(.bottom, 28)
            .frame(maxWidth: 480)
            .frame(maxWidth: .infinity)
        }
        .background(YuiTheme.bg.ignoresSafeArea())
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
                .frame(width: 210, height: 210)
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
