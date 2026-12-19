"use strict";

(function (global) {
  const PRESETS = Object.freeze({
    "Country-Pop": {
      playbackRate: 1,
      width: 1.18,
      filters: [
        { type: "lowshelf", frequency: 130, gain: 1.5 },
        { type: "peaking", frequency: 3200, q: 0.9, gain: 3.5 },
      ],
      compressor: { threshold: -24, ratio: 3, attack: 0.012, release: 0.2 },
    },
    "Country-Rock": {
      playbackRate: 1,
      width: 1.08,
      filters: [
        { type: "lowshelf", frequency: 100, gain: -3 },
        { type: "peaking", frequency: 1050, q: 1, gain: 4 },
      ],
      drive: 1.7,
      compressor: { threshold: -21, ratio: 2.6, attack: 0.008, release: 0.16 },
    },
    Synthwave: {
      playbackRate: 0.96,
      width: 1.32,
      filters: [{ type: "highshelf", frequency: 7600, gain: 4 }],
      chorus: { rate: 0.7, depth: 0.0035 },
      delay: { time: 0.28, feedback: 0.22, mix: 0.2 },
      compressor: { threshold: -20, ratio: 2.5, attack: 0.01, release: 0.2 },
    },
    "Lo-Fi Chill": {
      playbackRate: 0.96,
      width: 1.08,
      filters: [
        { type: "lowpass", frequency: 7600, q: 0.7 },
        { type: "peaking", frequency: 430, q: 0.8, gain: 2 },
      ],
      drive: 1.35,
      crackle: 0.014,
      compressor: { threshold: -25, ratio: 2.1, attack: 0.02, release: 0.25 },
    },
    "Electro House": {
      playbackRate: 1,
      width: 1.16,
      filters: [
        { type: "lowshelf", frequency: 85, gain: 3.5 },
        { type: "highshelf", frequency: 9000, gain: 3 },
      ],
      pump: { rate: 2, depth: 0.42 },
      compressor: { threshold: -19, ratio: 4.5, attack: 0.004, release: 0.12 },
    },
    "Trap/808": {
      playbackRate: 1,
      width: 1.04,
      filters: [
        { type: "lowshelf", frequency: 82, gain: 8 },
        { type: "highshelf", frequency: 8500, gain: 4 },
      ],
      compressor: { threshold: -8, ratio: 16, attack: 0.002, release: 0.1 },
      limiter: true,
    },
    "Drum & Bass": {
      playbackRate: 1.12,
      width: 1.12,
      filters: [
        { type: "highpass", frequency: 48, q: 0.7 },
        { type: "peaking", frequency: 5700, q: 1, gain: 3.2 },
      ],
      compressor: { threshold: -18, ratio: 3.5, attack: 0.003, release: 0.1 },
    },
    "Acoustic Ballad": {
      playbackRate: 0.94,
      width: 1.12,
      filters: [
        { type: "lowshelf", frequency: 150, gain: 1.5 },
        { type: "peaking", frequency: 420, q: 0.8, gain: 2.5 },
        { type: "highshelf", frequency: 9000, gain: -1.5 },
      ],
      reverb: { seconds: 1.8, mix: 0.19 },
      compressor: { threshold: -25, ratio: 2, attack: 0.018, release: 0.28 },
    },
  });

  function parsePrompt(prompt, genre) {
    const preset = PRESETS[genre];
    if (!preset) throw new Error("Choose one of the listed remix genres.");

    const text = String(prompt || "").toLowerCase();
    const settings = {
      ...preset,
      filters: preset.filters.map((filter) => ({ ...filter })),
    };

    if (/\b(slower|slow(?:\s+down)?)\b/.test(text)) settings.playbackRate *= 0.9;
    if (/\b(faster|speed\s+up)\b/.test(text)) settings.playbackRate *= 1.1;
    if (/\b(bass|sub|808)\b/.test(text)) {
      settings.filters.push({ type: "lowshelf", frequency: 100, gain: 4 });
    }
    if (/\b(bright|brighter|treble)\b/.test(text)) {
      settings.filters.push({ type: "highshelf", frequency: 7600, gain: 3 });
    }
    if (/\b(dark|darker|mellow)\b/.test(text)) {
      settings.filters.push({ type: "lowpass", frequency: 7200, q: 0.7 });
    }
    if (/\b(reverb|echo|room)\b/.test(text)) {
      settings.reverb = settings.reverb
        ? { ...settings.reverb, mix: Math.min(0.42, settings.reverb.mix + 0.12) }
        : { seconds: 1.7, mix: 0.16 };
    }

    return settings;
  }

  async function render(file, genre, prompt, onProgress = () => {}) {
    const OfflineContext = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    if (!OfflineContext) {
      throw new Error("This device does not support offline audio rendering.");
    }

    onProgress("Decoding your track on this device…");
    const decodeContext = new OfflineContext(2, 1, 44100);
    const decoded = await decodeContext.decodeAudioData(await file.arrayBuffer());
    const settings = parsePrompt(prompt, genre);
    const sampleRate = Math.min(decoded.sampleRate, 44100);
    const duration = decoded.duration / settings.playbackRate;
    if (!Number.isFinite(duration) || duration <= 0 || duration > 900) {
      throw new Error("Local remixing supports tracks up to 15 minutes on this device.");
    }

    const tail = Math.max(
      settings.delay ? settings.delay.time * 5 : 0,
      settings.reverb ? settings.reverb.seconds : 0,
      0.1,
    );
    const frameCount = Math.ceil((duration + tail) * sampleRate);
    const context = new OfflineContext(2, frameCount, sampleRate);
    const source = context.createBufferSource();
    source.buffer = decoded;
    source.playbackRate.value = settings.playbackRate;

    let stage = source;
    if (settings.drive) {
      const shaper = context.createWaveShaper();
      shaper.curve = makeDriveCurve(settings.drive);
      shaper.oversample = "2x";
      stage.connect(shaper);
      stage = shaper;
    }
    for (const definition of settings.filters) {
      const filter = context.createBiquadFilter();
      filter.type = definition.type;
      filter.frequency.value = definition.frequency;
      if (definition.q !== undefined) filter.Q.value = definition.q;
      if (definition.gain !== undefined) filter.gain.value = definition.gain;
      stage.connect(filter);
      stage = filter;
    }

    if (settings.compressor) {
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = settings.compressor.threshold;
      compressor.ratio.value = settings.compressor.ratio;
      compressor.attack.value = settings.compressor.attack;
      compressor.release.value = settings.compressor.release;
      stage.connect(compressor);
      stage = compressor;
    }

    if (settings.width !== 1) stage = applyStereoWidth(context, stage, settings.width);

    const mix = context.createGain();
    stage.connect(mix);
    if (settings.delay) addDelay(context, stage, mix, settings.delay);
    if (settings.chorus) addChorus(context, stage, mix, settings.chorus);
    if (settings.reverb) addReverb(context, stage, mix, settings.reverb, sampleRate);
    if (settings.crackle) addCrackle(context, mix, settings.crackle, frameCount, sampleRate);
    if (settings.pump) automatePump(mix.gain, settings.pump, duration);

    const output = context.createGain();
    output.gain.value = 0.82;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = settings.limiter ? -5 : -1;
    limiter.knee.value = 0;
    limiter.ratio.value = settings.limiter ? 20 : 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;
    mix.connect(output);
    output.connect(limiter);
    limiter.connect(context.destination);

    onProgress("Rendering your genre preset…");
    source.start(0);
    const rendered = await context.startRendering();
    onProgress("Encoding an uncompressed WAV…");
    return encodeWav(rendered);
  }

  function applyStereoWidth(context, input, width) {
    const splitter = context.createChannelSplitter(2);
    const merger = context.createChannelMerger(2);
    const leftFromLeft = context.createGain();
    const leftFromRight = context.createGain();
    const rightFromLeft = context.createGain();
    const rightFromRight = context.createGain();

    leftFromLeft.gain.value = (1 + width) / 2;
    leftFromRight.gain.value = (1 - width) / 2;
    rightFromLeft.gain.value = (1 - width) / 2;
    rightFromRight.gain.value = (1 + width) / 2;

    input.connect(splitter);
    splitter.connect(leftFromLeft, 0);
    splitter.connect(leftFromRight, 1);
    splitter.connect(rightFromLeft, 0);
    splitter.connect(rightFromRight, 1);
    leftFromLeft.connect(merger, 0, 0);
    leftFromRight.connect(merger, 0, 0);
    rightFromLeft.connect(merger, 0, 1);
    rightFromRight.connect(merger, 0, 1);
    return merger;
  }

  function addDelay(context, input, mix, settings) {
    const delay = context.createDelay(2);
    delay.delayTime.value = settings.time;
    const feedback = context.createGain();
    feedback.gain.value = settings.feedback;
    const wet = context.createGain();
    wet.gain.value = settings.mix;
    input.connect(delay);
    delay.connect(wet);
    wet.connect(mix);
    delay.connect(feedback);
    feedback.connect(delay);
  }

  function addChorus(context, input, mix, settings) {
    const delay = context.createDelay(0.05);
    delay.delayTime.value = 0.018;
    const modulation = context.createOscillator();
    const depth = context.createGain();
    const wet = context.createGain();
    modulation.frequency.value = settings.rate;
    depth.gain.value = settings.depth;
    wet.gain.value = 0.24;
    modulation.connect(depth);
    depth.connect(delay.delayTime);
    input.connect(delay);
    delay.connect(wet);
    wet.connect(mix);
    modulation.start(0);
  }

  function addReverb(context, input, mix, settings, sampleRate) {
    const convolver = context.createConvolver();
    const impulseLength = Math.floor(settings.seconds * sampleRate);
    const impulse = context.createBuffer(2, impulseLength, sampleRate);
    let seed = 0x6d2b79f5;
    for (let channel = 0; channel < 2; channel += 1) {
      const samples = impulse.getChannelData(channel);
      for (let index = 0; index < impulseLength; index += 1) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const noise = (seed / 0xffffffff) * 2 - 1;
        const decay = Math.pow(1 - index / impulseLength, 2.5);
        samples[index] = noise * decay;
      }
    }
    convolver.buffer = impulse;
    const wet = context.createGain();
    wet.gain.value = settings.mix;
    input.connect(convolver);
    convolver.connect(wet);
    wet.connect(mix);
  }

  function addCrackle(context, mix, level, frameCount, sampleRate) {
    const length = Math.min(frameCount, sampleRate * 2);
    const buffer = context.createBuffer(1, length, sampleRate);
    const samples = buffer.getChannelData(0);
    let seed = 0x1234abcd;
    for (let index = 0; index < length; index += 1) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      if (seed % 1200 < 2) samples[index] = ((seed / 0xffffffff) * 2 - 1) * 0.7;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 2600;
    const gain = context.createGain();
    gain.gain.value = level;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(mix);
    source.start(0);
  }

  function automatePump(parameter, settings, duration) {
    const cycle = 1 / settings.rate;
    const steps = Math.ceil(duration / cycle);
    parameter.setValueAtTime(1 - settings.depth, 0);
    for (let index = 0; index < steps; index += 1) {
      const start = index * cycle;
      parameter.linearRampToValueAtTime(1, start + cycle * 0.32);
      parameter.setValueAtTime(1, start + cycle * 0.55);
      parameter.linearRampToValueAtTime(1 - settings.depth, start + cycle);
    }
  }

  function makeDriveCurve(amount) {
    const samples = 2048;
    const curve = new Float32Array(samples);
    const scale = 1 + amount * 2;
    const normalization = Math.tanh(scale);
    for (let index = 0; index < samples; index += 1) {
      const x = (index * 2) / (samples - 1) - 1;
      curve[index] = Math.tanh(scale * x) / normalization;
    }
    return curve;
  }

  function encodeWav(buffer) {
    const channels = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const bytesPerSample = 2;
    const blockAlign = channels * bytesPerSample;
    const dataSize = buffer.length * blockAlign;
    const array = new ArrayBuffer(44 + dataSize);
    const view = new DataView(array);
    writeAscii(view, 0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(view, 8, "WAVE");
    writeAscii(view, 12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeAscii(view, 36, "data");
    view.setUint32(40, dataSize, true);

    const channelData = Array.from({ length: channels }, (_, channel) => buffer.getChannelData(channel));
    let offset = 44;
    for (let frame = 0; frame < buffer.length; frame += 1) {
      for (let channel = 0; channel < channels; channel += 1) {
        const sample = Math.max(-1, Math.min(1, channelData[channel][frame]));
        const value = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
        view.setInt16(offset, value, true);
        offset += bytesPerSample;
      }
    }
    return new Blob([array], { type: "audio/wav" });
  }

  function writeAscii(view, offset, value) {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  }

  const api = Object.freeze({
    encodeWav,
    parsePrompt,
    render,
    genres: Object.freeze(Object.keys(PRESETS)),
  });
  global.RemixEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : window);
