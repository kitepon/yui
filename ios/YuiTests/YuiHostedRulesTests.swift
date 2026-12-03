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

    func testLoginAnnouncesFreeTrialAndPrices() {
        for part in ["1 か月無料", "月額 100 円", "年額 1,000 円", "いつでも解約"] { XCTAssertTrue(LoginNotice.freeTrial.contains(part)) }
    }

    func testPurchaseNoticeNamesThePrivacyReasonAndChildRegistration() {
        XCTAssertTrue(PurchaseNotice.text.contains("運営サーバーに個人を特定できる情報を、暗号化の有無にかかわらず一切持たないという個人情報保護の方針のため"))
        XCTAssertTrue(PurchaseNotice.text.contains("子の端末の登録を強くおすすめします"))
    }
}
