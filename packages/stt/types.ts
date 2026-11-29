/**
 * @lightstart/stt: public type declarations.
 */

/** One word with its place in the recording, in seconds. */
export interface SttWord {
  text: string;
  start: number;
  end: number;
  confidence: number | null;
}

/** A run of words that belong together, with its place in the recording. */
export interface SttSegment {
  text: string;
  start: number;
  end: number;
  words: SttWord[];
}

/** What one transcription answers. */
export interface SttResult {
  text: string;
  segments: SttSegment[];
  words: SttWord[];
  duration: number;
  language: string | null;
  engine: string;
  backend: string | null;
}

/** A progress report: a model file downloading, a backend retry, or a chunk transcribed. */
export interface SttProgress {
  stage: "download" | "retry" | "transcribe" | "chunk" | string;
  file?: string;
  loaded?: number;
  total?: number;
  pct?: number;
  message?: string;
  chunk?: number;
  chunks?: number;
}

export type SttStatus = "idle" | "loading" | "ready" | "error" | "unavailable";

/** The audio a transcription takes: already 16 kHz PCM, or something to decode to it. */
export type SttAudio = Blob | ArrayBuffer | Float32Array;

/** How one transcription is run. */
export interface SttOptions {
  language?: string;
  model?: string;
  onProgress?: (progress: SttProgress) => void;
  /** How many seconds of audio one engine call sees; 30 by default. */
  chunkSeconds?: number;
  /** How many seconds neighbouring chunks share; 0 by default. */
  overlapSeconds?: number;
  /** How long a silence may be before words start a new segment; 0.8 by default. */
  gapSeconds?: number;
}

/** What `prepare` may report and answer. */
export interface SttPrepared {
  backend?: string | null;
}

export interface SttPrepareOptions {
  model?: string;
  onProgress?: (progress: SttProgress) => void;
}

export interface SttEngineTranscribeOptions {
  language?: string;
  model?: string;
  onProgress?: (progress: SttProgress) => void;
}

/** What an engine answers for one piece of audio: times are relative to that piece. */
export interface SttEngineResult {
  text: string;
  words?: SttWord[];
  segments?: SttSegment[];
  language?: string | null;
  backend?: string | null;
}

/** What a transcription host needs of a speech engine. */
export interface SttEngine {
  id: string;
  status(): SttStatus;
  prepare(options?: SttPrepareOptions): Promise<SttPrepared>;
  transcribe(pcm: Float32Array, options?: SttEngineTranscribeOptions): Promise<SttEngineResult>;
}

/** The public surface: one engine, chunked and merged. */
export interface Stt {
  transcribe(audio: SttAudio, options?: SttOptions): Promise<SttResult>;
  prepare(options?: SttPrepareOptions): Promise<SttPrepared>;
  status(): SttStatus;
}

/** One piece of audio and where it sits in the recording, in seconds. */
export interface AudioChunk {
  pcm: Float32Array;
  start: number;
  end: number;
}

export interface ChunkOptions {
  chunkSeconds?: number;
  overlapSeconds?: number;
}

export interface MergeOptions {
  gapSeconds?: number;
}

/** What the page sends the worker for one transcription. */
export interface SttTranscribePayload {
  pcm: Float32Array;
  language?: string;
  model?: string;
}

/** What the page sends the worker to warm a model. */
export interface SttPreparePayload {
  model?: string;
}
