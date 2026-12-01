# @lightstart/perf

Measure a web app in headless Chromium and compare two measurements of the
same scripted runs. It is for checking a refactor: the old page and the new page
are measured with the same steps, viewport, runs and machine, and the table says
which numbers moved.

Chromium is driven over the DevTools protocol with Node's built-in `WebSocket`,
so the package has no runtime dependencies. It launches its own Chromium with a
fresh profile and an ephemeral debugging port, and closes it when the
measurement ends.

## What it measures

For the load of the page it records the navigation timing and the performance
counters once the page has loaded and settled:

| Number | Where it comes from | What it says |
|---|---|---|
| `domContentLoaded` | Navigation Timing, `domContentLoadedEventEnd` | ms until the DOM was parsed |
| `load` | Navigation Timing, `loadEventEnd` | ms until the load event finished |
| `firstContentfulPaint` | Paint Timing | ms until the first content was painted |
| `jsHeapUsedSize`, `jsHeapTotalSize` | `Performance.getMetrics` | bytes of JavaScript heap |
| `nodes`, `documents` | `Performance.getMetrics` | live DOM nodes and documents |
| `layoutCount`, `recalcStyleCount` | `Performance.getMetrics` | layouts and style recalcs |
| `layoutDuration`, `recalcStyleDuration` | `Performance.getMetrics` | seconds spent laying out and recalculating style |
| `scriptDuration`, `taskDuration` | `Performance.getMetrics` | seconds spent in script and in tasks |

The load's counters are totals since the navigation, so they describe the cost of
loading the page.

Each step is measured as the difference from just before it to just after it, so
its counters describe the work the step itself caused. While the step runs, an
injected `requestAnimationFrame` recorder keeps the interval between frames:

| Number | What it says |
|---|---|
| `frames` | frames drawn during the step and its wait |
| `mean` | mean frame interval in ms; 16.7 ms is one frame at 60 Hz |
| `p95` | the 95th percentile interval in ms |
| `max` | the longest interval in ms |
| `longFrames` | intervals over 50 ms |

`measure` repeats the whole run `runs` times (3 by default) and answers the
median of every number. The individual runs stay in `raw`, so a noisy result can
be inspected rather than guessed at.

## The API

```js
import { measure, compare, formatTable } from "@lightstart/perf";

const before = await measure({
  url: "http://localhost:8080/",
  chromium: "chromium",
  viewport: { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false },
  runs: 5,
  settle: 500,
  steps: [
    { name: "open menu", script: `document.querySelector("button.menu").click()`, wait: 300 },
    { name: "type a search", script: `(async () => { await window.search("light"); })()` },
  ],
});

const rows = compare(before, after);
console.log(formatTable(rows));
```

### `measure(options)`

| Option | Default | Meaning |
|---|---|---|
| `url` | required | The page to open |
| `steps` | required | `{ name, script, wait? }[]`, run in order on one page per run |
| `chromium` | `"chromium"` | The Chromium binary, on `PATH` or absolute |
| `viewport` | `1280 × 720`, scale `1`, not mobile | `{ width, height, deviceScaleFactor, mobile }` |
| `runs` | `3` | Whole passes; the answer is the median |
| `settle` | `500` | ms to wait after the load event and before the load counters |
| `timeout` | `30000` | ms for Chromium to start and for the load event |

A `script` runs in the page as the body of an async function and is awaited, so
it may use `await` and may return a promise; its return value is ignored. A
`wait` is milliseconds to keep measuring after the script settles, which is
where frames are drawn after a synchronous DOM change.

The answer is plain JSON data:

```js
{
  url,
  viewport,
  runs,
  load: { metrics: { /* ... */ }, timing: { domContentLoaded, load, firstContentfulPaint } },
  steps: [{ name, metrics: { /* ... */ }, frames: { frames, mean, p95, max, longFrames } }],
  raw: [{ load, steps }],
}
```

### `compare(before, after)`

Takes two measurements with the same steps and answers rows
`{ step, metric, before, after, change }`. The load is the step named `load`;
its metrics are named `timing.<name>` and `metrics.<name>`. A step's counters
are `metrics.<name>` and its frame numbers are `frames.<name>`. `change` is the
ratio from `before` to `after`, so `0.1` is 10 % slower; a value either side
does not have is left out.

### `formatTable(rows, options?)`

Prints rows as aligned text. `options.threshold` defaults to `0.1` (10 %), and a
regression over it is marked with `!`. Every metric is lower-is-better except
`frames.frames`: a step that still draws frames while it works has not frozen
the page, so a drop there is the regression.

## The command line

```bash
node packages/perf/cli.ts measure http://localhost:8080/ \
  --steps steps.js --out before.json \
  --width 360 --height 780 --scale 2 --mobile --runs 3

node packages/perf/cli.ts measure http://localhost:8080/ \
  --steps steps.js --out after.json

node packages/perf/cli.ts compare before.json after.json
```

`steps.js` default-exports the steps:

```js
export default [
  { name: "open menu", script: `document.querySelector("button.menu").click()`, wait: 300 },
  { name: "add a row", script: `document.querySelector("form button").click()`, wait: 200 },
];
```

Measure flags: `--steps`, `--out` (otherwise JSON goes to stdout), `--width`,
`--height`, `--scale`, `--mobile`, `--runs`, `--settle`, `--timeout` and
`--chromium`. `compare` takes `--threshold`.

## Before and after a change

Measure the old page, change it, measure the new one, then compare on the same
machine with the browser closed or idle. A table looks like this:

```text
STEP       METRIC                    BEFORE      AFTER      CHANGE
---------- ------------------------- ----------- ---------- ----------
load       timing.load               412         389        -5.6%
load       timing.firstContentfulPaint 180        171        -5.0%
load       metrics.nodes             4210        4218       +0.2%
add a row  metrics.scriptDuration    0.0124      0.0091     -26.6%
add a row  frames.mean               16.8        16.7       -0.6%
add a row  frames.p95                33.4        18.1       -45.8%
add a row  frames.max                51.2        19.0       -62.9%
add a row  frames.longFrames          1           0         -100.0%
```

The load timing says whether the page starts faster. `scriptDuration` and
`taskDuration` say whether the work in a step costs less. `layoutCount` and
`recalcStyleCount` say whether a change causes more layout or style work.
`frames.p95` and `longFrames` say whether the page stays responsive while the
step runs. A row with a `!` passed the threshold in the wrong direction and is
where to look first.

## In light

The package does not register a `light` command by itself. To make it
`light perf`, `@lightstart/cli` would import this package's command and add it
to its command table, as it does for the other subcommands; `packages/perf/cli.ts`
already parses the same `measure` and `compare` forms.

## Tests

```bash
node --test packages/perf/test/*.test.ts
```

The pure tests cover the median, percentiles, frame statistics, comparison and
table. The end-to-end test serves a static page from `node:http` and measures it
with Chromium; it is skipped with a message when `chromium` is not on `PATH`.
