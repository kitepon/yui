import XCTest
@testable import Yui

final class YuiLocaleTests: XCTestCase {
    func testResolution() {
        let cases: [([String], String)] = [
            (["ja-JP"], "ja"), (["de-AT"], "de"), (["th_TH"], "th"),
            (["zh-Hant-HK"], "zh-Hant"), (["zh-TW"], "zh-Hant"), (["zh-MO"], "zh-Hant"), (["zh-Hans-TW"], "zh-Hans"), (["zh-CN"], "zh-Hans"), (["zh"], "zh-Hans"),
            (["pt-PT"], "pt-PT"), (["pt"], "pt-BR"), (["pt-BR"], "pt-BR"),
            (["fr-CA"], "fr-CA"), (["fr-CH"], "fr"),
            (["es-MX"], "es-419"), (["es-US"], "es-419"), (["es-ES"], "es"), (["es"], "es"),
            (["no"], "nb"), (["nb-NO"], "nb"), (["EN-us"], "en"),
            (["ar", "he", "ko-KR"], "ko"), (["ar"], "en"), ([], "en"),
        ]
        for (tags, id) in cases { XCTAssertEqual(AppStrings.resolve(tags), id, "\(tags)") }
    }

    func testOverrideWinsOnlyWhenItNamesALocale() {
        XCTAssertEqual(AppStrings.resolve(["ja"], override: "ta"), "ta")
        XCTAssertEqual(AppStrings.resolve(["ja"], override: "zh_hant"), "zh-Hant")
        XCTAssertEqual(AppStrings.resolve(["ja"], override: "xx"), "ja")
        XCTAssertEqual(AppStrings.resolve(["ja"], override: ""), "ja")
    }

    func testPlaceholdersAreFilledOnce() {
        XCTAssertEqual(AppStrings.fill("{name}: {count}", ["name": "{count}", "count": "3"]), "{count}: 3")
        XCTAssertEqual(AppStrings.fill("{missing}", ["name": "a"]), "{missing}")
    }

    func testAllLocalesAreBundledWithTheSameKeysAndPlaceholders() {
        let english = AppStrings.load("en")
        XCTAssertFalse(english.isEmpty)
        XCTAssertEqual(AppStrings.localeIds.count, 43)
        func placeholders(_ text: String) -> Set<String> { Set(text.matches(of: #/\{\w+\}/#).map { String($0.0) }) }
        for id in AppStrings.localeIds {
            let words = AppStrings.load(id)
            XCTAssertEqual(Set(words.keys), Set(english.keys), id)
            for (key, text) in words { XCTAssertEqual(placeholders(text), placeholders(english[key] ?? ""), "\(id) \(key)") }
        }
    }

    /// The words iOS itself shows (home screen name, permission dialogs) equal the catalog in every language.
    func testSystemWordsInEveryLanguage() throws {
        let keys = ["CFBundleDisplayName": "app.displayName", "NSCameraUsageDescription": "ios.cameraUsage", "NSLocalNetworkUsageDescription": "ios.localNetworkUsage"]
        for id in AppStrings.localeIds {
            let path = try XCTUnwrap(Bundle.main.path(forResource: "InfoPlist", ofType: "strings", inDirectory: nil, forLocalization: id), id)
            let strings = try XCTUnwrap(NSDictionary(contentsOfFile: path) as? [String: String], id)
            let words = AppStrings.load(id)
            for (plist, key) in keys { XCTAssertEqual(strings[plist], words[key], "\(id) \(plist)") }
        }
    }

    /// A mistyped key would show itself on the screen.
    func testEveryKeyInTheSourcesExists() throws {
        let sources = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Yui")
        let files = try FileManager.default.contentsOfDirectory(at: sources, includingPropertiesForKeys: nil).filter { $0.pathExtension == "swift" }
        XCTAssertFalse(files.isEmpty)
        let english = AppStrings.load("en")
        let groups = Set(english.keys.compactMap { $0.split(separator: ".").first })
        for file in files {
            let source = try String(contentsOf: file, encoding: .utf8)
                .replacing(#/@AppStorage\("[^"]*"\)/#, with: "") // saved settings, not words
            for match in source.matches(of: #/"([a-z]\w*)((?:\.\w+)+)"/#) where groups.contains(match.1) {
                XCTAssertNotNil(english[String(match.1 + match.2)], "\(file.lastPathComponent): \(match.0)")
            }
        }
    }

    /// The server names sensor rows in Japanese; the screen shows the app's word, the device's own name stays.
    func testAnalysisLabels() throws {
        func shown(_ label: String) throws -> String {
            try JSONDecoder().decode(AnalysisSeries.self, from: Data(#"{"id":"a","deviceId":"d","metric":"m","label":"\#(label)","unit":"","points":[]}"#.utf8)).displayLabel
        }
        XCTAssertEqual(try shown("室温"), L("metric.roomTemp"))
        XCTAssertEqual(try shown("Desk 湿度"), "Desk " + L("metric.humidity"))
        XCTAssertEqual(try shown("Desk"), "Desk")
    }
}
