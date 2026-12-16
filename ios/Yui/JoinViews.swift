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
    var handOver = false
    @State private var replacementCode: String?
    @State private var issuing = false

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                Text(handOver ? "管理を引き継ぐ" : "別の端末の家に参加する")
                    .font(.system(size: 22, weight: .semibold, design: .rounded))
                    .foregroundStyle(YuiTheme.fg)
                if !handOver && provider == nil {
                    Text("管理端末が、端末の追加に使っているアカウントを選びます。")
                        .font(.system(size: 13))
                        .foregroundStyle(YuiTheme.muted)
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
                if let request {
                    Text("管理端末で、設定の「別の端末を追加」を開いてQRコードを読み取ります。購入に使うカメラ付きスマートフォンがおすすめです。両方の端末を同じネットワーク（LAN）につないでください。")
                        .font(.system(size: 13)).foregroundStyle(YuiTheme.muted)
                    if let qr = qrImage(request.qr) {
                        qr.interpolation(.none).resizable().scaledToFit()
                            .frame(width: 240, height: 240)
                            .padding(10)
                            .background(.white, in: RoundedRectangle(cornerRadius: 12))
                            .accessibilityLabel(handOver ? "管理引き継ぎ用QRコード" : "参加用QRコード")
                    }
                    Text("カメラが使えないときは、コードを管理端末に貼り付けてください。")
                        .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                    copyableCode(request.qr, button: "参加コードをコピー")
                    if let replacementCode {
                        copyableCode(replacementCode, button: "予備の参加コードをコピー")
                    } else if request.code == nil {
                        Button("接続できないときの参加コードを作る（再ログイン）") { Task { await issue(request) } }
                            .disabled(issuing)
                            .font(.system(size: 14, weight: .semibold)).foregroundStyle(YuiTheme.accent)
                        if issuing { ProgressView().tint(YuiTheme.accent) }
                    }
                    ProgressView("読み取りを待っています").tint(YuiTheme.accent)
                } else if message == nil, provider != nil || handOver {
                    ProgressView("ログインを確認しています").tint(YuiTheme.accent)
                    Button("やめる") { if handOver { dismiss() } else { provider = nil } }
                        .font(.system(size: 14, weight: .semibold)).foregroundStyle(YuiTheme.accent)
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
        .task(id: provider) {
            if handOver {
                guard let kept = await Hosted.shared.form.keptSignIn() else {
                    message = "この端末のログインを確認できません。いったん閉じて、もう一度お試しください。"
                    return
                }
                await wait(kept.provider)
            } else if let provider {
                await wait(provider)
            }
        }
        .onChange(of: session.openedLink) { _, link in
            guard let link else { return }
            session.openedLink = nil
            Task { await take(link) }
        }
        .onDisappear { request?.close() }
    }

    private func copyableCode(_ code: String, button: String) -> some View {
        VStack(spacing: 8) {
            Text(code)
                .font(.system(size: 11, design: .monospaced)).foregroundStyle(YuiTheme.fg)
                .textSelection(.enabled)
                .padding(12).background(YuiTheme.surface, in: RoundedRectangle(cornerRadius: 14))
            Button(button) { UIPasteboard.general.string = code }
                .font(.system(size: 14, weight: .semibold)).foregroundStyle(YuiTheme.accent)
        }
    }

    /// The answering device may send the person back by a return link opened in this app; it gives the same outcome.
    private func take(_ link: String) async {
        do { await finish(try await Hosted.shared.form.take(link)) } catch { message = SessionStore.words(error) }
    }

    private func finish(_ outcome: LocalOutcome) async {
        if let add = outcome.add {
            if await session.joined(add) {
                dismiss()
            } else {
                message = session.error ?? "家に参加できませんでした"
            }
        } else {
            message = SessionStore.words(LoginBillingError(code: outcome.refused ?? "refused"))
        }
    }

    private func issue(_ request: LocalRequest) async {
        issuing = true
        defer { issuing = false }
        do {
            replacementCode = try await request.boundCode()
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
            replacementCode = made.code
            await finish(try await made.awaitOutcome())
        } catch {
            if case let failure as LoginBillingError = error, failure.code == "request_gone" { return }
            // A cancelled sheet goes back to the choice of the parent's vendor.
            if case let failure as LoginBillingError = error, failure.code == "signin_cancelled" {
                if handOver { dismiss() } else { self.provider = nil }
                return
            }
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
/// Mac Catalyst accepts pasted codes.
struct JoinAnswerView: View {
    var link: String?
    @Environment(\.dismiss) private var dismiss
    @StateObject private var asker = JoinAsker()
    @State private var text = ""
    @State private var message: String?
    @State private var returnLink: URL?
    @State private var busy = false
    @State private var ready = false

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                Text("別の端末を追加")
                    .font(.system(size: 22, weight: .semibold, design: .rounded))
                    .foregroundStyle(YuiTheme.fg)
                Text("追加する端末で「別の端末の家に参加する」を開き、出てきたQRを読み取ります。同じネットワーク（同じLAN）につないでおきます。")
                    .font(.system(size: 13)).foregroundStyle(YuiTheme.muted)
                if !ready {
                    Text("この家で初めて端末を追加します。端末の追加に使うアカウントを選んでください。")
                        .font(.system(size: 12)).foregroundStyle(YuiTheme.muted)
                    Button("Appleでログインして端末を追加") { Task { await bindParent("apple") } }
                        .disabled(busy)
                        .foregroundStyle(YuiTheme.accent)
                    Button("Googleでログインして端末を追加") { Task { await bindParent("google") } }
                        .disabled(busy)
                        .foregroundStyle(YuiTheme.accent)
                }
                if ready {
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
                }
                if busy { ProgressView().tint(YuiTheme.accent) }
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
            // Only a parent that already holds a sign-in goes straight on; the first sign-in is the person's choice (§11.12).
            if await Hosted.shared.form.keptSignIn() != nil { await bindParent(nil) }
            if let link {
                text = link
                if ready { await answer(link) }
            }
        }
        .alert(asker.role == .parent ? "この端末へ管理端末の役割を渡しますか？" : "この端末を同じ家に追加しますか？", isPresented: Binding(get: { asker.asking }, set: { _ in })) {
            Button(asker.role == .parent ? "管理端末の役割を渡す" : "追加する") { asker.answer(true) }
            Button("やめる", role: .cancel) { asker.answer(false) }
        } message: {
            Text(asker.role == .parent ? "相手の端末が、この家の管理端末になります。心当たりのない端末へは渡さないでください。" : "追加した端末は、この家を見たり操作したりできます。心当たりのない端末は追加しないでください。")
        }
    }

    private func bindParent(_ provider: String?) async {
        busy = true
        message = nil
        defer { busy = false }
        do {
            if let provider, await Hosted.shared.form.keptSignIn() == nil {
                try await Hosted.shared.form.signInLocal(provider)
            }
            ready = true
        } catch {
            message = SessionStore.words(error)
        }
    }

    private func answer(_ payload: String) async {
        guard !busy, ready else { return }
        guard isLibraryQR(payload) else {
            message = "読み取れない形式です。追加する端末に出ているQRか参加コードを使ってください"
            return
        }
        busy = true
        defer { busy = false }
        do {
            switch try await Hosted.shared.form.answer(qr: payload, confirm: { role in await asker.ask(role) }) {
            case .sent: message = asker.role == .parent ? "管理端末を引き継ぎました。この端末は追加端末になります。" : "追加しました。相手の端末で家が開きます"
            case .noPurchase:
                // A key-only reply can still contain a valid admission without a StoreKit proof.
                if URLComponents(string: payload)?.fragment?.hasPrefix("lbc1:") == true,
                   let link = try await Hosted.shared.form.answerReplacementCode(payload, confirm: { role in await asker.ask(role) }) {
                    message = "相手の端末へ戻って続けてください"
                    returnLink = URL(string: link)
                } else {
                    message = "相手の端末で家が開いたか確認してください。開かない場合は、相手の端末で予備の参加コードを発行して貼り付けてください。"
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
