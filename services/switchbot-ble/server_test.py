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
        async def fine() -> str:
            return "hci0"

        async def refused() -> str:
            raise ConnectionRefusedError(111, "Connection refused")

        with server.press_lock:
            self.assertEqual(self._get("GET", "/health", free_adapter=fine), (200, {"ok": True}))
        status, body = self._get("GET", "/health", free_adapter=refused)
        self.assertEqual(status, 502)
        self.assertIn("起こし直して", body["error"])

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

        async def adapter() -> str:
            return "hci1"

        bleak = types.SimpleNamespace(BleakClient=Client, BleakScanner=Scanner)
        with patch.dict("sys.modules", {"bleak": bleak}), patch.object(server, "free_adapter", adapter):
            with self.assertRaises(server.Unconfirmed):
                server.run_press("d382f7434eb5")
            Client.fail_connect = True
            with self.assertRaisesRegex(RuntimeError, "no connection"):
                server.run_press("d382f7434eb5")

    def test_handler_source_has_no_asyncio_run(self) -> None:
        self.assertNotIn("asyncio.run", inspect.getsource(server.Handler.do_POST))
        self.assertNotIn("asyncio.run", inspect.getsource(server.run_press))


if __name__ == "__main__":
    unittest.main()
