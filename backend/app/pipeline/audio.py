import logging
import shutil
import subprocess
from pathlib import Path

log = logging.getLogger(__name__)

SUPPORTED_EXTENSIONS = {".mp3", ".mp4", ".wav", ".m4a", ".webm", ".mkv", ".mov", ".ogg", ".opus", ".flac", ".aac"}

# The extension is only a claim. ffmpeg detects the real format from the content, and some "formats" are playlists
# that make it open other files (ffconcat, HLS). Only real audio/video containers may be opened, local files only.
SAFE_INPUT = [
    "-protocol_whitelist", "file",
    "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,wav,mp3,ogg,flac,aac",
]
MAX_LECTURE_SECONDS = 8 * 3600  # 16 kHz WAV is ~115 MB/hour; stops a tiny file from expanding to fill the disk


class AudioExtractionError(RuntimeError):
    pass


def extract_audio(input_path: str | Path, output_path: str | Path) -> Path:
    """Extract/normalise audio to 16 kHz mono PCM WAV (Whisper's preferred input)."""
    if shutil.which("ffmpeg") is None:
        raise AudioExtractionError("ffmpeg not found on PATH")

    input_path = Path(input_path)
    output_path = Path(output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    result = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            *SAFE_INPUT, "-i", str(input_path),
            "-t", str(MAX_LECTURE_SECONDS),
            "-vn", "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le",
            str(output_path),
        ],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        log.warning("ffmpeg rejected %s: %s", input_path.name, result.stderr.strip())  # has server paths: log, don't show
        raise AudioExtractionError("Couldn't read audio from this file. Is it a real audio or video recording?")
    return output_path


def compress_audio(wav_path: str | Path, output_path: str | Path) -> Path:
    """Small AAC copy (~20 MB/hour) kept for in-app playback so the original upload can be deleted."""
    output_path = Path(output_path)
    result = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-i", str(wav_path),
            "-c:a", "aac", "-b:a", "48k", "-movflags", "+faststart",
            str(output_path),
        ],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise AudioExtractionError(result.stderr.strip() or "ffmpeg failed to compress audio")
    return output_path
