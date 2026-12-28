import assert from "node:assert/strict";
import {
  buildAtempoChain,
  buildLoudnormPass1Args,
  buildLoudnormPass2Args,
  buildShortsReframeArgs,
  buildVideoEditArgs,
  parseLoudnormJson,
  probeMediaLog,
} from "../lib/tools/engines/ffmpeg-edit";
import {
  findActiveCue,
  parseCueTimestamp,
  parseSubtitles,
} from "../lib/tools/engines/subtitle-burn";

function run() {
  // 1. atempo chaining across FFmpeg [0.5, 2.0] stage bounds
  assert.deepEqual(buildAtempoChain(1), []);
  assert.deepEqual(buildAtempoChain(1.5), ["atempo=1.5"]);
  assert.deepEqual(buildAtempoChain(4), ["atempo=2", "atempo=2"]);
  assert.deepEqual(buildAtempoChain(0.25), ["atempo=0.5", "atempo=0.5"]);

  // 2. Single-pass video edit args include seek, trim, filters, speed, fade, loudnorm, and mp4 flags
  const editArgs = buildVideoEditArgs("in.mov", "out.mp4", {
    startSec: 2,
    endSec: 12,
    sourceDurationSec: 20,
    aspect: "9:16",
    maxWidth: 1080,
    rotate: 90,
    flipH: true,
    speed: 2,
    fadeInSec: 0.5,
    fadeOutSec: 1,
    look: "grayscale",
    audioMode: "loudnorm",
    quality: "high",
  });
  assert.equal(editArgs[0], "-ss");
  assert.equal(editArgs[1], "2.000");
  assert.ok(editArgs.includes("-t") && editArgs.includes("10.000"));
  assert.ok(editArgs.includes("-vf"));
  const vf = editArgs[editArgs.indexOf("-vf") + 1] ?? "";
  assert.ok(vf.includes("transpose=1"));
  assert.ok(vf.includes("hflip"));
  assert.ok(vf.includes("hue=s=0"));
  assert.ok(vf.includes("setpts=PTS/2"));
  assert.ok(vf.includes("fade=t=in:st=0:d=0.5"));
  assert.ok(vf.includes("fade=t=out:st=4:d=1"));
  const af = editArgs[editArgs.indexOf("-af") + 1] ?? "";
  assert.ok(af.includes("atempo=2"));
  assert.ok(af.includes("loudnorm=I=-14:TP=-1.5:LRA=11"));
  assert.ok(editArgs.includes("+faststart"));

  // Muted single-pass omits audio encoder and adds -an
  const mutedArgs = buildVideoEditArgs("in.mp4", "out.mp4", { audioMode: "mute" });
  assert.ok(mutedArgs.includes("-an"));
  assert.ok(!mutedArgs.includes("-c:a"));

  // 3. Shorts 9:16 blur-fill, crop-center, and pad-solid
  const blurArgs = buildShortsReframeArgs("in.mp4", "out.mp4", {
    mode: "blur-fill",
    resolution: "1080x1920",
    blurStrength: 22,
    normalizeAudio: true,
  });
  assert.ok(blurArgs.includes("-filter_complex"));
  assert.ok(blurArgs[blurArgs.indexOf("-filter_complex") + 1]?.includes("boxblur=22:2"));
  assert.ok(blurArgs.includes("loudnorm=I=-14:TP=-1.5:LRA=11"));

  const padArgs = buildShortsReframeArgs("in.mp4", "out.mp4", {
    mode: "pad-solid",
    resolution: "720x1280",
    padColor: "#112233",
    normalizeAudio: false,
  });
  assert.ok(padArgs[padArgs.indexOf("-vf") + 1]?.includes("color=0x112233"));
  assert.ok(!padArgs.includes("loudnorm=I=-14:TP=-1.5:LRA=11"));

  // 4. Two-pass EBU R128 loudness args + JSON parsing
  const pass1 = buildLoudnormPass1Args("in.wav", { targetI: -16, targetTp: -1.5, targetLra: 9 });
  assert.ok(pass1[pass1.indexOf("-af") + 1]?.includes("I=-16:TP=-1.5:LRA=9:print_format=json"));

  const sampleLog = `
    [Parsed_loudnorm_0 @ 0x1]
    {
      "input_i" : "-21.40",
      "input_tp" : "-3.10",
      "input_lra" : "8.20",
      "input_thresh" : "-31.50",
      "output_i" : "-16.05",
      "output_tp" : "-1.50",
      "output_lra" : "7.80",
      "output_thresh" : "-26.10",
      "normalization_type" : "linear",
      "target_offset" : "0.05"
    }
  `;
  const parsedLoudnorm = parseLoudnormJson(sampleLog);
  assert.ok(parsedLoudnorm !== null);
  assert.equal(parsedLoudnorm.inputI, -21.4);
  assert.equal(parsedLoudnorm.outputI, -16.05);
  assert.equal(parsedLoudnorm.normalizationType, "linear");

  const pass2 = buildLoudnormPass2Args("in.wav", "out.mp3", parsedLoudnorm, {
    targetI: -16,
    targetTp: -1.5,
    targetLra: 9,
    format: "mp3",
    bitrateKbps: 256,
  });
  assert.ok(pass2[pass2.indexOf("-af") + 1]?.includes("measured_I=-21.4"));
  assert.ok(pass2[pass2.indexOf("-af") + 1]?.includes("linear=true"));
  assert.ok(pass2.includes("256k"));

  // 5. Probe log parsing
  const probe = probeMediaLog(`
    Duration: 00:01:23.50, start: 0.000000, bitrate: 1500 kb/s
    Stream #0:0(und): Video: h264, yuv420p, 1920x1080 [SAR 1:1 DAR 16:9], 30 fps
    Stream #0:1(und): Audio: aac, 48000 Hz, stereo, fltp
  `);
  assert.equal(probe.width, 1920);
  assert.equal(probe.height, 1080);
  assert.equal(probe.fps, 30);
  assert.equal(probe.durationSec, 83.5);
  assert.equal(probe.audioSampleRateHz, 48000);
  assert.equal(probe.audioChannels, "stereo");

  // 6. Subtitle parsing (.SRT + .VTT)
  assert.equal(parseCueTimestamp("00:01:02,500"), 62.5);
  assert.equal(parseCueTimestamp("01:02.250"), 62.25);

  const srtCues = parseSubtitles(`1
00:00:01,000 --> 00:00:03,500
Hello <i>world</i>

2
00:00:04,000 --> 00:00:06,000
Second line`);
  assert.equal(srtCues.length, 2);
  assert.equal(srtCues[0]?.text, "Hello world");
  assert.equal(findActiveCue(srtCues, 2.0)?.index, 1);
  assert.equal(findActiveCue(srtCues, 3.8), null);

  const vttCues = parseSubtitles(`WEBVTT

NOTE comment ignored

00:00.000 --> 00:02.500 align:center
Opening caption`);
  assert.equal(vttCues.length, 1);
  assert.equal(vttCues[0]?.endSec, 2.5);

  console.log("All FFmpeg edit & subtitle unit tests passed (6/6 groups).");
}

run();
