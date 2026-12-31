import XCTest
import LoginBilling
@testable import Yui

@MainActor
final class YuiOfflineWordsTests: XCTestCase {
    func testNetworkFailuresShowTheOfflineWordsNeverARawCode() {
        XCTAssertEqual(SessionStore.words(URLError(.notConnectedToInternet)), SessionStore.offlineWords)
        XCTAssertEqual(SessionStore.words(URLError(.timedOut)), SessionStore.offlineWords)
        XCTAssertEqual(SessionStore.words(LoginBillingError(code: "network")), SessionStore.offlineWords)
        XCTAssertFalse(SessionStore.words(LoginBillingError(code: "network")).contains("network"))
    }

    func testRefusedJoinsSayWhatToDoNext() {
        XCTAssertEqual(SessionStore.words(LoginBillingError(code: "other_account")), L("join.errOtherAccount"))
        XCTAssertEqual(SessionStore.words(LoginBillingError(code: "signer_not_parent")), L("join.errNotAdmin"))
    }

    /// F8: an unmapped code or a foreign error never reaches the screen raw.
    func testUnmappedErrorsUseFallbackWords() {
        XCTAssertEqual(SessionStore.words(LoginBillingError(code: "zz_unknown_code")), SessionStore.fallbackWords)
        XCTAssertEqual(SessionStore.words(NSError(domain: "x", code: 7)), SessionStore.fallbackWords)
        XCTAssertFalse(SessionStore.words(LoginBillingError(code: "zz_unknown_code")).contains("zz_"))
    }

    /// F3: Poli's canonical Layer-1 price lines.
    func testLayerOnePriceLines() {
        XCTAssertEqual(LoginNotice.price(introEligible: true, monthly: "¥100"), "初回1か月無料・その後は月額 ¥100（自動更新）／年額プランは「接続」から選択可")
        XCTAssertEqual(LoginNotice.price(introEligible: false, monthly: "¥100"), "月額 ¥100（1か月ごとに自動更新）／年額プランは「接続」から選択可")
    }
}
