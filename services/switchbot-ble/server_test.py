#!/usr/bin/env python3
"""Bluetooth 押し口のイベントループを使い回すこと。"""

from __future__ import annotations

import asyncio
import inspect
import json
import os
import socket
import stat
import tempfile
import threading
import types
import unittest
from http.client import HTTPConnection
from unittest.mock import patch

import server


class ErrorTextTest(unittest.TestCase):
    def test_empty_eof_uses_type_name(self) -> None:
        self.assertEqual(server.error_text(EOFError()), "EOFError")

    def test_keeps_message(self) -> None:
        self.assertEqual(server.error_text(RuntimeError("ボットが応答しませんでした")), "ボットが応答しませんでした")


class NormalizeMacTest(unittest.TestCase):
    def test_colon_and_bare(self) -> None:
        self.assertEqual(server.normalize_mac("d382f7434eb5"), "D3:82:F7:43:4E:B5")
        self.assertEqual(server.normalize_mac("D3:82:F7:43:4E:B5"), "D3:82:F7:43:4E:B5")

    def test_rejects_short(self) -> None:
        with self.assertRaises(ValueError):
            server.normalize_mac("abc")


class BleLoopTest(unittest.TestCase):
    def setUp(self) -> None:
        self.loop = server.BleLoop()
        self.loop.start()

    def tearDown(self) -> None:
        self.loop.stop()

    def test_reuses_the_same_running_loop(self) -> None:
        seen: list[int] = []

        async def record() -> None:
            seen.append(id(asyncio.get_running_loop()))

        self.loop.run(record())
        self.loop.run(record())
        self.assertEqual(len(seen), 2)
        self.assertEqual(seen[0], seen[1])
        self.assertEqual(seen[0], id(self.loop.loop))

    def test_propagates_coroutine_error(self) -> None:
        async def boom() -> None:
            raise RuntimeError("ボットが応答しませんでした")

        with self.assertRaisesRegex(RuntimeError, "応答しませんでした"):
            self.loop.run(boom())

    def test_does_not_call_asyncio_run(self) -> None:
        async def noop() -> None:
            return None

        with patch("asyncio.run", side_effect=AssertionError("asyncio.run を呼んではいけない")):
            self.loop.run(noop())


class UnixHTTPConnection(HTTPConnection):
    def __init__(self, path: str) -> None:
        super().__init__("localhost", timeout=5)
        self.path = path

    def connect(self) -> None:
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(5)
        self.sock.connect(self.path)


def bluez(*adapters: str, powered: bool = True) -> dict:
    value = types.SimpleNamespace(value=powered)
    return {f"/org/bluez/{name}": {"org.bluez.Adapter1": {"Powered": value}} for name in adapters}


def fake_bleak(client: type, scanner: type) -> dict:
    return {
        "bleak": types.SimpleNamespace(BleakClient=client, BleakScanner=scanner),
        "bleak.backends": types.SimpleNamespace(),
        "bleak.backends.device": types.SimpleNamespace(BLEDevice=lambda *_a: object()),
    }


class RunPressTest(unittest.TestCase):
    def setUp(self) -> None:
        self.loop = server.BleLoop()
        self.loop.start()
        server.ble_loop = self.loop

    def tearDown(self) -> None:
        server.ble_loop = None
        self.loop.stop()

    def test_press_runs_on_shared_loop(self) -> None:
        seen: list[int] = []

        async def fake_press(mac: str, reach: float) -> None:
            seen.append(id(asyncio.get_running_loop()))
            self.assertEqual(mac, "aa:bb")

        with patch.object(server, "press", fake_press):
            server.run_press("aa:bb")
            server.run_press("aa:bb")
        self.assertEqual(seen, [id(self.loop.loop), id(self.loop.loop)])

    def test_http_press_does_not_use_asyncio_run(self) -> None:
        async def fake_press(mac: str, reach: float) -> None:
            return None

        path = os.path.join(tempfile.mkdtemp(), "ble.sock")
        httpd = server.serve_unix(path)
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        try:
            self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o660)
            with (
                patch.object(server, "press", fake_press),
                patch("asyncio.run", side_effect=AssertionError("asyncio.run を呼んではいけない")),
            ):
                conn = UnixHTTPConnection(path)
                conn.request("POST", "/press", body=json.dumps({"mac": "d382f7434eb5"}), headers={"Content-Type": "application/json"})
                res = conn.getresponse()
                body = json.loads(res.read().decode())
                conn.close()
            self.assertEqual(res.status, 200)
            self.assertEqual(body, {"ok": True})
        finally:
            httpd.shutdown()
            httpd.server_close()
            thread.join(timeout=5)

    def _get(self, method: str, url: str, **patched: object) -> tuple[int, dict]:
        path = os.path.join(tempfile.mkdtemp(), "ble.sock")
        httpd = server.serve_unix(path)
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        try:
            with patch.multiple(server, **patched):
                conn = UnixHTTPConnection(path)
                conn.request(method, url, body=json.dumps({"mac": "d382f7434eb5"}) if method == "POST" else None)
                res = conn.getresponse()
                body = json.loads(res.read().decode())
                conn.close()
                return res.status, body
        finally:
            httpd.shutdown()
            httpd.server_close()
            thread.join(timeout=5)

    def test_health_is_what_bluez_answers_even_during_a_press(self) -> None:
        async def fine() -> dict:
            return bluez("hci0")

        async def off() -> dict:
            return bluez("hci0", powered=False)

        async def refused() -> dict:
            raise ConnectionRefusedError(111, "Connection refused")

        with server.press_lock:
            self.assertEqual(self._get("GET", "/health", bluez_objects=fine), (200, {"ok": True}))
        status, body = self._get("GET", "/health", bluez_objects=refused)
        self.assertEqual(status, 502)
        self.assertIn("起こし直して", body["error"])
        self.assertEqual(self._get("GET", "/health", bluez_objects=off)[0], 502)

    def test_unconfirmed_press_is_unknown(self) -> None:
        async def lost(mac: str, reach: float) -> None:
            raise server.Unconfirmed("ボットが応答しませんでした")

        status, body = self._get("POST", "/press", press=lost)
        self.assertEqual((status, body["code"]), (502, "unknown"))

    def test_a_press_gives_up_while_another_one_runs(self) -> None:
        with patch.object(server, "REACH_SECONDS", 0.02), server.press_lock:
            with self.assertRaisesRegex(RuntimeError, "途中です"):
                server.run_press("d382f7434eb5")

    def test_only_a_press_that_was_written_is_unconfirmed(self) -> None:
        class Client:
            fail_connect = False

            def __init__(self, *_a: object, **_k: object) -> None: ...
            async def connect(self) -> None:
                if self.fail_connect:
                    raise RuntimeError("no connection")
            async def start_notify(self, *_a: object) -> None: ...
            async def write_gatt_char(self, *_a: object, **_k: object) -> None:
                raise EOFError
            async def disconnect(self) -> None: ...

        class Scanner:
            @staticmethod
            async def find_device_by_address(*_a: object, **_k: object) -> object:
                return object()

        async def objects() -> dict:
            return bluez("hci1")

        with patch.dict("sys.modules", fake_bleak(Client, Scanner)), patch.object(server, "bluez_objects", objects):
            with self.assertRaises(server.Unconfirmed):
                server.run_press("d382f7434eb5")
            Client.fail_connect = True
            with patch.object(server, "REACH_SECONDS", 1.5), self.assertRaisesRegex(RuntimeError, "no connection"):
                server.run_press("d382f7434eb5")

    def test_the_other_adapter_connects_when_the_first_one_cannot(self) -> None:
        tried: list[str] = []

        class Client:
            def __init__(self, _device: object, timeout: float, adapter: str) -> None:
                self.adapter = adapter
            async def connect(self) -> None:
                tried.append(self.adapter)
                if self.adapter == "hci0":
                    raise TimeoutError
                await asyncio.sleep(0.05)
            async def start_notify(self, _char: str, notify: object) -> None:
                self.notify = notify
            async def write_gatt_char(self, *_a: object, **_k: object) -> None:
                tried.append("write")
                self.notify(None, bytearray(b"\x01"))
            async def disconnect(self) -> None: ...

        class Scanner:
            @staticmethod
            async def find_device_by_address(_address: str, timeout: float, adapter: str) -> object:
                self.assertEqual(adapter, "hci1")  # hci0 knows the Bot, so it does not listen first
                return object()

        async def objects() -> dict:
            known = {"/org/bluez/hci0/dev_D3_82_F7_43_4E_B5": {"org.bluez.Device1": {}}}
            return bluez("hci0", "hci1") | known

        with patch.dict("sys.modules", fake_bleak(Client, Scanner)), patch.object(server, "bluez_objects", objects):
            server.run_press("d382f7434eb5")
        self.assertEqual(tried, ["hci0", "hci1", "write"])

    def test_handler_source_has_no_asyncio_run(self) -> None:
        self.assertNotIn("asyncio.run", inspect.getsource(server.Handler.do_POST))
        self.assertNotIn("asyncio.run", inspect.getsource(server.run_press))


if __name__ == "__main__":
    unittest.main()
