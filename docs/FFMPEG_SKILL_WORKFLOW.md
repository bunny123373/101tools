# Local Video Editing Workflow with `ffmpeg-skill`

This guide aligns with [`kajisho5/ffmpeg-skill`](https://github.com/kajisho5/ffmpeg-skill/blob/main/skills/ffmpeg-skill/SKILL.md) so you can use its real CLI/agent commands locally alongside the browser tools built into this app.

## Browser tools vs. local `ffmpeg-skill`

| Aspect | Balu Tools (Browser) | Local `ffmpeg-skill` (Desktop) |
| :--- | :--- | :--- |
| Privacy | 100% local in browser tab | 100% local on your machine |
| File size limit | Up to 300 MB (tab memory) | Limited only by disk space |
| Speed | Single-threaded FFmpeg.wasm / Canvas | Native multi-threaded FFmpeg |
| Setup | None | Node.js, Python 3, native `ffmpeg` |
| Speech / auto-captions | Separate subtitle tools | Built-in (`--captions auto`, `--no-ums`) after `ffmpeg-skill setup speech` |

## Setup

Run directly with `npx -y ffmpeg-skill`, or install it for your coding agent (Claude Code, Cursor, Codex, Gemini CLI, etc.):

```bash
npx ffmpeg-skill setup
# Optional (for auto-captions and filler/um removal):
ffmpeg-skill setup speech
```

## Core `ffmpeg-skill` command syntax

Put everything requested into **one** call — `ffmpeg-skill` checks its own output and reports size, length, and check results automatically.

### 1. Single-pass editing (`edit`)

```bash
ffmpeg-skill edit IN... -o OUT [options]
```

Common options from `SKILL.md` (the output extension decides the format: `mp4`, `mov`, `mkv`, `webm`, `gif`, `jpg`, `png`, `mp3`, `m4a`, `wav`, `srt`, `vtt`, `txt`):

- **Cut & join:** `--from 0:10 --to 0:40`, `--first 15`, `--last 5`, `--cut 12-15`, `--only 0:05-0:09,1:00-1:04`, multiple inputs with `a.mp4@5-12`, `--crossfade 1`
- **Frame & aspect:** `--frame 9:16` (`1:1`, `4:5`, `16:9`) with face tracking, `--center`, `--focus left|30%|350,360`, `--bars`
- **Platform presets:** `--for tiktok|reels|shorts|x|linkedin|youtube`
- **Size & speed:** `--size 1280x720`, `720p`, `50%`, `--width 320`, `--max-mb 10`, `--smaller`, `--speed 2`
- **Picture & overlays:** `--rotate 90|270`, `--flip h`, `--fps 24`, `--grayscale`, `--brightness +10%`, `--contrast`, `--saturation`, `--fade 1`, `--fade-in 1`, `--fade-out 1`, `--title "TEXT"`, `--text "ANNA@1-4" --text-at bottom-left --text-color yellow`, `--logo logo.png --logo-at bottom-right`, `--behind beach.jpg`
- **Captions:** `--captions subs.srt`, `--captions auto`, `--captions-to out.srt|track`
- **Audio & silence:** `--no-pauses`, `--no-ums`, `--trim`, `--mute`, `--lufs -14`, `--clean`, `--gain 6`, `--sound-delay -0.2`, `--audio new.wav`, `--music song.mp3`
- **Metadata & chapters:** `--chapters "0:00 Intro, 0:20 Talk"`, `--tag artist=Anna`, `--no-tags`

Example:

```bash
ffmpeg-skill edit talk.mp4 -o out.mp4 --from 0:10 --to 0:40 --frame 9:16 --captions auto --lufs -14
```

### 2. Talking-head shorts (`make short`)

```bash
ffmpeg-skill make short talk.mp4 --for shorts --title "What it is about"
```

Removes pauses and filler words, tracks the face, highlights spoken words, and normalizes loudness. Supports `--keep`, `--only`, `--take-out`, `--fix HEARD=RIGHT`, `--max-seconds`, `--who left|right`, and `--page` (outputs an interactive review HTML file).

### 3. Specialized single-purpose tools (41 total)

- `ffmpeg-skill redact IN -o OUT --x 300 --y 400 --width 120 --height 40` (blur region)
- `ffmpeg-skill speedramp IN -o OUT --speed 0.5 --start 4 --end 6`
- `ffmpeg-skill overlay SCREEN -o OUT --video FACE --position bottom-right --scale-percent 25`
- `ffmpeg-skill stabilize IN -o OUT` / `reverse` / `loop --times 3`
- `ffmpeg-skill grid A B C -o OUT --cols 2 --rows 2`
- `ffmpeg-skill cropdetect IN`
- `ffmpeg-skill` (lists all 41 tools) and `ffmpeg-skill NAME --help`

### 4. Inspection, verification, and dry-run proof

- `ffmpeg-skill check IN --platform youtube` (measures size, length, loudness; add `--content` to flag black, frozen, or silent segments)
- `ffmpeg-skill look IN` (12-frame contact sheet with timestamps; `--strip` creates a timeline strip marking scene changes)
- `ffmpeg-skill review IN` (browser review UI for manual edits)
- `ffmpeg-skill prove "ffmpeg -i in.mp4 ... out.mp4"` (dry-run proof checking streams, timing, geometry, and pitfalls before running raw FFmpeg)

### 5. Parallel / long-video workflows

- **Captions:** `ffmpeg-skill caption talk.mp4 --split 4 --part 3`, then `ffmpeg-skill caption talk.mp4 --merge -o talk.srt`
- **Long talks:** `ffmpeg-skill make short talk.mp4 --sentences --part 2/4`
- **Visual scan:** `ffmpeg-skill look IN --part 2/4`
- **Folders:** `ffmpeg-skill batch`

## Mapping to Balu Tools browser equivalents

| Local `ffmpeg-skill` workflow | Balu Tools browser equivalent | Route |
| :--- | :--- | :--- |
| `ffmpeg-skill edit ...` (trim, aspect, scale, rotate, flip, speed, fades, look, audio, no-tags) | Single-Pass Video Editor | `/tools/video/single-pass-editor` |
| `ffmpeg-skill edit --frame 9:16 --for shorts` | 9:16 Shorts Converter | `/tools/video/shorts-converter` |
| `ffmpeg-skill edit --captions subs.srt` | Video Caption Burner | `/tools/video/caption-burner` |
| `ffmpeg-skill edit talk.mp3 -o talk.srt --captions auto` | MP3 Caption Generator | `/tools/audio/caption-generator` |
| `ffmpeg-skill edit --lufs -14` (EBU R128 two-pass) | EBU R128 Loudness Normalizer | `/tools/audio/loudness-normalizer` |
| Existing browser helpers | Video Stabilizer, Video Speed, Video Cropper, Remove Silence, Audio Noise Reduction | `/tools/video` · `/tools/audio` |

## Safety & output conventions

- Existing files are only overwritten when `--overwrite` is passed.
- Any output line starting with `!` or `warning` flags an issue (sync drift, odd aspect, missing audio, clipping) to review before sharing.
