"""Portable desktop entrypoint: SQLite + local static UI + native window.

Repo mode:

    ./scripts/run_portable.sh
    python -m backend.app.desktop

Frozen (PyInstaller) mode: double-click "One More Chapter.exe"

By default opens a native window via pywebview. Set ONE_MORE_CHAPTER_BROWSER=1
to force the system browser instead (useful in Docker / headless environments).
"""

from __future__ import annotations

import os
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path


def is_frozen() -> bool:
    return bool(getattr(sys, "frozen", False)) and hasattr(sys, "_MEIPASS")


def app_dir() -> Path:
    """Writable install/portable folder (next to the executable when frozen)."""
    if is_frozen():
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parents[2]


def resource_dir() -> Path:
    """Bundled read-only resources (frontend dist, etc.)."""
    if is_frozen():
        return Path(sys._MEIPASS)  # type: ignore[attr-defined]
    return app_dir()


def configure_portable_env(root: Path | None = None) -> Path:
    """Set env vars before importing the rest of the app."""
    root = (root or app_dir()).resolve()
    resources = resource_dir().resolve()

    if is_frozen():
        data_dir = root / "data"
        uploads_dir = root / "uploads"
        static_dir = resources / "frontend" / "dist"
    else:
        data_dir = root / "portable" / "data"
        uploads_dir = root / "portable" / "uploads"
        static_dir = resources / "frontend" / "dist"

    data_dir.mkdir(parents=True, exist_ok=True)
    uploads_dir.mkdir(parents=True, exist_ok=True)

    db_path = data_dir / "ocm_db.db"
    legacy_db = data_dir / "reading_library.db"
    if not db_path.exists() and legacy_db.exists():
        try:
            legacy_db.rename(db_path)
        except OSError:
            # Fall back to legacy path if rename is blocked (e.g. root-owned file).
            db_path = legacy_db

    os.environ.setdefault("SQLITE_PATH", str(db_path))
    os.environ.setdefault("UPLOADS_DIR", str(uploads_dir))
    os.environ.setdefault("STATIC_DIR", str(static_dir))
    os.environ.setdefault("APP_HOST", "127.0.0.1")
    os.environ.setdefault("APP_PORT", "3050")
    return root


def _env_flag(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in {"1", "true", "yes", "on"}


def ensure_windowed_stdio(log_path: Path | None = None) -> None:
    """PyInstaller windowed builds set stdout/stderr to None; uvicorn needs real streams."""
    if sys.stdout is not None and sys.stderr is not None:
        return
    if log_path is None:
        log_path = app_dir() / "data" / "app.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)
    stream = open(log_path, "a", encoding="utf-8", buffering=1)
    if sys.stdout is None:
        sys.stdout = stream  # type: ignore[assignment]
    if sys.stderr is None:
        sys.stderr = stream  # type: ignore[assignment]


def unblock_windows_zone_identifiers(root: Path | None = None) -> None:
    """Remove Mark-of-the-Web so pythonnet / WebView2 DLLs can load after ZIP extract."""
    if sys.platform != "win32":
        return
    root = (root or app_dir()).resolve()
    try:
        import subprocess

        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                "Get-ChildItem -LiteralPath "
                + str(root).replace("'", "''")
                + " -Recurse -Force -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue",
            ],
            check=False,
            creationflags=flags,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"Unblock-File skipped: {exc}", flush=True)


def _notify_user(title: str, message: str) -> None:
    print(f"{title}: {message}", flush=True)
    if sys.platform != "win32":
        return
    try:
        import ctypes

        ctypes.windll.user32.MessageBoxW(0, message[:1500], title, 0x30)
    except Exception:
        pass


def _window_state_path(root: Path) -> Path:
    return root / "data" / "window.json"


def _load_window_state(root: Path) -> dict:
    defaults = {
        "width": 1280,
        "height": 840,
        "x": None,
        "y": None,
        "maximized": False,
    }
    path = _window_state_path(root)
    if not path.exists():
        return defaults
    try:
        import json

        raw = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return defaults
        width = int(raw.get("width", defaults["width"]))
        height = int(raw.get("height", defaults["height"]))
        x = raw.get("x", None)
        y = raw.get("y", None)
        return {
            "width": max(960, width),
            "height": max(640, height),
            "x": int(x) if x is not None else None,
            "y": int(y) if y is not None else None,
            "maximized": bool(raw.get("maximized", False)),
        }
    except Exception as exc:  # noqa: BLE001
        print(f"Could not load window state: {exc}", flush=True)
        return defaults


def _save_window_state(root: Path, state: dict) -> None:
    path = _window_state_path(root)
    try:
        import json

        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
    except Exception as exc:  # noqa: BLE001
        print(f"Could not save window state: {exc}", flush=True)


def _attach_window_state_persistence(window, root: Path, initial: dict) -> None:
    """Remember size/position between launches."""    
    min_w, min_h = 960, 640
    state = {
        "width": int(initial["width"]),
        "height": int(initial["height"]),
        "x": initial.get("x"),
        "y": initial.get("y"),
        "maximized": bool(initial.get("maximized", False)),
    }
    normal_w = int(state["width"])
    normal_h = int(state["height"])
    ignore_resize_until = 0.0
    save_timer: threading.Timer | None = None
    reassert_timers: list[threading.Timer] = []
    lock = threading.Lock()

    def flush() -> None:
        nonlocal save_timer
        with lock:
            save_timer = None
            snapshot = dict(state)
        _save_window_state(root, snapshot)

    def schedule_save() -> None:
        nonlocal save_timer
        with lock:
            if save_timer is not None:
                save_timer.cancel()
            save_timer = threading.Timer(0.35, flush)
            save_timer.daemon = True
            save_timer.start()

    def _is_minimized() -> bool:
        try:
            return bool(getattr(window, "minimized", False))
        except Exception:
            return False

    def _arm_restore_guard() -> None:
        nonlocal ignore_resize_until
        ignore_resize_until = time.time() + 0.4

    def _apply_normal_size() -> None:
        if state["maximized"] or _is_minimized():
            return
        try:
            cur_w, cur_h = int(window.width), int(window.height)
        except Exception:
            return
        if cur_w == normal_w and cur_h == normal_h:
            return
        try:
            window.resize(normal_w, normal_h)
        except Exception as exc:  # noqa: BLE001
            print(f"Window size reassert skipped: {exc}", flush=True)

    def _snapshot_position() -> None:
        state["x"] = int(window.x) if window.x is not None else None
        state["y"] = int(window.y) if window.y is not None else None

    def on_resized(width: int | None = None, height: int | None = None) -> None:
        nonlocal normal_w, normal_h
        if state["maximized"] or _is_minimized():
            return
        if time.time() < ignore_resize_until:
            _apply_normal_size()
            return
        next_w = int(width if width is not None else window.width)
        next_h = int(height if height is not None else window.height)
        if next_w < min_w or next_h < min_h:
            return
        state["width"] = next_w
        state["height"] = next_h
        normal_w, normal_h = next_w, next_h
        schedule_save()

    def on_moved() -> None:
        if state["maximized"] or _is_minimized() or time.time() < ignore_resize_until:
            return
        _snapshot_position()
        schedule_save()

    def on_maximized() -> None:
        state["maximized"] = True
        schedule_save()

    def on_restored() -> None:
        state["maximized"] = False
        _arm_restore_guard()
        _apply_normal_size()
        state["width"] = normal_w
        state["height"] = normal_h
        _snapshot_position()
        schedule_save()

        with lock:
            for timer in reassert_timers:
                timer.cancel()
            reassert_timers.clear()
            for delay in (0.05, 0.15, 0.3):
                timer = threading.Timer(delay, _apply_normal_size)
                timer.daemon = True
                timer.start()
                reassert_timers.append(timer)

    def on_closing() -> None:
        if not state["maximized"] and not _is_minimized():
            state["width"] = normal_w
            state["height"] = normal_h
            _snapshot_position()
        flush()

    window.events.restored._internal.append(_arm_restore_guard)
    window.events.resized += on_resized
    window.events.moved += on_moved
    window.events.maximized += on_maximized
    window.events.restored += on_restored
    window.events.closing += on_closing


# Avoid uvicorn.DefaultFormatter (calls sys.stdout.isatty()) in windowed builds.
_SAFE_UVICORN_LOG_CONFIG = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "default": {"format": "%(levelname)s:     %(message)s"},
        "access": {"format": "%(levelname)s:     %(message)s"},
    },
    "handlers": {
        "default": {
            "formatter": "default",
            "class": "logging.StreamHandler",
            "stream": "ext://sys.stderr",
        },
        "access": {
            "formatter": "access",
            "class": "logging.StreamHandler",
            "stream": "ext://sys.stdout",
        },
    },
    "loggers": {
        "uvicorn": {"handlers": ["default"], "level": "INFO", "propagate": False},
        "uvicorn.error": {"level": "INFO"},
        "uvicorn.access": {"handlers": ["access"], "level": "INFO", "propagate": False},
    },
}


def _wait_for_server(url: str, timeout_s: float = 30.0) -> None:
    health = url.rstrip("/") + "/health"
    deadline = time.time() + timeout_s
    last_error = ""
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(health, timeout=1.0) as response:
                if response.status == 200:
                    return
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_error = str(exc)
        time.sleep(0.15)
    raise SystemExit(f"Server did not become ready at {health}: {last_error}")


def _run_uvicorn(app, host: str, port: int):
    import uvicorn

    config = uvicorn.Config(
        app,
        host=host,
        port=port,
        reload=False,
        log_level="info",
        log_config=_SAFE_UVICORN_LOG_CONFIG,
    )
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, name="uvicorn", daemon=True)
    thread.start()
    return server, thread


def _stop_uvicorn(server) -> None:
    server.should_exit = True


class _WindowApi:
    """JS bridge for custom title-bar controls in a frameless window."""

    def __init__(self) -> None:
        self._window = None

    def bind(self, window) -> None:
        self._window = window

    def minimize(self) -> None:
        if self._window is not None:
            self._window.minimize()

    def toggle_maximize(self) -> bool:
        if self._window is None:
            return False
        if self._window.maximized:
            self._window.restore()
            return False
        self._window.maximize()
        return True

    def is_maximized(self) -> bool:
        return bool(self._window is not None and self._window.maximized)

    def close(self) -> None:
        if self._window is not None:
            self._window.destroy()


def _notify_js_window_state(window, maximized: bool) -> None:
    try:
        flag = "true" if maximized else "false"
        window.evaluate_js(
            "window.dispatchEvent(new CustomEvent('omc-window-state',"
            f"{{detail:{{maximized:{flag}}}}}))"
        )
    except Exception:
        pass


def _apply_windows_rounded_corners(window) -> None:
    """Force Win11 system corner radius on frameless windows (DWMWCP_ROUND)."""
    if sys.platform != "win32":
        return
    try:
        import ctypes
        from ctypes import wintypes

        native = getattr(window, "native", None)
        handle = getattr(native, "Handle", None)
        if handle is None:
            return
        hwnd = int(handle.ToInt32())

        # https://learn.microsoft.com/windows/win32/api/dwmapi/ne-dwmapi-dwm_window_corner_preference
        dwmwa_window_corner_preference = 33
        dwmwcp_round = 2
        value = wintypes.DWORD(dwmwcp_round)
        ctypes.windll.dwmapi.DwmSetWindowAttribute(
            wintypes.HWND(hwnd),
            dwmwa_window_corner_preference,
            ctypes.byref(value),
            ctypes.sizeof(value),
        )
    except Exception as exc:  # noqa: BLE001
        print(f"Rounded corners skipped: {exc}", flush=True)


def _open_native_window(url: str, root: Path) -> bool:
    """Open pywebview window. Returns False if native UI is unavailable."""
    import traceback

    try:
        import clr  # noqa: F401 — required by Windows pywebview backends
        import webview
    except Exception as exc:  # noqa: BLE001 — missing optional GUI stack
        details = traceback.format_exc()
        print(details, flush=True)
        _notify_user(
            "One More Chapter",
            "Не удалось загрузить компонент окна (pywebview/pythonnet).\n\n"
            f"{exc}\n\n"
            "Запустите через Start.bat или разблокируйте файлы в свойствах ZIP.\n"
            "Подробности: data\\app.log",
        )
        return False

    try:
        geometry = _load_window_state(root)
        storage_path = root / "data" / "webview"
        storage_path.mkdir(parents=True, exist_ok=True)

        api = _WindowApi()
        window = webview.create_window(
            "One More Chapter",
            url,
            width=geometry["width"],
            height=geometry["height"],
            x=geometry["x"],
            y=geometry["y"],
            maximized=geometry["maximized"],
            min_size=(960, 640),
            background_color="#14141c",
            frameless=True,
            easy_drag=False,
            shadow=True,
            js_api=api,
        )
        api.bind(window)
        _attach_window_state_persistence(window, root, geometry)

        def on_shown() -> None:
            _apply_windows_rounded_corners(window)

        def on_maximized() -> None:
            _notify_js_window_state(window, True)

        def on_restored() -> None:
            _apply_windows_rounded_corners(window)
            _notify_js_window_state(window, False)

        window.events.shown += on_shown
        window.events.maximized += on_maximized
        window.events.restored += on_restored

        # Persist theme/locale localStorage across launches (private_mode defaults to True).
        start_kwargs = {
            "private_mode": False,
            "storage_path": str(storage_path),
        }
        try:
            webview.start(gui="edgechromium", **start_kwargs)
        except Exception:
            webview.start(**start_kwargs)
        return True
    except Exception as exc:  # noqa: BLE001 — headless / missing WebView runtime
        details = traceback.format_exc()
        print(details, flush=True)
        _notify_user(
            "One More Chapter",
            "Не удалось открыть нативное окно.\n\n"
            f"{exc}\n\n"
            "Нужен Microsoft Edge WebView2 Runtime.\n"
            "Запустите через Start.bat. Подробности: data\\app.log\n"
            "Сейчас откроется обычный браузер.",
        )
        return False


def main() -> None:
    root = configure_portable_env()
    ensure_windowed_stdio(root / "data" / "app.log")
    os.chdir(root)

    # Imports after env configuration — settings/engine read env at import time.
    from backend.app.bootstrap import ensure_schema
    from backend.app.main import app
    from backend.app.settings import settings

    if not Path(settings.static_dir).joinpath("index.html").exists():
        raise SystemExit(
            f"Frontend build not found at {settings.static_dir}. "
            "Run: cd frontend && npm ci && npm run build"
        )

    ensure_schema()

    host = settings.app_host
    port = settings.app_port
    open_host = "127.0.0.1" if host in {"0.0.0.0", "::", "[::]"} else host
    url = f"http://{open_host}:{port}"

    print(f"One More Chapter (portable) → {url}", flush=True)
    print(f"Database: {settings.sqlite_path}", flush=True)
    print(f"Uploads:  {settings.uploads_dir}", flush=True)

    server, _thread = _run_uvicorn(app, host, port)
    try:
        _wait_for_server(url)

        force_browser = _env_flag("ONE_MORE_CHAPTER_BROWSER") or _env_flag(
            "READING_LIBRARY_BROWSER"
        )
        used_native = False
        if not force_browser:
            used_native = _open_native_window(url, root)

        if not used_native:
            print("Opening system browser. Close this window / press Ctrl+C to stop.", flush=True)
            try:
                webbrowser.open(url)
            except Exception:
                pass
            try:
                while not server.should_exit:
                    time.sleep(0.5)
            except KeyboardInterrupt:
                print("\nStopping…")
    finally:
        _stop_uvicorn(server)
        time.sleep(0.2)


if __name__ == "__main__":
    if is_frozen():
        from multiprocessing import freeze_support

        freeze_support()
    main()
