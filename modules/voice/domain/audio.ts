// Telephone audio: G.711 to linear PCM and back, rate conversion, voice activity and quality measures. Pure functions.
// Inside the platform audio is 16-bit mono PCM; the rate is named wherever it matters.

export const TELEPHONE_RATE = 8000;
export const SPEECH_RATE = 24000;
export const FRAME_SAMPLES = 160; // 20 ms at 8 kHz

const clamp = (v: number) => (v > 32767 ? 32767 : v < -32768 ? -32768 : v);

const MULAW = Int16Array.from({ length: 256 }, (_, byte) => {
  const v = ~byte & 0xff, exponent = (v >> 4) & 7;
  const magnitude = (((v & 0x0f) << 3) + 0x84 << exponent) - 0x84;
  return v & 0x80 ? -magnitude : magnitude;
});
export const mulawDecode = (bytes: Uint8Array): Int16Array => Int16Array.from(bytes, (b) => MULAW[b]!);

export function mulawEncode(pcm: Int16Array): Uint8Array {
  return Uint8Array.from(pcm, (sample) => {
    const sign = sample < 0 ? 0x80 : 0;
    const magnitude = Math.min(Math.abs(sample), 32635) + 0x84;
    let exponent = 7;
    for (let mask = 0x4000; (magnitude & mask) === 0 && exponent > 0; mask >>= 1) exponent--;
    return ~(sign | (exponent << 4) | ((magnitude >> (exponent + 3)) & 0x0f)) & 0xff;
  });
}

/** 8 kHz to 24 kHz: two points between each pair, on the straight line. `previous` joins one frame to the next. */
export function upsample3(pcm: Int16Array, previous = 0): Int16Array {
  const out = new Int16Array(pcm.length * 3);
  let last = previous;
  pcm.forEach((sample, i) => {
    out[i * 3] = Math.round(last + (sample - last) / 3);
    out[i * 3 + 1] = Math.round(last + (2 * (sample - last)) / 3);
    out[i * 3 + 2] = sample;
    last = sample;
  });
  return out;
}

// a windowed-sinc low-pass at 3.4 kHz for 24 kHz input: what is above would fold back as noise
const TAPS = (() => {
  const n = 31, cut = 3400 / SPEECH_RATE;
  const raw = Array.from({ length: n }, (_, i) => {
    const x = i - (n - 1) / 2;
    return (x === 0 ? 2 * cut : Math.sin(2 * Math.PI * cut * x) / (Math.PI * x)) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (n - 1)));
  });
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((t) => t / sum);
})();

/** 24 kHz to 8 kHz, keeping its filter history between chunks of any length. */
export function downsampler3(): (pcm: Int16Array) => Int16Array {
  let history = new Int16Array(TAPS.length - 1), phase = 0;
  return (pcm) => {
    const all = new Int16Array(history.length + pcm.length);
    all.set(history);
    all.set(pcm, history.length);
    const out: number[] = [];
    let i = phase;
    for (; i < pcm.length; i += 3) {
      let sum = 0;
      for (let t = 0; t < TAPS.length; t++) sum += TAPS[t]! * all[i + t]!;
      out.push(clamp(Math.round(sum)));
    }
    phase = i - pcm.length;
    history = all.slice(all.length - history.length);
    return Int16Array.from(out);
  };
}

export interface VadOptions {
  /** Loud enough relative to the noise floor to be speech. */
  ratio: number; minimumRms: number;
  /** Frames of speech before it counts, and of quiet before an utterance is over. */
  startFrames: number; endFrames: number;
}
export const VAD_DEFAULTS: VadOptions = { ratio: 3, minimumRms: 300, startFrames: 5, endFrames: 35 }; // 100 ms, 700 ms

const rms = (pcm: Int16Array) => Math.sqrt(pcm.reduce((a, v) => a + v * v, 0) / (pcm.length || 1));

/** Energy against an adapting noise floor. It says that there is sound like speech, never what was meant. */
export function voiceActivity(options: VadOptions = VAD_DEFAULTS) {
  let floor = 100, loud = 0, quiet = 0, speaking = false;
  return {
    push(frame: Int16Array): "started" | "ended" | null {
      const level = rms(frame);
      const voiced = level >= Math.max(options.minimumRms, floor * options.ratio);
      // the floor follows quiet quickly and loud slowly, so steady noise is learned and speech is not
      if (!speaking) floor += (level - floor) * (level < floor ? 0.2 : voiced ? 0.002 : 0.05);
      loud = voiced ? loud + 1 : 0;
      quiet = voiced ? 0 : quiet + 1;
      if (!speaking && loud >= options.startFrames) { speaking = true; return "started"; }
      if (speaking && quiet >= options.endFrames) { speaking = false; return "ended"; }
      return null;
    },
    get speaking() { return speaking; },
  };
}

export function audioStats() {
  const s = { frames: 0, speechFrames: 0, silentFrames: 0, clippedFrames: 0, dropped: 0, gaps: 0 };
  return {
    add(frame: Int16Array, speaking: boolean) {
      s.frames++;
      if (speaking) s.speechFrames++;
      if (rms(frame) < 50) s.silentFrames++;
      if (frame.reduce((n, v) => n + (Math.abs(v) >= 32000 ? 1 : 0), 0) > frame.length / 100) s.clippedFrames++;
    },
    drop: () => { s.dropped++; },
    gap: () => { s.gaps++; },
    values: () => ({ ...s }),
  };
}
