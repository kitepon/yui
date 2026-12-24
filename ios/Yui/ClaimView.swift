import AuthenticationServices
import SwiftUI

/// Offered once, right after "start here" and before the first home is made: move a legacy home into this entry (contract: claimLegacyHome).
struct ClaimView: View {
    @EnvironmentObject private var session: SessionStore
    @State private var email = ""
    @State private var password = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(L("claim.title"))
                    .font(.system(size: 26, weight: .semibold, design: .rounded))
                    .foregroundStyle(YuiTheme.fg)
                Text(L("claim.bodyApple"))
                    .font(.system(size: 13)).foregroundStyle(YuiTheme.muted)
                claimButton(L("claim.withApple")) { await session.claim(method: "apple", proof: .apple(anchor: { Hosted.anchor() })) }
                claimButton(L("claim.withGoogle")) {
                    await session.claim(method: "google", proof: .google(clientId: Hosted.googleClientId, anchor: { Hosted.anchor() }))
                }
                VStack(spacing: 12) {
                    TextField(L("login.email"), text: $email)
                        .textContentType(.username).keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                        .padding(14).background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 14))
                    SecureField(L("login.password"), text: $password)
                        .textContentType(.password)
                        .padding(14).background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 14))
                }
                claimButton(L("claim.withEmail")) {
                    _ = await session.claim(["method": "password", "email": email, "password": password])
                }
                .disabled(email.isEmpty || password.isEmpty)
                if let error = session.error {
                    Text(error).font(.system(size: 12)).foregroundStyle(YuiTheme.warning)
                }
                Button(L("claim.skip")) { Task { await session.finishClaiming() } }
                    .font(.system(size: 14, weight: .medium)).foregroundStyle(YuiTheme.muted)
                    .frame(maxWidth: .infinity, minHeight: 50)
            }
            .padding(26)
            .frame(maxWidth: 480)
            .frame(maxWidth: .infinity)
        }
        .background(YuiTheme.bg.ignoresSafeArea())
        .disabled(session.busy)
    }

    private func claimButton(_ title: String, action: @escaping () async -> Void) -> some View {
        Button { Task { await action() } } label: {
            Text(title)
                .font(.system(size: 15, weight: .semibold)).foregroundStyle(YuiTheme.bg)
                .frame(maxWidth: .infinity, minHeight: 52)
                .background(YuiTheme.accent, in: RoundedRectangle(cornerRadius: 15))
        }
    }
}
