// ffi: native/ffi.json
/**
 * @file The C image decoder and its runDecoder binding: known pixels for
 * PNG, GIF, BMP and JPEG, area-averaged scaling that keeps the aspect ratio
 * and never enlarges, the header line and byte count, and each bad file's
 * short error without a crash.
 */
import { spawn } from "node:child_process";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { runDecoder } from "../decoder.ts";

class RunResult {
  code: number;
  out: Uint8Array;
  err: string;

  constructor(code: number, out: Uint8Array, err: string) {
    this.code = code;
    this.out = out;
    this.err = err;
  }
}

const joinBytes = (chunks: Uint8Array[]): Uint8Array => {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
};

const run = (command: string[], timeoutMs: number = 5000): Promise<RunResult> =>
  new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), { stdio: ["ignore", "pipe", "pipe"] });
    const out: Uint8Array[] = [];
    const err: Uint8Array[] = [];
    let settled = false;
    const finish = (result: RunResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
      }
      finish(new RunResult(1, new Uint8Array(0), "timed out"));
    }, timeoutMs);
    timer.unref();
    child.stdout!.on("data", (chunk: Buffer) => {
      out.push(chunk);
    });
    child.stderr!.on("data", (chunk: Buffer) => {
      err.push(chunk);
    });
    child.on("error", (error: Error) => {
      finish(new RunResult(127, new Uint8Array(0), error.message));
    });
    child.on("close", (code: number | null) => {
      const stderr = new TextDecoder().decode(joinBytes(err)).trim();
      finish(new RunResult(code === null ? 1 : code, joinBytes(out), stderr));
    });
  });

const fixture = (name: string): string => "test/fixtures/" + name;
const host = "native/out/image-host";

const selfArgs = (extra: string[]): string[] => {
  const script = process.argv[1];
  const base = script !== undefined && (script.endsWith(".js") || script.endsWith(".ts"))
    ? [process.execPath, "--import", "./native/tui-image-node.mjs", script]
    : [process.execPath];
  return base.concat(extra);
};

const decodeHost = (name: string, maxW: number, maxH: number): Promise<RunResult> => run([host, fixture(name), String(maxW), String(maxH)]);

const decodeRun = (name: string, maxW: number, maxH: number): Promise<RunResult> =>
  run(selfArgs(["--decode-image", fixture(name), String(maxW), String(maxH)]));

const headerOf = (out: Uint8Array): string => {
  let nl = -1;
  for (let i = 0; i < out.length; i++) {
    if (out[i] === 10) {
      nl = i;
      break;
    }
  }
  if (nl < 0) return "";
  return new TextDecoder().decode(out.subarray(0, nl));
};

const pixelsOf = (out: Uint8Array): Uint8Array => {
  for (let i = 0; i < out.length; i++) if (out[i] === 10) return out.subarray(i + 1);
  return new Uint8Array(0);
};

const bytesOf = (bytes: Uint8Array): string => {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i++) parts.push(String(bytes[i]));
  return parts.join(",");
};

const main = async (): Promise<void> => {
  const decodeAt = process.argv.indexOf("--decode-image");
  if (decodeAt >= 0) {
    const path = process.argv[decodeAt + 1] ?? "";
    const maxW = Number(process.argv[decodeAt + 2] ?? "0");
    const maxH = Number(process.argv[decodeAt + 3] ?? "0");
    runDecoder(path, maxW, maxH);
    process.exit(0);
  }

  const paint = await decodeHost("paint.png", 8, 8);
  eqn("png exit code", paint.code, 0);
  eq("png header", headerOf(paint.out), "2 4 2 4");
  eqn("png byte count", pixelsOf(paint.out).length, 2 * 4 * 4);
  eq(
    "png known pixels",
    bytesOf(pixelsOf(paint.out)),
    [
      255, 0, 0, 255, 255, 255, 255, 255,
      0, 0, 255, 255, 0, 0, 0, 255,
      0, 255, 0, 255, 0, 255, 255, 255,
      255, 255, 0, 255, 255, 0, 255, 255,
    ].join(","),
  );

  const viaRun = await decodeRun("paint.png", 8, 8);
  eqn("runDecoder exit code", viaRun.code, 0);
  eq("runDecoder writes the same header", headerOf(viaRun.out), "2 4 2 4");
  eq("runDecoder writes the same pixels", bytesOf(viaRun.out), bytesOf(paint.out));

  const reserved = await run([host, fixture("paint.png"), "8", "8", "reserve"]);
  eq("a process holding a large address space decodes too", reserved.err + bytesOf(reserved.out), bytesOf(paint.out));

  const scale2 = await decodeHost("scale.png", 2, 2);
  eq("scaling to 2x2 header", headerOf(scale2.out), "2 2 4 4");
  eq(
    "area averaging gives each quadrant's color",
    bytesOf(pixelsOf(scale2.out)),
    [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255].join(","),
  );

  const scaleRun = await decodeRun("scale.png", 2, 2);
  eq("runDecoder scales to the box it is given", headerOf(scaleRun.out), "2 2 4 4");
  eq("runDecoder scales to the same pixels", bytesOf(scaleRun.out), bytesOf(scale2.out));
  const scaleRow = await decodeRun("scale.png", 4, 1);
  eq("runDecoder keeps to the height too", headerOf(scaleRow.out), "1 1 4 4");

  const scale8 = await decodeHost("scale.png", 8, 8);
  eq("a small image is never enlarged", headerOf(scale8.out), "4 4 4 4");

  const narrow = await decodeHost("paint.png", 1, 100);
  eq("width alone keeps the aspect ratio", headerOf(narrow.out), "1 2 2 4");
  const short = await decodeHost("paint.png", 100, 2);
  eq("height alone keeps the aspect ratio", headerOf(short.out), "1 2 2 4");

  const alpha = await decodeHost("alpha.png", 2, 2);
  eq("alpha png header", headerOf(alpha.out), "2 2 2 2");
  eq(
    "alpha png keeps its channels",
    bytesOf(pixelsOf(alpha.out)),
    [255, 0, 0, 255, 0, 0, 255, 128, 0, 255, 0, 0, 255, 255, 255, 64].join(","),
  );

  const gif = await decodeHost("anim.gif", 2, 2);
  eq("gif header", headerOf(gif.out), "2 2 2 2");
  eq(
    "gif decodes the first frame",
    bytesOf(pixelsOf(gif.out)),
    [255, 0, 0, 255, 0, 0, 255, 255, 0, 255, 0, 255, 255, 255, 255, 255].join(","),
  );

  const bmp = await decodeHost("basic.bmp", 2, 2);
  eq("bmp header", headerOf(bmp.out), "2 2 2 2");
  eq(
    "bmp known pixels",
    bytesOf(pixelsOf(bmp.out)),
    [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255].join(","),
  );

  const jpg = await decodeHost("photo.jpg", 4, 4);
  eqn("jpeg exit code", jpg.code, 0);
  eq("jpeg header", headerOf(jpg.out), "4 4 4 4");
  const jpegPixels = pixelsOf(jpg.out);
  eqn("jpeg byte count", jpegPixels.length, 4 * 4 * 4);
  ok("jpeg decodes its color", jpegPixels[0] > 170 && jpegPixels[0] < 230 && jpegPixels[1] > 70 && jpegPixels[1] < 130 && jpegPixels[2] > 20 && jpegPixels[2] < 80);

  const missing = await decodeHost("missing.png", 8, 8);
  eqn("missing file fails", missing.code, 1);
  eq("missing file says not found", missing.err, "not found");
  const missingRun = await decodeRun("missing.png", 8, 8);
  eqn("runDecoder missing file fails", missingRun.code, 1);
  eq("runDecoder missing file says not found", missingRun.err, "not found");

  const huge = await decodeHost("huge.png", 8, 8);
  eqn("huge header fails", huge.code, 1);
  eq("huge header says too large", huge.err, "too large");
  const hugeRun = await decodeRun("huge.png", 8, 8);
  eqn("runDecoder huge header fails", hugeRun.code, 1);
  eq("runDecoder huge header says too large", hugeRun.err, "too large");

  const truncated = await decodeHost("truncated.png", 8, 8);
  eqn("truncated png fails", truncated.code, 1);
  eq("truncated png says not an image we read", truncated.err, "not an image we read");
  const text = await decodeHost("notimage.png", 8, 8);
  eqn("a text file fails", text.code, 1);
  eq("a text file says not an image we read", text.err, "not an image we read");
  const textRun = await decodeRun("notimage.png", 8, 8);
  eqn("runDecoder bad file fails", textRun.code, 1);
  eq("runDecoder bad file says not an image we read", textRun.err, "not an image we read");

  done();
};

await main();
