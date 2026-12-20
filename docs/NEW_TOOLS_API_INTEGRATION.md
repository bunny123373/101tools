# Balu Tools — 20-tool API integration plan

Target branch: `feature/api-integration`
Base: `main`
Hosting: Vercel / Next.js App Router
Policy: free-first, no fake outputs, preserve the existing 107-tool catalogue.

## Repository audit

The repository already has reusable infrastructure:
- Gemini client and model helpers: `lib/ai/gemini-stream.ts`
- AI provider abstraction: `lib/ai/provider.ts`
- AI image and vision routes: `app/api/ai/image/route.ts`, `app/api/ai/vision/route.ts`
- Audio transcription route: `app/api/tools/audio/transcribe/route.ts`
- Shared request validation, rate limits and error handling in the existing API helpers.
- Browser-side FFmpeg is already a dependency and Video to GIF is already implemented.

Do not duplicate these existing features:
- AI Background Remover already exists as `ai-background-remover`.
- Speech to Text already exists as `audio-to-text` (with a transcription API route).
- Video to GIF already exists as `video-to-gif`.
- AI Image Generator already exists as `ai-image-generator`.
- AI Image Upscaler already exists as `ai-image-upscaler`.
- Existing video tools include Video Compressor, Video Stabilizer is not present, Video to GIF, Video Frames, etc.
- Existing image tools include crop, resize, convert, watermark, metadata, etc.

The earlier proposed list contained duplicates. The 20 additions below are the deduplicated replacement scope.

## New tools to add

### Image
1. Passport Photo Maker — local Canvas API; presets, background, crop, print sheet. No API key.
2. Photo Colorizer — existing Gemini image-edit capability where supported; otherwise configurable image-edit provider. Must show setup-required when unavailable.
3. Image to 3D Converter — optional hosted 3D inference provider; no claim of free/unlimited processing.
4. Image to SVG Converter — local vectorization (Potrace/WASM or an explicit tracing engine); explain raster-to-vector limitations.

### Audio
5. AI Vocal Remover — Demucs-compatible hosted inference or self-hosted worker; large jobs must not run inside a short Vercel request.
6. Audio to MIDI Converter — Basic Pitch-compatible worker; validate file type and duration.
7. Audio Noise Reduction — local Web Audio/RNNoise/WASM where feasible; no upload by default.
8. Audio Pitch Changer — local Web Audio processing; preserve duration where supported.

### Video
9. AI Video Upscaler — external inference worker; use direct object-storage upload and asynchronous job polling.
10. Video Stabilizer — OpenCV/FFmpeg worker or browser WASM for short clips; disclose device limits.
11. Video Subtitle Translator — reuse existing Gemini client; validate subtitle size and preserve SRT/VTT timestamps.
12. Video Caption Generator — reuse existing transcription route, then generate captions; do not duplicate Speech to Text.

### AI
13. AI Music Generator — configurable provider adapter; expose setup-required until provider and billing limits are configured.
14. AI Logo Maker — reuse existing image generation route where possible; add logo-specific prompt presets and transparent-background handling only if supported.
15. AI Presentation Maker — local PptxGenJS generation from Gemini-produced outline; do not send generated files to a model.
16. AI Image to Video Generator — configurable asynchronous video-generation provider; direct uploads and polling required.

### Developer
17. Website Speed Checker — Google PageSpeed Insights API; validate public http/https URLs and block private/local IPs.
18. Meta Tags Generator — local deterministic generator; preview title, description, Open Graph and Twitter tags.
19. XML Sitemap Generator — server-side crawler with strict same-origin and SSRF protections; respect robots.txt and page limits.
20. Robots.txt Generator — local deterministic generator with preview and download.

## Provider and deployment rules

- Reuse `GEMINI_API_KEY` and the existing `@google/genai` dependency. Do not create a second Gemini client.
- PageSpeed key is optional for low-volume testing but should be configured for production quota management.
- Never expose secrets with a `NEXT_PUBLIC_` prefix.
- Heavy audio/video/3D inference must use an external worker or provider with asynchronous jobs and object storage; do not buffer long media in Vercel Functions.
- Local browser tools must not upload user files.
- Validate MIME type, actual file size, duration, URL scheme and URL destination server-side.
- Rate-limit all public endpoints and return honest `setup-required` / `501` responses when a provider is missing.
- Do not add tools to the public catalogue until their workspace and endpoint are wired and verified.
- Keep existing tool IDs and routes unchanged.

## Safe implementation sequence

1. Add deterministic local tools first: Passport Photo Maker, Image to SVG, Audio Noise Reduction, Audio Pitch Changer, Meta Tags Generator, Robots.txt Generator.
2. Add Gemini-backed Photo Colorizer (only if the configured model supports image editing), Subtitle Translator, Logo Maker, Presentation Maker.
3. Add PageSpeed Insights and a hardened same-origin Sitemap Generator.
4. Add external asynchronous workers for Image to 3D, Vocal Remover, Audio to MIDI, Video Upscaler, Video Stabilizer, AI Music and Image to Video.
5. Add Video Caption Generator by composing the existing transcription endpoint with the subtitle translator.
6. Run `npm run typecheck`, `npm run lint`, `npm run check:static`, and `npm run build` before opening a PR.

## Completion checklist

- [ ] Each tool has a registry definition and workspace.
- [ ] Every workspace has a real implementation, not a placeholder.
- [ ] Server-backed tools have validated, rate-limited API routes.
- [ ] Environment variables are documented and absent from client bundles.
- [ ] Local tools process files in-browser.
- [ ] Long-running tasks use async workers and object storage.
- [ ] All existing 107 tools continue to work.
- [ ] Typecheck, lint, static checks and production build pass.
- [ ] Preview deployment is tested before merge to main.
