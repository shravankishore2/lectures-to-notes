"""One test per attack: each of these either worked before the fix or must keep failing."""

import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor

import pytest

from app.pipeline.audio import AudioExtractionError, extract_audio
from app.pipeline.export import notes_to_markdown
from app.pipeline.schema import NotesOutput

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg not installed")


def test_signup_ignores_privilege_fields(app_client):
    r = app_client.post("/auth/signup", json={"email": "a@example.com", "password": "correct horse", "is_admin": True, "id": "evil"})
    assert r.status_code == 201
    assert set(r.json()["user"]) == {"id", "email", "created_at"} and r.json()["user"]["id"] != "evil"


def test_sql_injection_is_just_text(client):
    assert client.post("/auth/login", json={"email": "' OR 1=1 --", "password": "' OR '1'='1"}).status_code == 401
    assert client.get("/status/' OR '1'='1").status_code == 404


def test_no_admin_route(client):
    assert client.get("/admin").status_code == 404


def test_switching_ip_does_not_buy_more_guesses(client, monkeypatch):
    from app import auth

    ips = iter(range(1000))
    monkeypatch.setattr(auth, "client_ip", lambda _r: f"198.51.100.{next(ips)}")
    codes = [client.post("/auth/login", json={"email": "Alice@example.com", "password": f"wrong-{i}"}).status_code for i in range(25)]
    assert codes.count(401) == auth.MAX_ATTEMPTS_PER_ACCOUNT and codes[-1] == 429


def test_parallel_requests_cannot_exceed_active_limit(client, gate):
    gate.clear()
    with ThreadPoolExecutor(20) as pool:
        codes = list(pool.map(lambda _: client.post("/upload-url", json={"url": "https://example.com/a"}).status_code, range(20)))
    assert codes.count(202) == 3 and codes.count(429) == 17


def test_daily_limit_survives_deleting_lectures(client, monkeypatch):
    from app import config

    monkeypatch.setattr(config, "MAX_JOBS_PER_DAY", 2)
    codes = []
    for _ in range(3):
        r = client.post("/upload-url", json={"url": "https://example.com/a"})
        codes.append(r.status_code)
        if r.status_code == 202:
            client.delete(f"/jobs/{r.json()['job_id']}")
    assert codes == [202, 202, 429]


def test_anonymous_upload_is_refused_before_the_body_is_read(app_client, monkeypatch):
    import starlette.requests

    def boom(*_a, **_k):
        raise AssertionError("body was parsed")

    monkeypatch.setattr(starlette.requests, "MultiPartParser", boom)
    assert app_client.post("/upload", files={"file": ("a.mp4", b"x" * 1000)}).status_code == 401


def test_oversized_bodies_are_refused(client, monkeypatch):
    from app import config

    monkeypatch.setattr(config, "MAX_UPLOAD_MB", 1)
    big = b"x" * 3_000_000
    assert client.post("/upload", files={"file": ("a.mp4", big)}).status_code == 413
    assert client.post("/ask/x", content=big, headers={"Content-Type": "application/json"}).status_code == 413
    chunks = (big[i:i + 100_000] for i in range(0, len(big), 100_000))  # no Content-Length
    assert client.post("/ask/x", content=chunks, headers={"Content-Type": "application/json"}).status_code == 413


@needs_ffmpeg
def test_disguised_files_are_rejected(tmp_path):
    make = ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=d=1"]
    subprocess.run([*make, str(tmp_path / "secret.wav")], check=True)
    (tmp_path / "concat.mp4").write_text("ffconcat version 1.0\nfile secret.wav\n")
    (tmp_path / "hls.mp4").write_text(f"#EXTM3U\n#EXTINF:1,\nfile://{tmp_path}/secret.wav\n#EXT-X-ENDLIST\n")
    (tmp_path / "page.mp4").write_text("<script>alert(1)</script>")
    for name in ("concat.mp4", "hls.mp4", "page.mp4"):
        with pytest.raises(AudioExtractionError) as e:
            extract_audio(tmp_path / name, tmp_path / "out.wav")
        assert str(tmp_path) not in str(e.value)


@needs_ffmpeg
@pytest.mark.parametrize("ext", ["mp3", "mp4", "wav", "m4a", "webm", "mkv", "mov", "ogg", "opus", "flac", "aac"])
def test_real_media_still_works(tmp_path, ext):
    src = tmp_path / f"a.{ext}"
    # -strict/-ac 2: ffmpeg builds without libopus/libvorbis only have the experimental stereo encoders
    codec = ["-c:a", "opus", "-strict", "-2", "-ar", "48000", "-ac", "2"] if ext in ("webm", "ogg", "opus") else []
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=d=1", *codec, str(src)], check=True)
    assert extract_audio(src, tmp_path / "out.wav").stat().st_size > 20_000


def test_markdown_export_escapes_html(sample_notes):
    evil = "<img src=x onerror=alert(1)>"
    sample_notes.update(topic=evil, summary=evil)
    sample_notes["cornell_notes"][0]["note"] = evil
    sample_notes["mcqs"][0]["question"] = evil
    assert "<img" not in notes_to_markdown(NotesOutput.model_validate(sample_notes))


# ---------------------------------------------------------------- lockout, sign-ups, server-wide caps

def test_stranger_cannot_lock_owner_out_of_known_browser(app_client, monkeypatch):
    from app import auth

    creds = {"email": "alice@example.com", "password": "correct horse"}
    device = app_client.post("/auth/signup", json=creds).json()["device_token"]
    for i in range(25):
        app_client.post("/auth/login", json={**creds, "password": f"wrong-{i}"})
    assert app_client.post("/auth/login", json=creds).status_code == 429
    assert app_client.post("/auth/login", json={**creds, "device_token": device}).status_code == 200
    # the device token has its own guess limit, works for one account only, and isn't a sign-in
    codes = [app_client.post("/auth/login", json={**creds, "password": "nope", "device_token": device}).status_code for _ in range(12)]
    assert codes[-1] == 429
    assert app_client.post("/auth/login", json={"email": "bob@example.com", "password": "nope", "device_token": device}).status_code == 429
    assert app_client.get("/auth/me", headers={"Authorization": f"Bearer {device}"}).status_code == 401


def test_signups_close_after_the_first_account(app_client, monkeypatch):
    from app import config

    monkeypatch.setattr(config, "ALLOW_SIGNUP", "first")
    assert app_client.get("/health").json()["signup_open"] is True
    with ThreadPoolExecutor(8) as pool:
        codes = list(pool.map(lambda i: app_client.post("/auth/signup", json={"email": f"u{i}@example.com", "password": "correct horse"}).status_code, range(8)))
    assert sorted(codes) == [201] + [403] * 7
    assert app_client.get("/health").json()["signup_open"] is False


def test_extra_accounts_do_not_beat_the_server_cap(client, bob_headers, monkeypatch):
    from app import config

    monkeypatch.setattr(config, "MAX_JOBS_PER_DAY_TOTAL", 2)
    send = lambda **k: client.post("/upload-url", json={"url": "https://example.com/a"}, **k).status_code
    assert [send(), send(), send(headers=bob_headers)] == [202, 202, 429]


def test_forwarded_ip_cannot_be_forged(app_client, monkeypatch):
    from starlette.requests import Request

    from app import auth, config

    req = Request({"type": "http", "client": ("10.0.0.1", 1), "headers": [(b"x-forwarded-for", b"6.6.6.6, 203.0.113.9")]})
    assert auth.client_ip(req) == "10.0.0.1"
    monkeypatch.setattr(config, "TRUSTED_PROXY_HOPS", 1)
    assert auth.client_ip(req) == "203.0.113.9"


# ---------------------------------------------------------------- direct links (SSRF)

@pytest.fixture
def web(monkeypatch):
    """Two local servers: a 'public' site the checker is told to trust, and an 'internal' one it isn't."""
    import socket
    import threading
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    from app.pipeline import download as dl

    hits = []

    class Handler(BaseHTTPRequestHandler):
        def do_HEAD(self):  # looks harmless to anything that checks with HEAD first
            self.send_response(200)
            self.end_headers()

        def do_GET(self):
            hits.append((self.headers["Host"], self.path))
            if self.path.startswith("/evil"):
                self.send_response(302)
                self.send_header("Location", "http://internal.test/secret.mp4")
                self.end_headers()
            elif self.path.startswith("/hop"):
                self.send_response(302)
                self.send_header("Location", "/ok.mp4?token=a b")
                self.end_headers()
            else:
                self.send_response(200)
                self.send_header("Content-Length", "2000000" if "short" not in self.path else "3000000")
                self.end_headers()
                self.wfile.write(b"x" * 2_000_000)

        def log_message(self, *a):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    real_connect, real_lookup = socket.create_connection, socket.getaddrinfo
    addresses = {"public.test": "93.184.216.34", "internal.test": "169.254.169.254"}
    connected = []

    def lookup(host, *a, **k):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (addresses[host], 0))] if host in addresses else real_lookup(host, *a, **k)

    def connect(addr, timeout=None, **k):
        connected.append(addr[0])
        return real_connect(server.server_address, timeout)

    monkeypatch.setattr(dl.socket, "getaddrinfo", lookup)
    monkeypatch.setattr(dl.socket, "create_connection", connect)
    yield dl, hits, connected
    server.shutdown()


def test_direct_download_follows_safe_redirects(web, tmp_path):
    dl, hits, connected = web
    path, title = dl.download_media("http://public.test/hop/Week%201.MP4", tmp_path / "job", max_mb=5)
    assert path == tmp_path / "job.mp4" and path.stat().st_size == 2_000_000 and title == "Week 1.mp4"
    assert set(connected) == {"93.184.216.34"}  # connected to the checked address, not a fresh lookup
    assert hits[-1] == ("public.test", "/ok.mp4?token=a%20b")


def test_direct_download_refuses_redirect_to_internal_address(web, tmp_path):
    dl, hits, connected = web
    with pytest.raises(dl.DownloadError, match="private or local"):
        dl.download_media("http://public.test/evil.mp4", tmp_path / "job", max_mb=5)
    assert connected == ["93.184.216.34"] and not list(tmp_path.iterdir())


def test_direct_download_enforces_size_and_length(web, tmp_path):
    dl, *_ = web
    with pytest.raises(dl.DownloadError, match="1 MB limit"):
        dl.download_media("http://public.test/big.mp4", tmp_path / "job", max_mb=1)
    with pytest.raises(dl.DownloadError):
        dl.download_media("http://public.test/short.mp4", tmp_path / "job", max_mb=5)
    assert not list(tmp_path.iterdir())
