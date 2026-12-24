import SwiftUI

enum LoginNotice {
    static var subscriptionDisclosure: String { L("start.appleDisclosureSub") }
    static var dataLoss: String { L("start.appleDisclosurePrivacy") }
    static func price(introEligible: Bool, monthly: String) -> String {
        L(introEligible ? "start.applePriceTrial" : "start.applePriceRegular", ["price": monthly])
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

                Text(L("app.brandHeader"))
                    .font(.system(size: 11, weight: .bold, design: .rounded))
                    .tracking(3.5)
                    .foregroundStyle(YuiTheme.accent)
                    .padding(.top, 6)
                Text(L("start.headline"))
                    .font(.system(size: 32, weight: .semibold, design: .rounded))
                    .foregroundStyle(YuiTheme.fg)
                    .padding(.top, 12)
                Text(L("start.subtitle"))
                    .font(.system(size: 15))
                    .foregroundStyle(YuiTheme.muted)
                    .padding(.top, 6)

                Button {
                    Task { await session.startOrResume() }
                } label: {
                    VStack(spacing: 4) {
                        HStack {
                            if session.busy { ProgressView().tint(YuiTheme.bg) }
                            Label(L("start.beginOrResume"), systemImage: "house")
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

                Button(L("start.joinAnother")) { joining = true }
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

                Text(LoginNotice.subscriptionDisclosure)
                    .font(.footnote)
                    .foregroundStyle(YuiTheme.muted)
                    .padding(.top, 6)
                Text(LoginNotice.dataLoss)
                    .font(.footnote)
                    .foregroundStyle(YuiTheme.muted)
                    .padding(.top, 6)
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 12) { legalLinks }
                    VStack(alignment: .leading, spacing: 12) { legalLinks }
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

    @ViewBuilder private var legalLinks: some View {
        Link(L("start.terms"), destination: AppStrings.webURL("/terms")).lineLimit(1)
        Link(L("start.privacy"), destination: AppStrings.webURL("/privacy")).lineLimit(1)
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
