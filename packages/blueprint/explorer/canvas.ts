/**
 * @file The explorer's pannable, zoomable canvas: one board in a transformed layer, wheel zoom
 * anchored at the pointer, drag to pan, pinch on touch, fit to the view, and animated moves to a
 * box (the drill-down's zoom into a card).
 */

/** A box in board coordinates. */
export type Box = { x: number; y: number; w: number; h: number };

/** The canvas: the element to mount, the layer that holds the board, and its camera. */
export type Canvas = {
  element: HTMLElement;
  layer: HTMLElement;
  /**
   * Fit \`box\` into the view, or the board no smaller than \`readable\` (0.5 by default), a board
   * too big starting at its top-left; animated over \`ms\`.
   */
  fit(box?: Box, ms?: number, readable?: number): Promise<void>;
  /** Show `box` at `scale` around its centre; animated over `ms`. */
  focusOn(box: Box, scale: number, ms?: number): Promise<void>;
  zoomBy(factor: number): void;
  /** Place the camera at once so board box \`box\` covers the screen rectangle \`screen\`. */
  match(box: Box, screen: DOMRect): void;
  /** The board's size, set when a board is mounted. */
  setSize(w: number, h: number): void;
  /** Whether the last pointer press moved the camera, so a click after a drag is ignored. */
  dragged(): boolean;
};

const MIN = 0.1;
const MAX = 3;
/** The smallest scale a whole board is first shown at; a wider board starts at its upstream edge. */
const READABLE = 0.5;

/**
 * Make a canvas.
 *
 * @returns The canvas; mount `element`, put the board in `layer`, then `setSize` and `fit`.
 */
export const createCanvas = (): Canvas => {
  const element = document.createElement("div");
  element.className = "canvas";
  const layer = document.createElement("div");
  layer.className = "layer";
  element.appendChild(layer);

  let x = 0;
  let y = 0;
  let scale = 1;
  let size = { w: 1, h: 1 };
  let moved = false;
  let animation = 0;

  const apply = (): void => {
    layer.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  };
  const clamp = (value: number): number => Math.min(MAX, Math.max(MIN, value));

  const animate = (tx: number, ty: number, ts: number, ms: number): Promise<void> =>
    new Promise((resolve) => {
      cancelAnimationFrame(animation);
      if (ms <= 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
        x = tx;
        y = ty;
        scale = ts;
        apply();
        resolve();
        return;
      }
      const [fx, fy, fs] = [x, y, scale];
      const start = performance.now();
      const step = (now: number): void => {
        const t = Math.min(1, (now - start) / ms);
        const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
        const s = Math.exp(Math.log(fs) + (Math.log(ts) - Math.log(fs)) * e);
        x = fx + (tx - fx) * e;
        y = fy + (ty - fy) * e;
        scale = s;
        apply();
        if (t < 1) animation = requestAnimationFrame(step);
        else resolve();
      };
      animation = requestAnimationFrame(step);
    });

  const zoomAt = (factor: number, px: number, py: number): void => {
    const next = clamp(scale * factor);
    x = px - ((px - x) / scale) * next;
    y = py - ((py - y) / scale) * next;
    scale = next;
    apply();
  };

  element.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const mouseWheel = event.deltaMode !== 0 || (event.deltaX === 0 && Number.isInteger(event.deltaY) && Math.abs(event.deltaY) >= 50);
      if (event.ctrlKey || event.metaKey || mouseWheel) {
        const rate = event.deltaMode === 1 ? 0.05 : event.ctrlKey ? 0.01 : 0.0015;
        zoomAt(Math.exp(-event.deltaY * rate), event.clientX - rect.left, event.clientY - rect.top);
      } else {
        x -= event.deltaX;
        y -= event.deltaY;
        apply();
      }
    },
    { passive: false },
  );

  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  element.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    cancelAnimationFrame(animation);
    moved = false;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  element.addEventListener("pointermove", (event) => {
    const last = pointers.get(event.pointerId);
    if (!last) return;
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (Math.abs(dx) + Math.abs(dy) > 0) {
      if (!moved && Math.hypot(dx, dy) < 3) return;
      if (!moved) element.setPointerCapture(event.pointerId);
      moved = true;
      element.classList.add("panning");
    }
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const rect = element.getBoundingClientRect();
      if (pinch > 0) zoomAt(distance / pinch, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
      pinch = distance;
      return;
    }
    x += dx;
    y += dy;
    apply();
  });
  const release = (event: PointerEvent): void => {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = 0;
    if (pointers.size === 0) element.classList.remove("panning");
  };
  element.addEventListener("pointerup", release);
  element.addEventListener("pointercancel", release);

  const target = (box: Box, s: number): [number, number, number] => {
    const rect = element.getBoundingClientRect();
    return [rect.width / 2 - (box.x + box.w / 2) * s, rect.height / 2 - (box.y + box.h / 2) * s, s];
  };

  return {
    element,
    layer,
    fit(box, ms = 0, readable = READABLE) {
      const rect = element.getBoundingClientRect();
      const area = box ?? { x: 0, y: 0, w: size.w, h: size.h };
      const pad = 32;
      const whole = Math.min(1.25, (rect.width - pad * 2) / area.w, (rect.height - pad * 2) / area.h);
      if (box || whole >= readable) return animate(...target(area, clamp(whole)), ms);
      const s = readable;
      const ty = area.h * s <= rect.height - pad * 2 ? rect.height / 2 - (area.y + area.h / 2) * s : pad - area.y * s;
      return animate(pad - area.x * s, ty, s, ms);
    },
    focusOn(box, s, ms = 0) {
      return animate(...target(box, clamp(s)), ms);
    },
    zoomBy(factor) {
      const rect = element.getBoundingClientRect();
      zoomAt(factor, rect.width / 2, rect.height / 2);
    },
    match(box, screen) {
      cancelAnimationFrame(animation);
      const rect = element.getBoundingClientRect();
      scale = clamp(screen.width / box.w);
      x = screen.left - rect.left - box.x * scale;
      y = screen.top - rect.top - box.y * scale;
      apply();
    },
    setSize(w, h) {
      size = { w, h };
    },
    dragged: () => moved,
  };
};
