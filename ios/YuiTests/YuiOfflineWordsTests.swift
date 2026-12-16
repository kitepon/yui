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
}
