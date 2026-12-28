import assert from "node:assert/strict";
import {
  buildFfmpegCaptionCommandPreview,
  buildOutputCaptionName,
  buildSpeechPrepArgs,
  formatLrc,
  formatLrcTimestamp,
  formatPlainText,
  formatSrt,
  formatSrtTimestamp,
  formatVtt,
  parseAnyCaptions,
  parseLrc,
  segmentsToCues,
  shiftCues,
  splitLongCues,
} from "../lib/tools/engines/audio-captions";

let passed = 0;

function run(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

run("buildSpeechPrepArgs builds mono 16kHz MP3 trim args", () => {
  const args = buildSpeechPrepArgs("in.mp3", "out.mp3", {
    startSec: 12.5,
    endSec: 42.5,
    bitrateKbps: 32,
  });
  assert.deepEqual(args, [
    "-ss",
    "12.500",
    "-i",
    "in.mp3",
    "-t",
    "30.000",
    "-vn",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "32k",
    "-map_metadata",
    "-1",
    "-y",
    "out.mp3",
  ]);
});

run("buildFfmpegCaptionCommandPreview formats ffmpeg and ffmpeg-skill commands", () => {
  const preview = buildFfmpegCaptionCommandPreview("my episode.mp3", "my-speech.mp3", {
    startSec: 5,
    endSec: 65,
    bitrateKbps: 48,
  });
  assert.match(preview.ffmpeg, /ffmpeg -ss 5\.000 -i "my episode\.mp3" -t 60\.000/);
  assert.match(preview.ffmpegSkill, /ffmpeg-skill edit "my episode\.mp3" -o "my episode\.srt" --captions auto/);
});

run("timestamp formatters produce valid SRT, VTT, and LRC timestamps", () => {
  assert.equal(formatSrtTimestamp(3661.234), "01:01:01,234");
  assert.equal(formatLrcTimestamp(65.45), "01:05.45");
});

run("segmentsToCues handles real segments and plain-text fallback", () => {
  const fromSegments = segmentsToCues([
    { start: 0, end: 2.5, text: "Hello world." },
    { start: 2.5, end: 5.0, text: "Second line." },
  ]);
  assert.equal(fromSegments.length, 2);
  assert.equal(fromSegments[1].endSec, 5);

  const fallback = segmentsToCues([], "First sentence. Second sentence!", 10);
  assert.equal(fallback.length, 2);
  assert.equal(fallback[0].startSec, 0);
  assert.ok(fallback[1].endSec >= 9.9);
});

run("shiftCues and splitLongCues adjust timing and line length cleanly", () => {
  const shifted = shiftCues([{ index: 1, startSec: 1, endSec: 4, text: "Test line" }], -2);
  assert.equal(shifted[0].startSec, 0);
  assert.equal(shifted[0].endSec, 2);

  const split = splitLongCues(
    [
      {
        index: 1,
        startSec: 0,
        endSec: 6,
        text: "This is a deliberately long subtitle sentence that should split neatly into smaller readable captions.",
      },
    ],
    34,
  );
  assert.ok(split.length >= 3);
  assert.equal(split[0].startSec, 0);
  assert.equal(split[split.length - 1].endSec, 6);
});

run("SRT, VTT, LRC, TXT export and LRC round-trip parsing", () => {
  const cues = [
    { index: 1, startSec: 0, endSec: 2.5, text: "Welcome to the show." },
    { index: 2, startSec: 2.5, endSec: 6.2, text: "Let us get started." },
  ];
  const srt = formatSrt(cues);
  const vtt = formatVtt(cues);
  const lrc = formatLrc(cues);
  const txt = formatPlainText(cues);

  assert.match(srt, /00:00:00,000 --> 00:00:02,500/);
  assert.match(vtt, /^WEBVTT\n\n00:00:00\.000 --> 00:00:02\.500/m);
  assert.match(lrc, /\[00:00\.00\]Welcome to the show\./);
  assert.equal(txt, "Welcome to the show.\nLet us get started.");

  const reparsedSrt = parseAnyCaptions(srt);
  const reparsedLrc = parseLrc(lrc, 3.7);
  assert.equal(reparsedSrt.length, 2);
  assert.equal(reparsedLrc.length, 2);
  assert.equal(reparsedLrc[1].text, "Let us get started.");
  assert.equal(buildOutputCaptionName("Podcast: Ep 1.mp3", "lrc"), "Podcast- Ep 1.lrc");
});

console.log(`\n${passed}/6 test groups passed.`);
