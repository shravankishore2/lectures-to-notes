"""Fetch a lecture from a URL (YouTube, most video/lecture sites, or a direct media link) via yt-dlp."""

import http.client
import ipaddress
import logging
import socket
import ssl
import threading
import time
from collections.abc import Callable
from pathlib import Path
import urllib.parse
from urllib.parse import urlparse

log = logging.getLogger(__name__)

MAX_TITLE_LEN = 120
MAX_REDIRECTS = 5
CONNECT_TIMEOUT = 20
MAX_DOWNLOAD_SECONDS = 30 * 60  # a server that drips bytes would otherwise hold the only worker forever
MEDIA_EXTENSIONS = (".mp4", ".mp3", ".m4a", ".wav", ".webm", ".mov", ".mkv", ".ogg", ".opus", ".flac", ".aac")


class DownloadError(RuntimeError):
    pass


def validate_url(url: str, resolve: bool = True) -> str:
    """Reject anything that isn't a public http(s) URL.

    The server fetches these links itself, so without this check a user could make it request internal
    services (localhost admin ports, cloud metadata at 169.254.169.254, the LAN, ...).
    """
    url = (url or "").strip()
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise DownloadError("Enter a valid http(s) link")
    if parsed.username or parsed.password:
        raise DownloadError("Links with embedded credentials aren't allowed")
    try:
        port = parsed.port
    except ValueError as e:
        raise DownloadError("Invalid port in link") from e
    if port not in (None, 80, 443):
        raise DownloadError("Only standard web ports (80/443) are allowed")
    if resolve:
        _require_public_host(parsed.hostname)
    return url


def _require_public_host(host: str) -> str:
    """Raise unless every address is public; returns one of them, so the caller can connect to exactly what was checked."""
    try:
        infos = socket.getaddrinfo(host, None, proto=socket.IPPROTO_TCP)
    except (socket.gaierror, UnicodeError) as e:
        raise DownloadError(f"Couldn't find the site '{host}'") from e
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%")[0])
        if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
            ip = ip.ipv4_mapped
        if not ip.is_global or ip.is_multicast:
            raise DownloadError("That link points to a private or local address, which isn't allowed")
    return infos[0][4][0]


def download_media(
    url: str,
    dest_stem: Path,
    max_mb: int | None = None,
    on_progress: Callable[[str], None] | None = None,
) -> tuple[Path, str]:
    """Download the best audio-only stream (or best available) to `<dest_stem>.<ext>`.

    Returns (path, display_name). We only need audio, so this is much smaller/faster than pulling video.
    """
    import yt_dlp  # lazy: heavy import, only needed for URL jobs

    report = on_progress or (lambda _m: None)
    dest_stem.parent.mkdir(parents=True, exist_ok=True)

    url = validate_url(url)  # re-check at download time: DNS may have changed since the job was queued
    if is_direct_media(url):
        return _download_direct(url, dest_stem, max_mb, report)

    deadline = time.monotonic() + MAX_DOWNLOAD_SECONDS

    def hook(d):
        if d.get("status") == "downloading":
            # max_filesize only covers plain HTTP files; HLS/DASH arrive in fragments that yt-dlp never adds up.
            if max_mb and (d.get("downloaded_bytes") or 0) > max_mb * 1024 * 1024:
                raise DownloadError(f"Download exceeds the {max_mb} MB limit")
            if time.monotonic() > deadline:
                raise DownloadError("Download took too long")
            report(format_progress(d))
        elif d.get("status") == "finished":
            report("Download complete")

    def refuse_live(info, *, incomplete=False):
        # yt-dlp records live streams with an ffmpeg process that never calls the hook: no limit and no cancel.
        if info.get("is_live") or info.get("live_status") in ("is_live", "is_upcoming"):
            raise DownloadError("That's a live stream. Paste the link to the recording once it has ended.")

    opts = {
        "format": "bestaudio/best",
        "outtmpl": f"{dest_stem}.%(ext)s",
        "noplaylist": True,
        "playlist_items": "1",  # a playlist link means its first lecture, not a crawl of all of them
        "match_filter": refuse_live,
        "hls_prefer_native": True,  # keep HLS inside yt-dlp, where the hook runs
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,  # we report progress via the hook; keep yt-dlp's own bar out of server logs
        "progress_hooks": [hook],
        "restrictfilenames": True,
        # Only known-site extractors (YouTube, Vimeo, ...). The generic extractor fetches arbitrary pages and
        # follows redirects, which would bypass validate_url; direct media links go through _download_direct.
        "allowed_extractors": ["default", "-generic"],
    }
    if max_mb:
        opts["max_filesize"] = max_mb * 1024 * 1024

    class PublicOnly(yt_dlp.YoutubeDL):
        def urlopen(self, req):  # extractors can hand back any media URL, e.g. a podcast host's
            _require_public_host(urlparse(req if isinstance(req, str) else req.url).hostname or "")
            return super().urlopen(req)

    try:
        with PublicOnly(opts) as ydl:
            info = ydl.extract_info(url, download=True)
            if info.get("entries"):
                info = info["entries"][0]
            path = Path(ydl.prepare_filename(info))
    except yt_dlp.utils.DownloadError as e:
        msg = _clean_ytdlp_message(str(e))
        if "Unsupported URL" in msg or "No suitable extractor" in msg:
            msg = "That site isn't supported. Try a YouTube/Vimeo/lecture-platform link, or a direct link to an .mp4/.mp3 file."
        raise DownloadError(msg) from e

    if not path.exists():
        # e.g. max_filesize hit: yt-dlp skips silently
        raise DownloadError(f"Download failed or exceeded the {max_mb} MB limit")

    title = (info.get("title") or urlparse(url).netloc or "lecture")[:MAX_TITLE_LEN]
    return path, f"{title}{path.suffix}"


def is_direct_media(url: str) -> bool:
    return urlparse(url).path.lower().endswith(MEDIA_EXTENSIONS)


def _open_pinned(url: str) -> tuple[http.client.HTTPConnection, http.client.HTTPResponse]:
    """GET one URL without following redirects, connected to the very address that passed the public-IP check.

    Checking a hostname and then letting an HTTP library resolve it again leaves a gap: the second lookup
    can return an internal address (DNS rebinding).
    """
    validate_url(url, resolve=False)
    parsed = urlparse(url)
    ip = _require_public_host(parsed.hostname)
    https = parsed.scheme == "https"
    port = parsed.port or (443 if https else 80)
    sock = socket.create_connection((ip, port), timeout=CONNECT_TIMEOUT)
    # That timeout is per read, so reply headers sent one byte at a time need a hard stop as well.
    hang_up = threading.Timer(CONNECT_TIMEOUT, lambda: sock.shutdown(socket.SHUT_RDWR))
    hang_up.start()
    try:
        if https:
            sock = ssl.create_default_context().wrap_socket(sock, server_hostname=parsed.hostname)
        conn = http.client.HTTPConnection(parsed.hostname, port, timeout=CONNECT_TIMEOUT)
        conn.sock = sock  # already connected (and TLS-wrapped); http.client only speaks HTTP over it
        conn.auto_open = 0  # never reconnect by name
        target = urllib.parse.quote(parsed.path or "/", safe="/%:@!$&'()*+,;=~") + (
            "?" + urllib.parse.quote(parsed.query, safe="/%:@!$&'()*+,;=~?") if parsed.query else ""
        )
        host = f"[{parsed.hostname}]" if ":" in parsed.hostname else parsed.hostname
        conn.request("GET", target, headers={"Host": host, "User-Agent": "Mozilla/5.0 lecture-to-notes", "Accept-Encoding": "identity"})
        return conn, conn.getresponse()
    except BaseException:
        sock.close()
        raise
    finally:
        hang_up.cancel()


def _download_direct(url: str, dest_stem: Path, max_mb: int | None, report: Callable[[str], None]) -> tuple[Path, str]:
    """Download a direct media link. Every redirect hop is validated on the real GET, not on an earlier HEAD."""
    name = Path(urllib.parse.unquote(urlparse(url).path))
    path = Path(f"{dest_stem}{name.suffix.lower()}")
    limit = max_mb * 1024 * 1024 if max_mb else None
    deadline = time.monotonic() + MAX_DOWNLOAD_SECONDS
    try:
        for _ in range(MAX_REDIRECTS + 1):
            conn, res = _open_pinned(url)
            try:
                if res.status in (301, 302, 303, 307, 308) and res.headers.get("Location"):
                    url = urllib.parse.urljoin(url, res.headers["Location"])
                    continue
                if res.status != 200:
                    raise DownloadError(f"That link returned an error ({res.status})")
                total = res.length  # None when the server doesn't say
                if limit and total and total > limit:
                    raise DownloadError(f"Download exceeds the {max_mb} MB limit")
                done, last = 0, 0.0
                with path.open("wb") as f:
                    while chunk := res.read1(256 * 1024):  # read() would wait for all 256 KB before the deadline is checked
                        done += len(chunk)
                        if limit and done > limit:
                            raise DownloadError(f"Download exceeds the {max_mb} MB limit")
                        now = time.monotonic()
                        if now > deadline:
                            raise DownloadError("Download took too long")
                        f.write(chunk)
                        if now - last > 1:
                            report(format_progress({"downloaded_bytes": done, "total_bytes": total}))
                            last = now
                if not done or (total and done < total):
                    raise DownloadError("The download was cut short. Try again.")
                report("Download complete")
                return path, f"{(name.stem or 'lecture')[:MAX_TITLE_LEN]}{path.suffix}"
            finally:
                conn.close()
        raise DownloadError("Too many redirects")
    except (OSError, http.client.HTTPException) as e:
        path.unlink(missing_ok=True)
        log.warning("direct download failed: %s", e)
        raise DownloadError("Couldn't download from that link") from e
    except BaseException:  # over the limit, cancelled, ...
        path.unlink(missing_ok=True)
        raise


def format_progress(d: dict) -> str:
    """Build a plain-text progress line from yt-dlp's raw numbers.

    yt-dlp's `_percent_str` / `_eta_str` fields are pre-coloured with ANSI escape codes for terminals,
    so we never use them — only the numeric fields.
    """
    done = d.get("downloaded_bytes") or 0
    total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
    parts = ["Downloading"]
    if total:
        parts.append(f"{done / total * 100:.0f}%")
        parts.append(f"({done / 1_048_576:.1f} / {total / 1_048_576:.1f} MB)")
    elif done:
        parts.append(f"{done / 1_048_576:.1f} MB")
    eta = d.get("eta")
    if isinstance(eta, (int, float)) and eta > 0:
        parts.append(f"· {int(eta // 60)}m {int(eta % 60):02d}s left" if eta >= 60 else f"· {int(eta)}s left")
    return " ".join(parts)


def _clean_ytdlp_message(msg: str) -> str:
    return msg.replace("ERROR: ", "").split("\n")[0]


def is_youtube(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return host == "youtu.be" or host == "youtube.com" or host.endswith(".youtube.com")


def youtube_id(url: str) -> str | None:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if host == "youtu.be":
        return parsed.path.strip("/").split("/")[0] or None
    if is_youtube(url):
        if parsed.path.startswith(("/shorts/", "/embed/", "/live/")):
            return parsed.path.split("/")[2] or None
        return urllib.parse.parse_qs(parsed.query).get("v", [None])[0]
    return None
