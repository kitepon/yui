import CoreImage.CIFilterBuiltins
import LoginBilling
import SwiftUI

func qrImage(_ text: String) -> Image? {
    let filter = CIFilter.qrCodeGenerator()
    filter.message = Data(text.utf8)
    filter.correctionLevel = "M"
    guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
          let image = CIContext().createCGImage(output, from: output.extent) else { return nil }
    return Image(decorative: image, scale: 1)
}

/// The wanting device: shows a QR and a join code; a parent device of the entry reads it (contract data flow 2).
struct JoinWantView: View {
    @EnvironmentObject private var session: SessionStore
    @Environment(\.dismiss) private var dismiss
    @State private var request: LocalRequest?
    @State private var message: String?
    @State private var provider: String?
    @State private var handOver = false
    @State private var code: String?
    @State private var issuing = false

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                Text("別の端末の家に参加する")
                    .font(.system(size: 22, weight: .semibold, design: .rounded))
                    .foregroundStyle(YuiTheme.fg)
                if provider == nil {
                    Text("参加したい家の親の端末が使っているアカウントを選びます。iPhone・iPad・Macの親ならApple、Androidの親ならGoogleです。")
                        .font(.system(size: 13))
                        .foregroundStyle(YuiTheme.muted)
                    if session.phase == .choosing {
                        Toggle("親の役割を引き継ぐ（いまの親の端末が使えるとき）", isOn: $handOver)
                            .font(.system(size: 13)).foregroundStyle(YuiTheme.fg).tint(YuiTheme.accent)
                    }
                    AppleSignInButton { provider = "apple" }
                        .frame(maxWidth: .infinity).frame(height: 57)
                    Button { provider = "google" } label: {
                        Label("Googleで参加する", systemImage: "g.circle")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(YuiTheme.bg)
                            .frame(maxWidth: .infinity).frame(height: 57)
                            .background(YuiTheme.accent, in: RoundedRectangle(cornerRadius: 17))
                    }
                }
                if provider != nil {
                Text("すでに結を使っている親の端末（iPhone・iPad・Android）で、設定の「別の端末を追加」を開き、この画面のQRを読み取ってください。同じWi-Fiにつないでおきます。")
                    .font(.system(size: 13))
                    .foregroundStyle(YuiTheme.muted)
                }
                if let request {
                    if let qr = qrImage(request.qr) {
                        qr.interpolation(.none).resizable().scaledToFit()
                            .frame(width: 240, height: 240)
                            .padding(10)
                            .background(.white, in: RoundedRectangle(cornerRadius: 12))
                            .accessibilityLabel("参加用のQRコード")
                    }
                    Text("カメラで読めない場合は、参加コードを親の端末へ貼り付けます")
                        .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                    if let code {
                        Text(code)
                            .font(.system(size: 11, design: .monospaced)).foregroundStyle(YuiTheme.fg)
                            .textSelection(.enabled)
                            .padding(12).background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 14))
                        Button("参加コードをコピー") { UIPasteboard.general.string = code }
                            .font(.system(size: 14, weight: .semibold)).foregroundStyle(YuiTheme.accent)
                    } else {
                        // A keyed request's code needs one more sign-in (SEC-116), so it is issued on request.
                        Button("参加コードを表示（もう一度サインインします）") { Task { await issue(request) } }
                            .disabled(issuing)
                            .font(.system(size: 14, weight: .semibold)).foregroundStyle(YuiTheme.accent)
                    }
                    ProgressView("読み取りを待っています").tint(YuiTheme.accent)
                } else if message == nil {
                    ProgressView().tint(YuiTheme.accent)
                }
                if let message {
                    Text(message).font(.system(size: 13)).foregroundStyle(YuiTheme.warning)
                }
                Button("閉じる") { dismiss() }
                    .font(.system(size: 14, weight: .medium)).foregroundStyle(YuiTheme.muted)
            }
            .padding(26)
            .frame(maxWidth: 480)
            .frame(maxWidth: .infinity)
        }
        .background(YuiTheme.bg.ignoresSafeArea())
        .task(id: provider) { if let provider { await wait(provider) } }
        .onChange(of: session.openedLink) { _, link in
            guard let link else { return }
            session.openedLink = nil
            Task { await take(link) }
        }
        .onDisappear { request?.close() }
    }

    /// The answering device may send the person back by a return link opened in this app; it gives the same outcome.
    private func take(_ link: String) async {
        do { await finish(try await Hosted.shared.form.take(link)) } catch { message = SessionStore.words(error) }
    }

    private func finish(_ outcome: LocalOutcome) async {
        if let add = outcome.add {
            dismiss()
            await session.joined(add)
        } else {
            message = SessionStore.words(LoginBillingError(code: outcome.refused ?? "refused"))
        }
    }

    private func issue(_ request: LocalRequest) async {
        issuing = true
        defer { issuing = false }
        do {
            code = try await request.boundCode()
            message = nil
        } catch {
            if case let failure as LoginBillingError = error, failure.code == "signin_cancelled" || failure.code == "request_gone" { return }
            message = SessionStore.words(error)
        }
    }

    private func wait(_ provider: String) async {
        do {
            let made = try await Hosted.shared.form.makeRequest(provider: provider, handOver: handOver)
            request = made
            code = made.code
            await finish(try await made.awaitOutcome())
        } catch {
            if case let failure as LoginBillingError = error, failure.code == "request_gone" { return }
            // A cancelled sheet goes back to the choice of the parent's vendor.
            if case let failure as LoginBillingError = error, failure.code == "signin_cancelled" { self.provider = nil; return }
            message = SessionStore.words(error)
            self.provider = nil
        }
    }
}

@MainActor
final class JoinAsker: ObservableObject {
    @Published var asking = false
    @Published var role: KeyholeRole?
    private var continuation: CheckedContinuation<Bool, Never>?

    func ask(_ role: KeyholeRole?) async -> Bool {
        self.role = role
        asking = true
        return await withCheckedContinuation { continuation = $0 }
    }

    func answer(_ yes: Bool) {
        asking = false
        continuation?.resume(returning: yes)
        continuation = nil
    }
}

/// The answering device (iPhone, iPad): reads a QR or a pasted join link and, after the person confirms, admits the other device.
/// A Mac has no camera scanner and never answers (library rule), so it does not offer this screen.
struct JoinAnswerView: View {
    var link: String?
    @Environment(\.dismiss) private var dismiss
    @StateObject private var asker = JoinAsker()
    @State private var text = ""
    @State private var message: String?
    @State private var returnLink: URL?
    @State private var busy = false

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                Text("別の端末を追加")
                    .font(.system(size: 22, weight: .semibold, design: .rounded))
                    .foregroundStyle(YuiTheme.fg)
                Text("追加する端末で「別の端末の家に参加する」を開き、出てきたQRを読み取ります。同じWi-Fiにつないでおきます。")
                    .font(.system(size: 13)).foregroundStyle(YuiTheme.muted)
                #if os(iOS) && !targetEnvironment(macCatalyst)
                if QRScannerView.isAvailable {
                    QRScannerView { payload in Task { await answer(payload) } }
                        .frame(height: 300)
                        .clipShape(RoundedRectangle(cornerRadius: 16))
                }
                #endif
                TextField("参加コードを貼り付け", text: $text)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .padding(14).background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 14))
                Button("このコードで追加") { Task { await answer(text) } }
                    .disabled(busy || text.isEmpty)
                    .font(.system(size: 14, weight: .semibold)).foregroundStyle(YuiTheme.accent)
                if let message { Text(message).font(.system(size: 13)).foregroundStyle(YuiTheme.mint) }
                if let returnLink {
                    Link("相手の端末を開く", destination: returnLink).font(.system(size: 14, weight: .semibold))
                }
                Button("閉じる") { dismiss() }
                    .font(.system(size: 14, weight: .medium)).foregroundStyle(YuiTheme.muted)
            }
            .padding(26)
            .frame(maxWidth: 480)
            .frame(maxWidth: .infinity)
        }
        .background(YuiTheme.bg.ignoresSafeArea())
        .task {
            guard let link else { return }
            text = link
            await answer(link)
        }
        .alert(asker.role == .parent ? "この端末へ親の役割を渡しますか？" : "この端末を同じ家に追加しますか？", isPresented: Binding(get: { asker.asking }, set: { _ in })) {
            Button("追加する") { asker.answer(true) }
            Button("やめる", role: .cancel) { asker.answer(false) }
        } message: {
            Text(asker.role == .parent ? "相手の端末が、この家の親になります。心当たりのない端末へは渡さないでください。" : "追加した端末は、この家を見たり操作したりできます。心当たりのない端末は追加しないでください。")
        }
    }

    private func answer(_ payload: String) async {
        guard isLibraryQR(payload) else {
            message = "読み取れない形式です。追加する端末に出ているQRか参加コードを使ってください"
            return
        }
        busy = true
        defer { busy = false }
        do {
            switch try await Hosted.shared.form.answer(qr: payload, confirm: { role in await asker.ask(role) }) {
            case .sent: message = "追加しました。相手の端末で家が開きます"
            case .noPurchase:
                // 1.65: a recovered parent without the store purchase answers a replacement code key-only.
                if let link = try await Hosted.shared.form.answerReplacementCode(payload, confirm: { role in await asker.ask(role) }) {
                    message = "相手の端末へ戻って続けてください"
                    returnLink = URL(string: link)
                } else {
                    message = "この端末では契約を確認できません。契約してからもう一度お試しください"
                }
            case .declined: message = "追加をやめました"
            case .returnLink(let link, let cause):
                message = cause.flatMap(LocalWords.ja) ?? "相手の端末へ戻って続けてください"
                returnLink = URL(string: link)
            }
        } catch {
            message = SessionStore.words(error)
        }
    }
}
