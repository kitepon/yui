import AuthenticationServices
import Foundation
import LoginBilling
import UIKit

/// The library's objects for this app, built once: the device key, the keyholes client and the local form.
/// Function and data-flow diagram: ios/docs/apple-function-dataflow.md.
@MainActor
final class Hosted {
    static let shared = Hosted()
    static let appId = "dev.kitepon.yuihome"
    static let servicesId = "dev.kitepon.yuihome.web"
    static let googleWebClientId = "916284233737-d1526ubmm33ba181rsk68vk91jk3248c.apps.googleusercontent.com"
    static let googleClientId = "916284233737-09v748ukr3f48v56fgfqj8et7kgqt15d.apps.googleusercontent.com"
    /// Cross-OS join: the Services ID answers a browser/Android Apple request, both Google clients answer Android and iOS Google requests.
    static let audiences = [appId, servicesId, googleWebClientId, googleClientId]
    static let productIds = ["dev.kitepon.yuihome.subscription.monthly", "dev.kitepon.yuihome.subscription.annual"]

    /// The home server. Debug builds take `-yui-origin <url>` (staging over a loopback forward; the library allows cleartext only for 127.0.0.1/localhost).
    nonisolated static let origin: URL = {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        if let i = args.firstIndex(of: "-yui-origin"), i + 1 < args.count, let url = URL(string: args[i + 1]) { return url }
        #endif
        return URL(string: "https://yuihome.kitepon.dev")!
    }()

    let keys: DeviceKeys
    let client: KeyholeClient
    let form: LocalForm
    let appleRules: AppleRules

    private init() {
        let keys = DeviceKeys()
        // The constants are fixed in this file; a throw here is a typo in them, not a runtime state.
        let client = try! KeyholeClient(origin: Self.origin.appending(path: "api/"), appId: Self.appId, keys: keys)
        let apple = AppleRules(bundleIds: [Self.appId], products: Self.productIds)
        let rules = LocalRules(apple: apple, audiences: Self.audiences, googleClientId: Self.googleClientId, appId: Self.appId)
        let keyholes = try! LocalKeyholes(
            appId: Self.appId, keys: keys,
            leave: { try await client.leave() },
            admit: { add, consent in try await client.admit(add, consent) })
        self.keys = keys
        self.client = client
        self.appleRules = apple
        self.form = LocalForm(rules: rules, anchor: { Hosted.anchor() }, keyholes: keyholes)
    }

    static func anchor() -> ASPresentationAnchor {
        // The panel anchors to the topmost presented controller's window: on Mac Catalyst a panel anchored beneath our own sheet waits behind it.
        let key = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        var top = key?.rootViewController
        while let next = top?.presentedViewController { top = next }
        return top?.view.window ?? key ?? ASPresentationAnchor()
    }

    /// A device can hold a key before its first provider sign-in.
    var hasKey: Bool { (try? keys.publicKey()) != nil }

    /// The Login-Billing-Key value for one call of the product's own HTTP stack; nil without a key.
    func header(method: String, url: URL, body: Data) -> String? {
        client.header(method: method, url: url, body: body)
    }

    func useServerTime(_ nowMs: Int64) { client.useServerTime(nowMs) }
}
