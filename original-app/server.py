from __future__ import annotations

from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import contextlib
import json
import os
import socket
import tempfile
import webbrowser

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)

PACK_TARGETS = {
    "/api/audio-pack/music": {
        "path": ROOT / "assets" / "audio" / "music-pack.json",
        "kind": "magia-tcg-music-pack",
        "collection": "slots",
        "label": "음악 팩",
        # Base64가 포함된 JSON 본문 크기까지 고려한 상한입니다.
        "max_body_bytes": 384 * 1024 * 1024,
    },
    "/api/audio-pack/sound": {
        "path": ROOT / "assets" / "audio" / "sound-pack.json",
        "kind": "magia-tcg-sound-pack",
        "collection": "events",
        "label": "사운드 팩",
        "max_body_bytes": 144 * 1024 * 1024,
    },
}


def free_port(start: int = 8080) -> int:
    for port in range(start, start + 100):
        with contextlib.closing(socket.socket(socket.AF_INET, socket.SOCK_STREAM)) as probe:
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                probe.bind(("127.0.0.1", port))
            except OSError:
                continue
            return port
    raise RuntimeError("No free local port was found.")


class NoCacheHandler(SimpleHTTPRequestHandler):
    server_version = "MagiaTCGLocalServer/0.86.12-HF1"

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        super().end_headers()

    def _write_json(self, status: int, payload: dict[str, object]) -> None:
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def _request_is_local(self) -> bool:
        host = str(self.headers.get("Host") or "").split(":", 1)[0].strip("[]").lower()
        if host not in {"127.0.0.1", "localhost", "::1"}:
            return False
        origin = str(self.headers.get("Origin") or "").strip().lower()
        if not origin:
            return True
        return origin.startswith("http://127.0.0.1:") or origin.startswith("http://localhost:")

    def do_POST(self) -> None:  # noqa: N802 - http.server API
        route = self.path.split("?", 1)[0]
        config = PACK_TARGETS.get(route)
        if config is None:
            self._write_json(404, {"ok": False, "error": "지원하지 않는 저장 경로입니다."})
            return
        if not self._request_is_local():
            self._write_json(403, {"ok": False, "error": "로컬 게임 화면에서만 저장할 수 있습니다."})
            return
        content_type = str(self.headers.get("Content-Type") or "").lower()
        if "application/json" not in content_type:
            self._write_json(415, {"ok": False, "error": "JSON 형식 요청만 허용합니다."})
            return
        try:
            content_length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            content_length = 0
        max_body_bytes = int(config["max_body_bytes"])
        if content_length <= 0:
            self._write_json(400, {"ok": False, "error": "저장할 JSON 내용이 없습니다."})
            return
        if content_length > max_body_bytes:
            self._write_json(413, {"ok": False, "error": "배포 팩 JSON이 허용 용량을 초과했습니다."})
            return
        try:
            raw = self.rfile.read(content_length)
            pack = json.loads(raw.decode("utf-8"))
            self._validate_pack(pack, config)
            target = Path(config["path"])
            target.parent.mkdir(parents=True, exist_ok=True)
            serialized = json.dumps(pack, ensure_ascii=False, indent=2).encode("utf-8") + b"\n"
            with tempfile.NamedTemporaryFile(
                mode="wb",
                prefix=f".{target.stem}-",
                suffix=".tmp",
                dir=target.parent,
                delete=False,
            ) as temporary:
                temp_path = Path(temporary.name)
                temporary.write(serialized)
                temporary.flush()
                os.fsync(temporary.fileno())
            try:
                os.replace(temp_path, target)
            finally:
                temp_path.unlink(missing_ok=True)
        except UnicodeDecodeError:
            self._write_json(400, {"ok": False, "error": "JSON 파일은 UTF-8 형식이어야 합니다."})
            return
        except json.JSONDecodeError as error:
            self._write_json(400, {"ok": False, "error": f"JSON 문법 오류: {error.msg}"})
            return
        except ValueError as error:
            self._write_json(400, {"ok": False, "error": str(error)})
            return
        except OSError as error:
            self._write_json(500, {"ok": False, "error": f"게임 폴더에 파일을 저장하지 못했습니다: {error}"})
            return
        except Exception as error:  # 안전한 실패 응답
            self._write_json(500, {"ok": False, "error": f"배포 팩 저장 중 오류가 발생했습니다: {error}"})
            return

        relative_path = Path(config["path"]).relative_to(ROOT).as_posix()
        self._write_json(
            200,
            {
                "ok": True,
                "kind": config["kind"],
                "path": relative_path,
                "bytes": len(serialized),
                "message": f"{config['label']}을 {relative_path}에 저장했습니다.",
            },
        )

    @staticmethod
    def _validate_pack(pack: object, config: dict[str, object]) -> None:
        if not isinstance(pack, dict):
            raise ValueError("배포 팩의 최상위 값은 JSON 객체여야 합니다.")
        if pack.get("kind") != config["kind"]:
            raise ValueError(f"올바른 {config['label']} JSON이 아닙니다.")
        if pack.get("schemaVersion") != 1:
            raise ValueError(f"지원하지 않는 {config['label']} 버전입니다.")
        collection_name = str(config["collection"])
        if not isinstance(pack.get(collection_name), list):
            raise ValueError(f"{collection_name} 목록이 없습니다.")
        files = pack.get("files")
        if not isinstance(files, list):
            raise ValueError("files 목록이 없습니다.")
        for index, file_entry in enumerate(files):
            if not isinstance(file_entry, dict):
                raise ValueError(f"files[{index}] 항목이 올바르지 않습니다.")
            data_url = file_entry.get("dataUrl")
            if not isinstance(data_url, str) or not data_url.startswith("data:"):
                raise ValueError(f"files[{index}]에 올바른 오디오 데이터가 없습니다.")


def main() -> None:
    port = free_port()
    url = f"http://127.0.0.1:{port}/"
    print(f"Magia TCG local server is running: {url}")
    print("Keep this window open while playing.")
    server = ThreadingHTTPServer(("127.0.0.1", port), NoCacheHandler)
    if os.environ.get("MAGIA_TCG_NO_BROWSER") != "1":
        webbrowser.open(url)
    server.serve_forever()


if __name__ == "__main__":
    main()
