import Combine
import Foundation
import XCTest
@testable import Yui

@MainActor
final class YuiHomeRefreshTests: XCTestCase {
    override func setUp() {
        super.setUp()
        URLProtocol.registerClass(HomeRefreshProtocol.self)
        HomeRefreshProtocol.pending = nil
        HomeRefreshProtocol.delay = false
        HomeRefreshProtocol.requests = 0
        HomeRefreshProtocol.started = expectation(description: "家のGETを受信")
    }

    override func tearDown() {
        URLProtocol.unregisterClass(HomeRefreshProtocol.self)
        HomeRefreshProtocol.pending = nil
        super.tearDown()
    }

    func test遅れた読取は完了したOFFを上書きしない() async throws {
        let session = SessionStore()
        session.phase = .ready
        session.home = try HomeRefreshProtocol.snapshot(on: true)
        HomeRefreshProtocol.delay = true
        let refresh = Task { await session.refreshHomeIfIdle() }
        await fulfillment(of: [HomeRefreshProtocol.started], timeout: 2)
        XCTAssertNotNil(HomeRefreshProtocol.pending)
        await session.control(try XCTUnwrap(session.home?.devices.first), patch: ["on": false])
        HomeRefreshProtocol.pending?.complete(on: true)
        await refresh.value
        XCTAssertEqual(session.home?.devices.first?.on, false)
        XCTAssertFalse(session.busy)
    }

    func test自動更新を取消した後は読取結果を適用しない() async throws {
        let session = SessionStore()
        session.phase = .ready
        session.home = try HomeRefreshProtocol.snapshot(on: false)
        HomeRefreshProtocol.delay = true
        let refresh = Task { await session.refreshHomeIfIdle() }
        await fulfillment(of: [HomeRefreshProtocol.started], timeout: 2)
        XCTAssertNotNil(HomeRefreshProtocol.pending)
        refresh.cancel()
        HomeRefreshProtocol.pending?.complete(on: true)
        await refresh.value
        XCTAssertEqual(session.home?.devices.first?.on, false)
        XCTAssertNil(session.homeRefreshError)
    }

    func test自動更新は操作ボタンを止めず取消で終了する() async throws {
        let session = SessionStore()
        session.phase = .ready
        session.home = try HomeRefreshProtocol.snapshot(on: false)
        let refresh = Task { await session.refreshWhileActive() }
        await fulfillment(of: [HomeRefreshProtocol.started], timeout: 2)
        XCTAssertGreaterThan(HomeRefreshProtocol.requests, 0)
        XCTAssertFalse(session.busy)
        refresh.cancel()
        await refresh.value
        XCTAssertNil(session.homeRefreshError)
    }
}

@MainActor
final class YuiConnectionSyncTests: XCTestCase {
    override func setUp() {
        super.setUp()
        URLProtocol.registerClass(ConnectionSyncProtocol.self)
        ConnectionSyncProtocol.pending = nil
        ConnectionSyncProtocol.statusCode = 200
    }

    override func tearDown() {
        URLProtocol.unregisterClass(ConnectionSyncProtocol.self)
        ConnectionSyncProtocol.pending = nil
        super.tearDown()
    }

    func test全サービスが同期中から完了へ変わる() async throws {
        let session = SessionStore()
        session.phase = .ready
        for brand in ["nature", "switchbot", "smartlife", "daikin", "odelec"] {
            ConnectionSyncProtocol.started = expectation(description: "同期POSTを受信")
            let task = Task { await session.sync(brand) }
            await fulfillment(of: [ConnectionSyncProtocol.started], timeout: 2)
            XCTAssertEqual(session.syncPhases[brand], .syncing)
            XCTAssertTrue(session.busy)
            try XCTUnwrap(ConnectionSyncProtocol.pending).complete()
            await task.value
            XCTAssertEqual(session.syncPhases[brand], .completed)
            XCTAssertFalse(session.busy)
        }
    }

    func test失敗は完了と表示せずそのサービスに残す() async throws {
        let session = SessionStore()
        session.phase = .ready
        ConnectionSyncProtocol.statusCode = 400
        ConnectionSyncProtocol.started = expectation(description: "同期POSTを受信")
        let task = Task { await session.sync("switchbot") }
        await fulfillment(of: [ConnectionSyncProtocol.started], timeout: 2)
        try XCTUnwrap(ConnectionSyncProtocol.pending).complete()
        await task.value
        XCTAssertEqual(session.syncPhases["switchbot"], .failed("同期に失敗しました"))
        XCTAssertFalse(session.busy)
    }
}

private final class ConnectionSyncProtocol: URLProtocol {
    static var pending: ConnectionSyncProtocol?
    static var started: XCTestExpectation!
    static var statusCode = 200

    override class func canInit(with request: URLRequest) -> Bool {
        request.url?.path == "/api/home" && request.httpMethod == "POST"
    }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() { Self.pending = self; Self.started.fulfill() }
    override func stopLoading() {}
    func complete() {
        let data = Data((Self.statusCode == 200 ? "{\"devices\":[],\"scenes\":[]}" : "{\"error\":\"同期に失敗しました\"}").utf8)
        let response = HTTPURLResponse(url: request.url!, statusCode: Self.statusCode, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data)
        client?.urlProtocolDidFinishLoading(self)
    }
}

final class YuiDeviceStatusTests: XCTestCase {
    func test未受信の照明を消灯と表示しない() throws {
        let data = Data("""
        {"id":"odelec:020000000001","name":"照明","room":"部屋","connector":"odelec","kind":"light","source":"live","online":true,"extra":"状態未取得"}
        """.utf8)
        var device = try JSONDecoder().decode(Device.self, from: data)
        XCTAssertNil(device.on)
        XCTAssertEqual(device.status, "状態未取得")
        device.on = true
        XCTAssertEqual(device.status, "状態未取得")
        device.extra = nil
        device.on = false
        XCTAssertEqual(device.status, "消灯")
    }
}

private final class HomeRefreshProtocol: URLProtocol {
    static var pending: HomeRefreshProtocol?
    static var delay = false
    static var requests = 0
    static var started: XCTestExpectation!

    static func data(on: Bool) throws -> Data {
        try JSONSerialization.data(withJSONObject: [
            "devices": [["id": "plug", "name": "テレビ", "room": "部屋", "brand": "smartlife", "kind": "plug", "source": "live", "nativeId": "plug", "connector": "smartlife", "online": true, "on": on]],
            "scenes": [], "refreshSeconds": 2
        ])
    }

    static func snapshot(on: Bool) throws -> HomeSnapshot {
        try JSONDecoder().decode(HomeSnapshot.self, from: data(on: on))
    }

    override class func canInit(with request: URLRequest) -> Bool { request.url?.path == "/api/home" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        if request.httpMethod == "GET" {
            Self.requests += 1
            if Self.delay { Self.pending = self; Self.started.fulfill(); return }
            Self.started.fulfill()
            complete(on: true)
        } else {
            complete(on: false)
        }
    }

    func complete(on: Bool) {
        do {
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: try Self.data(on: on))
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }

    override func stopLoading() {}
}

@MainActor
final class YuiPerformanceTests: XCTestCase {
    override func setUp() {
        super.setUp()
        URLProtocol.registerClass(PerfProtocol.self)
        PerfProtocol.reset()
        UserDefaults.standard.removeObject(forKey: "yui.planCheckedAt")
    }

    override func tearDown() {
        URLProtocol.unregisterClass(PerfProtocol.self)
        PerfProtocol.reset()
        super.tearDown()
    }

    private func readySession() -> SessionStore {
        let session = SessionStore()
        session.phase = .ready
        return session
    }

    // F15: entering the home does not wait for the paid-date report or the products under busy.
    func test家に入る処理は契約日の報告を待たない() async {
        let session = SessionStore()
        session.phase = .claiming
        await session.finishClaiming()
        XCTAssertEqual(session.phase, .ready)
        XCTAssertNil(session.planCheckedAt)
        XCTAssertFalse(session.busy)
        XCTAssertEqual(PerfProtocol.paths, ["/api/home"])
    }

    // F15: only a return from the background restarts the foreground cycle.
    func test前面への復帰だけが報告の周期を始める() {
        XCTAssertTrue(ForegroundCycle.starts(from: .background, to: .active))
        XCTAssertFalse(ForegroundCycle.starts(from: .inactive, to: .active))
        XCTAssertFalse(ForegroundCycle.starts(from: .active, to: .inactive))
    }

    // F5: a 304 to the stored ETag leaves the shown home untouched.
    func test変わらないETagは家を上書きしない() async {
        PerfProtocol.etag = "W/\"h1\""
        let session = readySession()
        var writes = 0
        let watch = session.$home.dropFirst().sink { _ in writes += 1 }
        await session.refreshHomeIfIdle()
        XCTAssertEqual(writes, 1)
        await session.refreshHomeIfIdle()
        XCTAssertEqual(PerfProtocol.ifNoneMatch.last, "W/\"h1\"")
        XCTAssertEqual(PerfProtocol.notModified, 1)
        XCTAssertEqual(writes, 1)
        XCTAssertNil(session.homeRefreshError)
        watch.cancel()
    }

    // F5: without an ETag, the same bytes leave the shown home untouched.
    func test同じ中身の応答は家を上書きしない() async {
        let session = readySession()
        var writes = 0
        let watch = session.$home.dropFirst().sink { _ in writes += 1 }
        await session.refreshHomeIfIdle()
        await session.refreshHomeIfIdle()
        XCTAssertEqual(PerfProtocol.paths, ["/api/home", "/api/home"])
        XCTAssertEqual(writes, 1)
        watch.cancel()
    }

    // F5: an action that writes home drops the stored tag, so the next poll fetches in full.
    func test操作の後は保存したETagを使わない() async throws {
        PerfProtocol.etag = "W/\"h1\""
        let session = readySession()
        await session.refreshHomeIfIdle()
        await session.control(try XCTUnwrap(session.home?.devices.first), patch: ["on": false])
        await session.refreshHomeIfIdle()
        XCTAssertEqual(PerfProtocol.ifNoneMatch, [nil, nil])
    }

    // F18: the same range within 60 s is served from the cache; a forced refresh reads again.
    func test分析は60秒以内なら読み直さない() async {
        let session = readySession()
        await session.loadAnalysis(days: 1)
        XCTAssertNotNil(session.analysis)
        await session.loadAnalysis(days: 1)
        XCTAssertEqual(PerfProtocol.analysisRequests, 1)
        await session.loadAnalysis(days: 1, force: true)
        XCTAssertEqual(PerfProtocol.analysisRequests, 2)
        XCTAssertFalse(session.analysisLoading)
    }

    // F18: switching range keeps the previous record shown while the new one loads.
    func test範囲を変えても前の記録を消さない() async {
        let session = readySession()
        await session.loadAnalysis(days: 1)
        PerfProtocol.holdAnalysis = true
        PerfProtocol.analysisStarted = expectation(description: "分析のGET")
        let next = Task { await session.loadAnalysis(days: 7) }
        await fulfillment(of: [PerfProtocol.analysisStarted!], timeout: 2)
        XCTAssertNotNil(session.analysis)
        XCTAssertTrue(session.analysisLoading)
        PerfProtocol.held.removeFirst().completeAnalysis()
        await next.value
        XCTAssertFalse(session.analysisLoading)
    }

    // F29: a cancelled read shows no error and an older cancelled read does not stop the newer spinner.
    func test取り消した分析の読込はエラーを出さず新しい読込の表示を止めない() async {
        let session = readySession()
        PerfProtocol.holdAnalysis = true
        PerfProtocol.analysisStarted = expectation(description: "古い分析のGET")
        let older = Task { await session.loadAnalysis(days: 1) }
        await fulfillment(of: [PerfProtocol.analysisStarted!], timeout: 2)
        PerfProtocol.analysisStarted = expectation(description: "新しい分析のGET")
        let newer = Task { await session.loadAnalysis(days: 7) }
        await fulfillment(of: [PerfProtocol.analysisStarted!], timeout: 2)
        let newerRead = PerfProtocol.held[1]
        older.cancel()
        await older.value
        XCTAssertNil(session.analysisError)
        XCTAssertTrue(session.analysisLoading)
        newerRead.completeAnalysis()
        await newer.value
        XCTAssertFalse(session.analysisLoading)
        XCTAssertNil(session.analysisError)
        XCTAssertNotNil(session.analysis)
    }
}

private final class PerfProtocol: URLProtocol {
    static var paths: [String] = []
    static var ifNoneMatch: [String?] = []
    static var etag: String?
    static var notModified = 0
    static var analysisRequests = 0
    static var holdAnalysis = false
    static var held: [PerfProtocol] = []
    static var analysisStarted: XCTestExpectation?

    static func reset() {
        paths = []; ifNoneMatch = []; etag = nil; notModified = 0
        analysisRequests = 0; holdAnalysis = false; held = []; analysisStarted = nil
    }

    override class func canInit(with request: URLRequest) -> Bool {
        ["/api/home", "/api/analysis"].contains(request.url?.path ?? "")
    }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        if request.url?.path == "/api/analysis" {
            Self.analysisRequests += 1
            if Self.holdAnalysis { Self.held.append(self); Self.analysisStarted?.fulfill(); return }
            completeAnalysis()
            return
        }
        Self.paths.append("/api/home")
        if request.httpMethod == "GET" {
            let sent = request.value(forHTTPHeaderField: "If-None-Match")
            Self.ifNoneMatch.append(sent)
            if let sent, sent == Self.etag {
                Self.notModified += 1
                respond(304, Data())
                return
            }
        }
        respond(200, Data(#"{"devices":[{"id":"plug","name":"テレビ","room":"部屋","kind":"plug","source":"live","connector":"smartlife","online":true,"on":true}],"scenes":[],"refreshSeconds":2}"#.utf8))
    }

    func completeAnalysis() {
        respond(200, Data(#"{"from":"2026-12-17T00:00:00Z","to":"2026-12-18T00:00:00Z","series":[],"automations":[],"devices":[],"events":[]}"#.utf8))
    }

    private func respond(_ code: Int, _ data: Data) {
        var fields = ["Content-Type": "application/json"]
        if let etag = Self.etag { fields["ETag"] = etag }
        let response = HTTPURLResponse(url: request.url!, statusCode: code, httpVersion: nil, headerFields: fields)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {
        if let index = Self.held.firstIndex(where: { $0 === self }) { Self.held.remove(at: index) }
    }
}
