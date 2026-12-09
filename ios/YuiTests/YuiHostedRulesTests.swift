import XCTest
@testable import Yui

final class YuiHostedRulesTests: XCTestCase {
    func testAudiencesCoverCrossOsJoin() {
        XCTAssertEqual(Set(Hosted.audiences), [
            "dev.kitepon.yuihome", "dev.kitepon.yuihome.web",
            "916284233737-d1526ubmm33ba181rsk68vk91jk3248c.apps.googleusercontent.com",
            "916284233737-09v748ukr3f48v56fgfqj8et7kgqt15d.apps.googleusercontent.com",
        ])
    }

    func testStartScreenExplainsLossOfAllRegisteredDevices() {
        XCTAssertTrue(LoginNotice.dataLoss.contains("登録した端末をすべて失う"))
        XCTAssertTrue(LoginNotice.dataLoss.contains("家のデータは復元できません"))
    }
}
