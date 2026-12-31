"""
Standalone FastAPI + faster-whisper + native FFmpeg caption service.

Designed as an optional Python microservice paired with the Next.js proxy route
at `app/api/ai/transcribe-whisper/route.ts`.

Run locally:
    uvicorn main:app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import hmac
import os
import re
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

# ---------------------------------------------------------------------------
# Configuration (environment-driven, zero hardcoded secrets)
# ---------------------------------------------------------------------------

WHISPER_MODEL = os.getenv("WHISPER_MODEL", "base").strip() or "base"
WHISPER_DEVICE = os.getenv("WHISPER_DEVICE", "auto").strip() or "auto"
WHISPER_COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8").strip() or "int8"
WHISPER_API_KEY = os.getenv("WHISPER_API_KEY", "").strip()
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_BYTES", str(100 * 1024 * 1024)))
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
    if origin.strip()
]

ALLOWED_EXTENSIONS = {
    ".mp3",
    ".wav",
    ".m4a",
    ".mp4",
    ".ogg",
    ".oga",
    ".opus",
    ".flac",
    ".aac",
    ".webm",
    ".mov",
    ".mkv",
    ".avi",
}

LANGUAGE_RE = re.compile(r"^[a-zA-Z]{2,3}(?:-[a-zA-Z]{2,4})?$")

# ---------------------------------------------------------------------------
# Lazy Whisper model singleton (thread-safe)
# ---------------------------------------------------------------------------

_model_lock = threading.Lock()
_whisper_model: Any = None


def get_whisper_model() -> Any:
    global _whisper_model
    if _whisper_model is None:
        with _model_lock:
            if _whisper_model is None:
                from faster_whisper import WhisperModel  # type: ignore[import-untyped]

                _whisper_model = WhisperModel(
                    WHISPER_MODEL,
                    device=WHISPER_DEVICE,
                    compute_type=WHISPER_COMPUTE_TYPE,
                )
    return _whisper_model


# ---------------------------------------------------------------------------
# Timestamp & subtitle formatters
# ---------------------------------------------------------------------------


def _format_srt_time(seconds: float) -> str:
    ms_total = max(0, round(seconds * 1000))
    h, rem = divmod(ms_total, 3_600_000)
    m, rem = divmod(rem, 60_000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def _format_lrc_time(seconds: float) -> str:
    cs_total = max(0, round(seconds * 100))
    m, rem = divmod(cs_total, 6000)
    s, cs = divmod(rem, 100)
    return f"{m:02d}:{s:02d}.{cs:02d}"


def _build_srt(segments: list[dict[str, Any]]) -> str:
    blocks = [
        f"{idx}\n{_format_srt_time(seg['start'])} --> {_format_srt_time(seg['end'])}\n{seg['text']}"
        for idx, seg in enumerate(segments, start=1)
    ]
    return ("\n\n".join(blocks) + "\n") if blocks else ""


def _build_vtt(segments: list[dict[str, Any]]) -> str:
    blocks = [
        f"{_format_srt_time(seg['start']).replace(',', '.')} --> "
        f"{_format_srt_time(seg['end']).replace(',', '.')}\n{seg['text']}"
        for seg in segments
    ]
    return ("WEBVTT\n\n" + "\n\n".join(blocks) + "\n") if blocks else "WEBVTT\n"


def _build_lrc(segments: list[dict[str, Any]]) -> str:
    lines = [
        f"[{_format_lrc_time(seg['start'])}]{seg['text'].replace(chr(10), ' ')}"
        for seg in segments
    ]
    return ("\n".join(lines) + "\n") if lines else ""


# ---------------------------------------------------------------------------
# Auth dependency
# ---------------------------------------------------------------------------


def verify_api_key(authorization: str | None = Header(default=None)) -> None:
    if not WHISPER_API_KEY:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing bearer token.")
    provided = authorization[7:].strip()
    if not hmac.compare_digest(provided, WHISPER_API_KEY):
        raise HTTPException(status_code=403, detail="Invalid bearer token.")


# ---------------------------------------------------------------------------
# FastAPI app
# ---------------------------------------------------------------------------

app = FastAPI(
    title="Balu Tools — FastAPI Whisper Caption Service",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.get("/")
def root() -> dict[str, Any]:
    return {
        "ok": True,
        "service": "fastapi-whisper-captions",
        "endpoints": ["/health", "/transcribe", "/docs"],
    }


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "ok": True,
        "service": "fastapi-whisper-captions",
        "model": WHISPER_MODEL,
        "device": WHISPER_DEVICE,
        "ffmpeg": shutil.which("ffmpeg") is not None,
        "auth_required": bool(WHISPER_API_KEY),
    }


@app.post("/transcribe", dependencies=[Depends(verify_api_key)])
async def transcribe(
    file: UploadFile = File(...),
    language: str = Form(default=""),
    vad_filter: bool = Form(default=True),
) -> JSONResponse:
    if not shutil.which("ffmpeg"):
        raise HTTPException(status_code=500, detail="ffmpeg binary not found on server.")

    raw_ext = Path(file.filename or "audio.mp3").suffix.lower()
    if raw_ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file extension '{raw_ext or 'unknown'}'.",
        )

    lang_clean = language.strip()
    if lang_clean and lang_clean.lower() != "auto":
        if not LANGUAGE_RE.match(lang_clean):
            raise HTTPException(status_code=400, detail="Invalid language code hint.")
        lang_hint: str | None = lang_clean.split("-")[0].lower()
    else:
        lang_hint = None

    with tempfile.TemporaryDirectory(prefix="caption-") as tmp_dir:
        tmp_path = Path(tmp_dir)
        input_path = tmp_path / f"input{raw_ext}"
        wav_path = tmp_path / "speech.wav"

        # Stream upload to disk while enforcing size ceiling.
        bytes_written = 0
        with input_path.open("wb") as out_f:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                bytes_written += len(chunk)
                if bytes_written > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit.",
                    )
                out_f.write(chunk)

        if bytes_written == 0:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")

        # Convert safely to mono 16 kHz PCM WAV using native FFmpeg (no shell=True).
        proc = subprocess.run(
            [
                "ffmpeg",
                "-nostdin",
                "-y",
                "-i",
                str(input_path),
                "-vn",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-c:a",
                "pcm_s16le",
                str(wav_path),
            ],
            capture_output=True,
            text=True,
            timeout=180,
            check=False,
        )
        if proc.returncode != 0 or not wav_path.exists() or wav_path.stat().st_size == 0:
            raise HTTPException(
                status_code=422,
                detail="FFmpeg could not decode an audio track from the uploaded file.",
            )

        try:
            model = get_whisper_model()
            raw_segments, info = model.transcribe(
                str(wav_path),
                language=lang_hint,
                vad_filter=bool(vad_filter),
                beam_size=5,
                best_of=5,
                temperature=0.0,
                condition_on_previous_text=False,
                no_speech_threshold=0.6,
            )

            segments: list[dict[str, Any]] = []
            for seg in raw_segments:
                text = (seg.text or "").strip()
                if not text:
                    continue
                start = round(max(0.0, float(seg.start)), 3)
                end = round(max(start + 0.1, float(seg.end)), 3)
                segments.append({"start": start, "end": end, "text": text})
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=500,
                detail="Whisper transcription failed on the server.",
            ) from exc

        full_text = " ".join(seg["text"] for seg in segments).strip()
        return JSONResponse(
            {
                "ok": True,
                "model": f"faster-whisper-{WHISPER_MODEL}",
                "language": getattr(info, "language", "") or (lang_hint or ""),
                "duration": round(float(getattr(info, "duration", 0.0) or 0.0), 3),
                "text": full_text,
                "segments": segments,
                "srt": _build_srt(segments),
                "vtt": _build_vtt(segments),
                "lrc": _build_lrc(segments),
            }
        )
