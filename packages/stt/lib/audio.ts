/**
 * @lightstart/stt/lib/audio: what a transcription needs of the audio, all at
 * 16 kHz: a linear resampler for PCM already in hand, and a decoder that
 * takes a `Blob` or an `ArrayBuffer` through the platform's `AudioContext`.
 */

import type { SttAudio } from "../types.ts";

export const TARGET_RATE = 16000;

type AudioContextConstructor = new () => AudioContext;

const audioContextConstructor = (): AudioContextConstructor | null => {
  const scope = globalThis as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
};

/** Resample mono PCM to `toRate` by linear interpolation. */
export const resample = (pcm: Float32Array, fromRate: number, toRate: number = TARGET_RATE): Float32Array => {
  if (fromRate <= 0 || toRate <= 0) throw new RangeError("a sample rate must be above zero");
  if (fromRate === toRate || pcm.length === 0) return pcm;
  const length = Math.max(1, Math.round((pcm.length * toRate) / fromRate));
  const out = new Float32Array(length);
  const step = fromRate / toRate;
  for (let index = 0; index < length; index += 1) {
    const at = index * step;
    const lower = Math.floor(at);
    const upper = Math.min(pcm.length - 1, lower + 1);
    const blend = at - lower;
    out[index] = (pcm[lower] ?? 0) * (1 - blend) + (pcm[upper] ?? 0) * blend;
  }
  return out;
};

/** Decode a `Blob` or an encoded `ArrayBuffer` and render it at 16 kHz mono. */
export const decodeToPcm16k = async (input: Blob | ArrayBuffer): Promise<Float32Array> => {
  const Constructor = audioContextConstructor();
  if (Constructor === null) throw new Error("stt: this runtime has no AudioContext");
  const context = new Constructor();
  try {
    const data = input instanceof Blob ? await input.arrayBuffer() : input;
    const decoded = await context.decodeAudioData(data);
    const length = Math.round(decoded.duration * TARGET_RATE);
    if (length === 0) return new Float32Array(0);
    const offline = new OfflineAudioContext(1, length, TARGET_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  } finally {
    context.close?.();
  }
};

/** Turn any accepted audio into 16 kHz PCM; a `Float32Array` is taken as already there. */
export const toPcm16k = async (audio: SttAudio): Promise<Float32Array> =>
  audio instanceof Float32Array ? audio : decodeToPcm16k(audio);
