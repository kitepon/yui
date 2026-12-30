#!/usr/bin/env python3
"""SwitchBot Bot を BLE で押す。結が HTTP で呼ぶ口。"""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import re
import threading
from collections.abc import Coroutine
import socketserver
from http.server import BaseHTTPRequestHandler
from typing import Any, TypeVar

WRITE_CHAR = "cba20002-224d-11e6-9fb8-0002a5d5c51b"
READ_CHAR = "cba20003-224d-11e6-9fb8-0002a5d5c51b"
PRESS = bytes.fromhex("570100")
MAC_RE = re.compile(r"[^0-9A-Fa-f]")

T = TypeVar("T")


class Unconfirmed(RuntimeError):
    """The press was handed to the Bot, but no answer came: it may have moved."""


def error_text(exc: BaseException) -> str:
    if isinstance(exc, (ConnectionRefusedError, FileNotFoundError)):
        # A single mounted socket file keeps pointing at the old one after the host's D-Bus restarts.
        return "ホストの D-Bus につながりません。switchbot-ble の容器を起こし直してください"
    text = str(exc).strip()
    return text if text else type(exc).__name__


def normalize_mac(raw: str) -> str:
    hex_id = MAC_RE.sub("", raw)
    if len(hex_id) != 12:
        raise ValueError("MAC は 12 桁の hex")
    return ":".join(hex_id[i : i + 2] for i in range(0, 12, 2)).upper()


class BleLoop:
    """プロセスで一つのイベントループ。押すたびに asyncio.run すると
    BlueZ の D-Bus 接続がループごとに増え、UID 0 の上限 256 で死ぬ。"""

    def __init__(self) -> None:
        self.loop = asyncio.new_event_loop()
        self._thread = threading.Thread(target=self._run, name="ble-loop", daemon=True)
        self._ready = threading.Event()

    def _run(self) -> None:
        asyncio.set_event_loop(self.loop)
        self._ready.set()
        self.loop.run_forever()

    def start(self) -> None:
        self._thread.start()
        if not self._ready.wait(timeout=5):
            raise RuntimeError("BLE ループが起きませんでした")

    def alive(self) -> bool:
        return self._thread.is_alive() and self.loop.is_running()

    def run(self, coro: Coroutine[Any, Any, T]) -> T:
        if not self.alive():
            coro.close()
            raise RuntimeError("BLE ループが止まっています")
        fut = asyncio.run_coroutine_threadsafe(coro, self.loop)
        return fut.result()

    def stop(self) -> None:
        if self.loop.is_running():
            self.loop.call_soon_threadsafe(self.loop.stop)
        self._thread.join(timeout=5)
        if not self.loop.is_closed():
            self.loop.close()


async def press(mac: str) -> None:
    from bleak import BleakClient, BleakScanner

    address = normalize_mac(mac)
    # Phase-3 §9(3)/F22: bound total BLE press <= 22s so Node's 25s HTTP timeout
    # never aborts early and causes a user retry to double-press the Bot.
    device = await BleakScanner.find_device_by_address(address, timeout=10)
    if device is None:
        raise RuntimeError(f"{address} が見つかりません。ボットがサーバーの近くにあるか確認してください")
    client = BleakClient(device, timeout=8)
    await client.connect()
    result: bytes | None = None
    written = False
    try:
        loop = asyncio.get_running_loop()
        done: asyncio.Future[bytes] = loop.create_future()

        def on_notify(_sender: object, data: bytearray) -> None:
            if not done.done():
                done.set_result(bytes(data))

        await client.start_notify(READ_CHAR, on_notify)
        written = True
        await client.write_gatt_char(WRITE_CHAR, PRESS, response=False)
        result = await asyncio.wait_for(asyncio.shield(done), timeout=5)
    except BaseException as exc:
        if written:
            raise Unconfirmed("ボットが応答しませんでした") from exc
        raise
    finally:
        with contextlib.suppress(Exception):
            await client.disconnect()
    if result == b"\x07":
        raise RuntimeError("ボットにパスワードが必要です")
    if result == b"\t":
        raise RuntimeError("ボットのパスワードが違います")
    if not result or result[0] not in (1, 5):
        raise RuntimeError(f"ボットが拒否しました（{result.hex()}）")


ble_loop: BleLoop | None = None
press_lock = threading.Lock()


def run_press(mac: str) -> None:
    if ble_loop is None:
        raise RuntimeError("BLE ループが未起動です")
    with press_lock:
        ble_loop.run(asyncio.wait_for(press(mac), timeout=22))


async def check_bluez() -> None:
    """A new call on its own connection: bleak answers from its cache even after bluetoothd has died."""
    from dbus_fast import BusType, Message, MessageFlag, MessageType
    from dbus_fast.aio import MessageBus

    bus = MessageBus(bus_type=BusType.SYSTEM)
    try:
        await bus.connect()
        reply = await bus.call(
            Message(
                destination="org.bluez",
                path="/",
                interface="org.freedesktop.DBus.ObjectManager",
                member="GetManagedObjects",
                flags=MessageFlag.NO_AUTOSTART,
            )
        )
        if reply is None or reply.message_type is not MessageType.METHOD_RETURN:
            raise RuntimeError(f"BlueZ が答えません（{reply.error_name if reply else 'no reply'}）")
        adapters = [i["org.bluez.Adapter1"] for i in reply.body[0].values() if "org.bluez.Adapter1" in i]
        if not any(a["Powered"].value for a in adapters if "Powered" in a):
            raise RuntimeError("電源の入った Bluetooth アダプタがありません")
    finally:
        # Connections are limited per uid, so none may be left open.
        with contextlib.suppress(Exception):
            bus.disconnect()


def run_health() -> None:
    """Does not take press_lock: a press may hold it for 22 s."""
    if ble_loop is None:
        raise RuntimeError("BLE ループが未起動です")
    ble_loop.run(asyncio.wait_for(check_bluez(), timeout=3))


MAX_PRESS_BODY_BYTES = 4096


class Handler(BaseHTTPRequestHandler):
    timeout = 10

    def address_string(self) -> str:
        return "unix"

    def log_message(self, fmt: str, *args: object) -> None:
        print(f"[switchbot-ble] {self.address_string()} {fmt % args}")

    def _send(self, code: int, body: dict) -> None:
        data = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        if self.path.rstrip("/") == "/health":
            try:
                run_health()
            except Exception as exc:
                self._send(502, {"ok": False, "error": error_text(exc)})
                return
            self._send(200, {"ok": True})
            return
        self._send(404, {"ok": False, "error": "not found"})

    def do_POST(self) -> None:
        if self.path.rstrip("/") != "/press":
            self._send(404, {"ok": False, "error": "not found"})
            return
        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            self._send(400, {"ok": False, "error": "invalid content-length"})
            return
        if length < 0 or length > MAX_PRESS_BODY_BYTES:
            self._send(413, {"ok": False, "error": "payload too large"})
            return
        try:
            payload = json.loads(self.rfile.read(length).decode() or "{}")
            mac = str(payload.get("mac") or "")
            run_press(mac)
        except Unconfirmed as exc:
            self._send(502, {"ok": False, "code": "unknown", "error": error_text(exc)})
            return
        except Exception as exc:
            self._send(502, {"ok": False, "error": error_text(exc)})
            return
        self._send(200, {"ok": True})


class UnixHTTPServer(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True


def serve_unix(path: str) -> UnixHTTPServer:
    """Only the Yui containers (group yui, shared volume) can open this socket and press (SEC-242)."""
    try:
        os.unlink(path)
    except FileNotFoundError:
        pass
    old = os.umask(0o117)
    try:
        return UnixHTTPServer(path, Handler)
    finally:
        os.umask(old)


def main() -> None:
    global ble_loop
    ble_loop = BleLoop()
    ble_loop.start()
    path = os.environ.get("SWITCHBOT_BLE_SOCKET", "/ble/switchbot-ble.sock")
    server = serve_unix(path)
    print(f"[switchbot-ble] unix:{path}")
    server.serve_forever()


if __name__ == "__main__":
    main()
