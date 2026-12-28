# FastAPI Whisper Caption Service

Optional standalone **Python + FastAPI + `faster-whisper` + native FFmpeg** backend for generating timestamped captions (`.SRT`, `.VTT`, `.LRC`, `.TXT`) from MP3 and other audio/video files.

The Next.js app connects to this service through `POST /api/ai/transcribe-whisper` using server-side environment variables.

## 1. Run locally

Requires Python 3.10+ and `ffmpeg` installed on your machine.

```bash
cd services/fastapi-captions
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

export WHISPER_MODEL=base            # tiny | base | small | medium | large-v3
export WHISPER_API_KEY=change-me     # optional shared bearer token
uvicorn main:app --host 0.0.0.0 --port 8000
```

Check health:

```bash
curl http://127.0.0.1:8000/health
```

## 2. Run with Docker

```bash
cd services/fastapi-captions
docker build -t balu-whisper-captions .
docker run --rm -p 8000:8000 \
  -e WHISPER_MODEL=small \
  -e WHISPER_API_KEY=your-secret-token \
  balu-whisper-captions
```

For NVIDIA GPUs, switch to `WHISPER_DEVICE=cuda` and `WHISPER_COMPUTE_TYPE=float16` on a CUDA base image.

## 3. Connect to Balu Tools (Next.js)

Set these **server-only** environment variables in your deployment (never prefix with `NEXT_PUBLIC_`):

```env
WHISPER_API_URL=https://your-fastapi-host.example.com
WHISPER_API_KEY=your-secret-token
```

Once configured, open **`/tools/audio/caption-generator`**, switch the engine to **FastAPI Whisper**, and click **Generate captions**.

## Endpoints

- `GET /health` — returns model, device, FFmpeg availability, and auth requirement
- `POST /transcribe` — multipart form fields:
  - `file`: audio or video file (max 100 MB by default)
  - `language`: optional ISO code hint (e.g. `en`, `es`, `ta`, `hi`)
  - `vad_filter`: `true` / `false` (default `true`)
