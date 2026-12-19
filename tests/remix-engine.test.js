"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { encodeWav, parsePrompt, genres } = require("../www/remix-engine.js");
const { configureAndroidProject } = require("../scripts/configure-android.js");

function createAudioBuffer(channels, sampleRate = 44100) {
  const samples = channels.map((values) => Float32Array.from(values));
  return {
    numberOfChannels: samples.length,
    sampleRate,
    length: samples[0].length,
    getChannelData(channel) {
      return samples[channel];
    },
  };
}

test("provides a distinct local preset for each genre chip", () => {
  const parsed = genres.map((genre) => parsePrompt("", genre));
  assert.equal(genres.length, 8);
  assert.equal(new Set(parsed.map((preset) => JSON.stringify(preset))).size, 8);
});

test("prompt keywords adjust playback, EQ, and reverb", () => {
  const base = parsePrompt("", "Country-Pop");
  const tweaked = parsePrompt("slower, more bass, bright reverb", "Country-Pop");
  assert.ok(tweaked.playbackRate < base.playbackRate);
  assert.ok(tweaked.filters.length > base.filters.length);
  assert.ok(tweaked.reverb.mix > 0);
});

test("encodes rendered samples as interleaved 16-bit PCM WAV", async () => {
  const wav = encodeWav(createAudioBuffer([
    [-1, 0.5],
    [1, -0.5],
  ]));
  const bytes = await wav.arrayBuffer();
  const view = new DataView(bytes);
  assert.equal(wav.type, "audio/wav");
  assert.equal(String.fromCharCode(...new Uint8Array(bytes, 0, 4)), "RIFF");
  assert.equal(String.fromCharCode(...new Uint8Array(bytes, 8, 4)), "WAVE");
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getInt16(44, true), -32768);
  assert.equal(view.getInt16(46, true), 32767);
  assert.equal(view.getInt16(48, true), 16383);
  assert.equal(view.getInt16(50, true), -16384);
});

test("Android configuration permits cleartext only to loopback and is repeatable", () => {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), "remix-android-"));
  const manifestPath = path.join(projectRoot, "app", "src", "main", "AndroidManifest.xml");
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, '<manifest><application android:label="Remix"></application></manifest>');

  try {
    configureAndroidProject(projectRoot);
    configureAndroidProject(projectRoot);
    const manifest = fs.readFileSync(manifestPath, "utf8");
    const networkConfig = fs.readFileSync(
      path.join(projectRoot, "app", "src", "main", "res", "xml", "network_security_config.xml"),
      "utf8",
    );
    assert.equal((manifest.match(/networkSecurityConfig=/g) || []).length, 1);
    assert.match(networkConfig, /<base-config cleartextTrafficPermitted="false"/);
    assert.match(networkConfig, /<domain includeSubdomains="false">127\.0\.0\.1<\/domain>/);
    assert.match(networkConfig, /<domain includeSubdomains="false">localhost<\/domain>/);
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  }
});
