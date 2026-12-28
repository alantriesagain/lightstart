/**
 * @file The image store: equal requests share one decode, the cache evicts
 * least recently used pixels at its byte cap, a slow decoder times out, bad
 * decoder output and remote sources fail with a message and no network
 * request, transparent pixels blend over the background, and cellSize turns
 * pixels into cells one wide and two tall.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ImageListener, ImageState } from "@lightstart/light/native/tui/image.ts";
import { rgb } from "@lightstart/light/native/tui/pixels.ts";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { ImageStore, cellSize } from "../store.ts";

const fixture = (name: string): string => "test/fixtures/" + name;

const fetchState = (store: ImageStore, path: string, cols: number, rows: number, timeoutMs: number = 4000): Promise<ImageState> =>
  new Promise((resolve) => {
    let settled = false;
    const listener = new ImageListener(() => {
      if (!settled && listener.state.status !== "loading") {
        settled = true;
        resolve(listener.state);
      }
    });
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(ImageState.failed("test timed out"));
      }
    }, timeoutMs);
    timer.unref();
    store.request(path, cols, rows, listener);
  });

const spawnCount = (marker: string): number => {
  if (!existsSync(marker)) return 0;
  const text = readFileSync(marker, "utf8").trim();
  return text.length === 0 ? 0 : text.split("\n").length;
};

const main = async (): Promise<void> => {
  const dir = mkdtempSync(join(tmpdir(), "tui-image-store-"));
  try {
    {
      const store = new ImageStore({ decoder: ["native/out/image-host"], background: rgb(0, 0, 0) });
      const state = await fetchState(store, fixture("paint.png"), 2, 4);
      eq("a real decoder reaches ready", state.status, "ready");
      eqn("ready width", state.width, 2);
      eqn("ready height", state.height, 4);
      eqn("original width", state.originalWidth, 2);
      eqn("original height", state.originalHeight, 4);
      ok("ready carries pixels", state.pixels !== null);
      if (state.pixels !== null) {
        eqn("first pixel is red", state.pixels[0], rgb(255, 0, 0));
        eqn("second pixel is white", state.pixels[1], rgb(255, 255, 255));
        eqn("third pixel is blue", state.pixels[2], rgb(0, 0, 255));
        eqn("fourth pixel is black", state.pixels[3], rgb(0, 0, 0));
        eqn("last pixel is magenta", state.pixels[7], rgb(255, 0, 255));
      }
      eq("the same cached request is ready at once", store.get(fixture("paint.png"), 2, 4).status, "ready");
    }

    {
      const marker = join(dir, "remote");
      const script = "echo x >> '" + marker + "'; printf '1 1 1 1\\n\\377\\000\\000\\377'";
      const store = new ImageStore({ decoder: ["sh", "-c", script] });
      const remote = store.get("https://example.com/a.png", 1, 1);
      eq("a remote source fails", remote.status, "failed");
      ok("and says remote images are not supported", remote.message.includes("remote"));
      const data = store.get("data:image/png;base64,AAAA", 1, 1);
      eq("a data source fails", data.status, "failed");
      ok("and says remote images are not supported", data.message.includes("remote"));
      const listener = new ImageListener();
      store.request("http://example.com/b.png", 1, 1, listener);
      eq("a remote request fails through the listener", listener.state.status, "failed");
      ok("without spawning the decoder", spawnCount(marker) === 0);
      const missing = await fetchState(store, fixture("missing.png"), 1, 1);
      eq("a missing local file fails", missing.status, "failed");
      eq("with not found", missing.message, "not found");
    }

    {
      const marker = join(dir, "once");
      const script = "echo x >> '" + marker + "'; sleep 0.15; printf '1 1 1 1\\n\\377\\000\\000\\377'";
      const store = new ImageStore({ decoder: ["sh", "-c", script], background: rgb(0, 0, 0) });
      const one = fetchState(store, fixture("paint.png"), 1, 1);
      const two = fetchState(store, fixture("paint.png"), 1, 1);
      const states = await Promise.all([one, two]);
      eq("both equal requests are ready", states[0].status + "/" + states[1].status, "ready/ready");
      eqn("and one decoder ran", spawnCount(marker), 1);
      ok("the shared pixels are there", states[0].pixels !== null && states[0].pixels[0] === rgb(255, 0, 0));
      const again = await fetchState(store, fixture("paint.png"), 1, 1);
      eq("a cached request is ready", again.status, "ready");
      eqn("without another decode", spawnCount(marker), 1);
      const otherBox = await fetchState(store, fixture("paint.png"), 2, 1);
      eq("a different box is ready", otherBox.status, "ready");
      eqn("and decodes separately", spawnCount(marker), 2);
    }

    {
      const marker = join(dir, "lru");
      const script = "echo x >> '" + marker + "'; printf '1 1 1 1\\n\\377\\000\\000\\377'";
      const store = new ImageStore({ decoder: ["sh", "-c", script], maxCacheBytes: 8 });
      await fetchState(store, fixture("paint.png"), 1, 1);
      eqn("first decode", spawnCount(marker), 1);
      await fetchState(store, fixture("paint.png"), 2, 1);
      eqn("second decode", spawnCount(marker), 2);
      await fetchState(store, fixture("paint.png"), 1, 1);
      eqn("recently used entry stays cached", spawnCount(marker), 2);
      await fetchState(store, fixture("paint.png"), 3, 1);
      eqn("a third entry evicts the least recently used", spawnCount(marker), 3);
      await fetchState(store, fixture("paint.png"), 1, 1);
      eqn("the recently used entry is still cached", spawnCount(marker), 3);
      await fetchState(store, fixture("paint.png"), 2, 1);
      eqn("the evicted entry decodes again", spawnCount(marker), 4);
    }

    {
      const store = new ImageStore({ decoder: ["sh", "-c", "exec sleep 5"], timeoutMs: 100 });
      const started = Date.now();
      const state = await fetchState(store, fixture("paint.png"), 1, 1, 3000);
      eq("a slow decoder times out", state.status, "failed");
      eq("with timed out", state.message, "timed out");
      ok("without waiting for the child's sleep", Date.now() - started < 3000);
    }

    {
      const badHeader = new ImageStore({ decoder: ["sh", "-c", "printf '1 x 1 1\\n'"] });
      const state = await fetchState(badHeader, fixture("paint.png"), 1, 1);
      eq("a wrong header fails", state.status, "failed");
      ok("and names the header", state.message.includes("header"));
      const shortBytes = new ImageStore({ decoder: ["sh", "-c", "printf '1 1 1 1\\nAA'"] });
      const shortState = await fetchState(shortBytes, fixture("paint.png"), 1, 1);
      eq("too few bytes fails", shortState.status, "failed");
      ok("and names the byte count", shortState.message.includes("too few"));
      const failed = new ImageStore({ decoder: ["sh", "-c", "printf 'not an image we read\\n' >&2; exit 1"] });
      const failedState = await fetchState(failed, fixture("paint.png"), 1, 1);
      eq("a decoder error fails", failedState.status, "failed");
      eq("with its stderr message", failedState.message, "not an image we read");
    }

    {
      const marker = join(dir, "again");
      const script = "echo x >> '" + marker + "'; sleep 0.15; printf '1 1 1 1\\n\\377\\000\\000\\377'";
      const store = new ImageStore({ decoder: ["sh", "-c", script] });
      const gone = new ImageListener();
      store.request(fixture("paint.png"), 1, 1, gone);
      store.cancel(fixture("paint.png"), 1, 1, gone);
      const back = await fetchState(store, fixture("paint.png"), 1, 1);
      eq("an image asked for again right after its cancel is ready", back.status, "ready");
      eq("and the cancelled listener heard nothing more", gone.state.status, "loading");
      eqn("no decoder is left counted", store.running, 0);
    }

    {
      const marker = join(dir, "failed");
      const store = new ImageStore({ decoder: ["sh", "-c", "echo x >> '" + marker + "'; echo broken >&2; exit 1"] });
      await fetchState(store, fixture("paint.png"), 1, 1);
      const second = await fetchState(store, fixture("paint.png"), 1, 1);
      eq("an image that did not decode says why again", second.message, "broken");
      eq("to a look at it too", store.get(fixture("paint.png"), 1, 1).message, "broken");
      eqn("without another decode", spawnCount(marker), 1);
      const flood = new ImageStore({ decoder: ["sh", "-c", "printf '1 1 1 1\\n'; exec yes"] });
      const flooded = await fetchState(flood, fixture("paint.png"), 1, 1);
      eq("a decoder that writes without end is stopped", flooded.message, "decoder returned too many bytes");
    }

    {
      const store = new ImageStore({ decoder: ["native/out/image-host"], background: rgb(0, 0, 0) });
      const state = await fetchState(store, fixture("alpha.png"), 2, 2);
      eq("alpha png is ready", state.status, "ready");
      if (state.pixels !== null) {
        eqn("an opaque pixel keeps its color", state.pixels[0], rgb(255, 0, 0));
        eqn("half blue blends over black", state.pixels[1], rgb(0, 0, 128));
        eqn("a transparent pixel takes the background", state.pixels[2], rgb(0, 0, 0));
        eqn("faint white blends over black", state.pixels[3], rgb(64, 64, 64));
      }
      const defaultStore = new ImageStore({ decoder: ["native/out/image-host"] });
      const defaultState = await fetchState(defaultStore, fixture("alpha.png"), 2, 2);
      ok("a transparent pixel can keep the terminal default", defaultState.pixels !== null && defaultState.pixels[2] === -1);
    }

    {
      const whole = cellSize(2, 4, 10, 20);
      eq("a 2x4 image takes two columns and two rows", String(whole.cols) + "x" + String(whole.rows), "2x2");
      const fit = cellSize(4, 4, 2, 2);
      eq("a 4x4 image in a 2x2 cell box takes two columns and one row", String(fit.cols) + "x" + String(fit.rows), "2x1");
      const tall = cellSize(10, 10, 5, 1);
      eq("a tall box keeps the aspect ratio", String(tall.cols) + "x" + String(tall.rows), "2x1");
      const tiny = cellSize(1, 1, 10, 10);
      eq("one pixel is at least one cell", String(tiny.cols) + "x" + String(tiny.rows), "1x1");
      const empty = cellSize(0, 0, 10, 10);
      eq("an empty size is at least one cell", String(empty.cols) + "x" + String(empty.rows), "1x1");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  done();
};

await main();
