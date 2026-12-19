/**
 * @file Drawing a placed map level as one standalone SVG: the board's header, the focus frame, the
 * cards with their kind, status, text and what they hold, the neighbours, and the edges with their
 * labels. Colours are CSS variables on `svg.bp`, one palette per theme, so the explorer can restyle
 * an inlined board. Pure: icons come in through a lookup.
 */
import type { MapLayout, Point } from "./layout.ts";
import { CARD, type SceneCard, type SceneEdge } from "./scene.ts";
import { FONT_FAMILY, MONO_FAMILY, ellipsize, measure } from "./text.ts";
import type { NodeKind, Status } from "./types.ts";

/** The palettes a board is drawn in. */
export type ThemeName = "light" | "dark";

/** What drawing a board needs besides the layout. */
export type SvgOptions = {
  theme: ThemeName;
  /** The body of a 24×24 icon by name (Lucide's, from `@iconify-json/lucide`), or undefined. */
  icon: (name: string) => string | undefined;
  /** Leave out the board's title and breadcrumb, for a board the explorer frames itself. */
  bare?: boolean;
};

/** The icon each kind is drawn with when a node names none. */
export const KIND_ICONS: Record<NodeKind, string> = {
  person: "user-round",
  external: "globe",
  system: "boxes",
  container: "container",
  component: "component",
  store: "database",
  entity: "table-2",
  group: "layers",
};

/** How each kind is named on a board. */
export const KIND_LABEL: Record<NodeKind, string> = {
  person: "Person",
  external: "External",
  system: "System",
  container: "Container",
  component: "Component",
  store: "Store",
  entity: "Entity",
  group: "Group",
};

const STATUS_LABEL: Record<Status, string> = {
  built: "Built",
  building: "Building",
  next: "Next",
  decided: "Decided",
  later: "Later",
  retired: "Retired",
};

/** The CSS variables of each palette, set on `svg.bp`; the explorer restyles inlined boards with them. */
export const PALETTES: Record<ThemeName, string> = {
  light: `--bg:#f6f7f9;--frame:#eceff3;--frame-line:#d3d8df;--card:#ffffff;--ghost:#f9fafb;--line:#dde1e7;--ghost-line:#b9c0ca;
--text:#101828;--text-2:#3d4757;--muted:#687385;--edge:#8a94a4;--edge-text:#3d4757;--shadow:rgba(16,24,40,.07);
--person:#7357e8;--system:#2563d9;--container:#0b8577;--component:#4a59c9;--store:#b56a00;--external:#687385;--entity:#24804a;--group:#5b6878;
--s-building:#b54708;--s-building-bg:#fef0c7;--s-next:#6941c6;--s-next-bg:#f1edfe;--s-decided:#175cd3;--s-decided-bg:#e8f1fd;
--s-later:#4b5565;--s-later-bg:#eef0f3;--s-retired:#b42318;--s-retired-bg:#fdecea;--planned:#7c5ce6;
--ring-0:#e6dcf7;--ring-1:#f7d9dd;--ring-2:#fbf0cc;--ring-3:#d9eed7;--ring-4:#fbe2cb;--ring-5:#d3e8f5;--ring-line:#9aa4b2;--outward:#d92d20;--inward:#d6246e;--ring-across:#cfe6f3;`,
  dark: `--bg:#0d1015;--frame:#141921;--frame-line:#2a313c;--card:#1a1f28;--ghost:#151a21;--line:#2c3440;--ghost-line:#3d4654;
--text:#f1f3f6;--text-2:#c3c9d2;--muted:#8d97a6;--edge:#6d7787;--edge-text:#c3c9d2;--shadow:rgba(0,0,0,.35);
--person:#a48afb;--system:#6ea1ff;--container:#2ec4b0;--component:#8d99f2;--store:#f0a43a;--external:#98a2b3;--entity:#5cc787;--group:#a3afbd;
--s-building:#fdb022;--s-building-bg:#3a2a0a;--s-next:#b9a5fb;--s-next-bg:#2a2245;--s-decided:#84b5ff;--s-decided-bg:#14284a;
--s-later:#aab3c0;--s-later-bg:#232a34;--s-retired:#f97066;--s-retired-bg:#3e1714;--planned:#a48afb;
--ring-0:#2e2547;--ring-1:#3d2229;--ring-2:#38301a;--ring-3:#1d3524;--ring-4:#3b2b1a;--ring-5:#173041;--ring-line:#5b6574;--outward:#f97066;--inward:#f0609e;--ring-across:#173041;`,
};

const STYLE = (theme: ThemeName): string => `
svg.bp{${PALETTES[theme]}font-family:${FONT_FAMILY};}
svg.bp text{fill:var(--text);}
svg.bp .bg{fill:var(--bg);}
svg.bp .crumb{fill:var(--muted);font-size:12px;}
svg.bp .title{font-size:20px;font-weight:600;}
svg.bp .frame{fill:var(--frame);stroke:var(--frame-line);stroke-width:1;}
svg.bp .frame-name{font-size:14.5px;font-weight:600;}
svg.bp .meta{fill:var(--muted);font-size:10.5px;}
svg.bp .mono{font-family:${MONO_FAMILY};}
svg.bp .card{fill:var(--card);stroke:var(--line);stroke-width:1;filter:url(#bp-shadow);}
svg.bp .ghost{fill:var(--ghost);stroke:var(--ghost-line);stroke-width:1;stroke-dasharray:4 3;}
svg.bp .planned .card,svg.bp .planned .frame{stroke:var(--planned);stroke-dasharray:6 4;stroke-width:1.25;}
svg.bp .later{opacity:.62;}
svg.bp .retired .name{text-decoration:line-through;}
svg.bp .tile{fill:var(--k);fill-opacity:.13;}
svg.bp .icon{color:var(--k);}
svg.bp .kind{fill:var(--k);font-size:${CARD.kindSize}px;font-weight:600;letter-spacing:.06em;}
svg.bp .name{font-size:${CARD.nameSize}px;font-weight:600;}
svg.bp .nb-name{font-size:12.5px;font-weight:600;}
svg.bp .summary{fill:var(--text-2);font-size:${CARD.summarySize}px;}
svg.bp .divider{stroke:var(--line);stroke-width:1;}
svg.bp .inside{fill:var(--muted);font-size:10.5px;}
svg.bp .chev{color:var(--muted);}
svg.bp .pill-text{font-size:10px;font-weight:600;letter-spacing:.03em;}
svg.bp .edge{fill:none;stroke:var(--edge);stroke-width:1.4;}
svg.bp .edge.dashed{stroke-dasharray:5 4;}
svg.bp .context .edge{stroke-opacity:.45;}
svg.bp .context .head{fill-opacity:.45;}
svg.bp .edge.planned{stroke:var(--planned);stroke-dasharray:6 4;}
svg.bp .head{fill:var(--edge);}
svg.bp .head.planned{fill:var(--planned);}
svg.bp .label{fill:var(--bg);stroke:var(--line);stroke-width:1;}
svg.bp .label-text{fill:var(--edge-text);font-size:${CARD.labelSize}px;}
svg.bp .lane{fill:var(--card);stroke:var(--line);stroke-width:1;filter:url(#bp-shadow);}
svg.bp .lifeline{stroke:var(--ghost-line);stroke-width:1.2;stroke-dasharray:3 4;}
svg.bp .msg{fill:none;stroke:var(--text-2);stroke-width:1.3;}
svg.bp .msg.reply{stroke:var(--muted);stroke-dasharray:5 4;}
svg.bp .msg-head{fill:var(--text-2);}
svg.bp .msg-head.open{fill:none;stroke:var(--text-2);stroke-width:1.3;}
svg.bp .msg-text{fill:var(--text);font-size:12px;}
svg.bp .step-no{fill:var(--muted);font-size:10.5px;font-weight:600;}
svg.bp .via-text{fill:var(--muted);font-size:10px;}
svg.bp .note-box{fill:var(--s-building-bg);stroke:var(--s-building);stroke-opacity:.35;}
svg.bp .note-text{fill:var(--text);font-size:11.5px;}
svg.bp .frame-box{fill:none;stroke:var(--frame-line);stroke-width:1.2;}
svg.bp .frame-tab{fill:var(--frame);stroke:var(--frame-line);stroke-width:1.2;}
svg.bp .frame-kind{fill:var(--text);font-size:10.5px;font-weight:700;letter-spacing:.04em;}
svg.bp .frame-label{fill:var(--muted);font-size:11px;}
svg.bp .divider-line{stroke:var(--frame-line);stroke-width:1.2;stroke-dasharray:5 4;}
svg.bp .state{fill:var(--card);stroke:var(--line);stroke-width:1.2;filter:url(#bp-shadow);}
svg.bp .state.current{stroke:var(--system);}
svg.bp .state-ring{fill:none;stroke:var(--text-2);stroke-width:1.2;}
svg.bp .state-name{fill:var(--text);font-size:13px;font-weight:600;}
svg.bp .state-note{fill:var(--muted);font-size:11px;}
svg.bp .initial{fill:var(--text-2);}
svg.bp .ring{stroke:var(--ring-line);stroke-width:1.2;}
svg.bp .ring.across{fill:var(--ring-across);stroke-dasharray:6 4;}
${[0, 1, 2, 3, 4, 5].map((index) => `svg.bp .ring-${index}{fill:var(--ring-${index});}`).join("")}
svg.bp .ring-title{fill:var(--text-2);font-size:10.5px;font-weight:700;letter-spacing:.08em;}
svg.bp .ring-name{fill:var(--text);font-size:12px;font-weight:600;}
svg.bp .ring-divider{stroke:var(--ring-line);stroke-width:1;}
svg.bp .sector{fill:transparent;}
svg.bp .label-arc{fill:none;stroke:none;}
svg.bp .core-name{fill:var(--text-2);font-size:11px;}
svg.bp .ring-member.planned .ring-name{fill:var(--planned);font-style:italic;}
svg.bp .ring-member.later{opacity:.6;}
svg.bp .outward{visibility:hidden;pointer-events:none;}
svg.bp.show-outward .outward{visibility:visible;}
svg.bp .outward-count{fill:var(--outward);font-size:10.5px;font-weight:700;}
svg.bp .outward-line{fill:none;stroke:var(--outward);stroke-width:1.6;stroke-opacity:.75;}
svg.bp .outward-head{fill:var(--outward);}
svg.bp .outward-key{fill:var(--outward);font-weight:700;}
svg.bp .legend{fill:var(--text-2);font-size:12px;}
svg.bp .muted-legend{fill:var(--muted);}
svg.bp .inward-arrow{fill:var(--inward);}
svg.bp .inward-text{fill:var(--inward);font-size:12px;font-weight:700;}
svg.bp .er-head{fill:var(--entity);fill-opacity:.12;}
svg.bp .er-field{fill:var(--text);font-size:12px;}
svg.bp .er-pk-name{font-weight:600;}
svg.bp .er-type{fill:var(--muted);font-size:11px;font-family:${MONO_FAMILY};}
svg.bp .er-key{font-size:9px;font-weight:700;letter-spacing:.04em;}
svg.bp .er-pk{fill:var(--store);}
svg.bp .er-fk{fill:var(--muted);}
svg.bp .er-end{fill:none;stroke:var(--edge);stroke-width:1.4;}
svg.bp .er-ring{fill:var(--bg);stroke:var(--edge);stroke-width:1.4;}
${(Object.keys(KIND_LABEL) as NodeKind[]).map((kind) => `svg.bp .k-${kind}{--k:var(--${kind});}`).join("\n")}
${(Object.keys(STATUS_LABEL) as Status[]).map((status) => `svg.bp .s-${status} .pill{fill:var(--s-${status}-bg);}svg.bp .s-${status} .pill-text{fill:var(--s-${status});}`).join("\n")}
`;

/** The height of a board's title and breadcrumb above its drawing. */
export const HEADER = 72;

/** Text made safe for SVG text and attributes. */
export const escape = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A coordinate with one decimal, as boards write them. */
export const n = (value: number): string => String(Math.round(value * 10) / 10);

const PLANNED: ReadonlySet<Status> = new Set<Status>(["next", "decided", "later"]);

/** The classes a status gives a drawn node: `s-<status>`, `planned`, `later`, `retired`. */
export const statusClass = (status: Status): string =>
  [`s-${status}`, PLANNED.has(status) ? "planned" : "", status === "later" ? "later" : "", status === "retired" ? "retired" : ""]
    .filter(Boolean)
    .join(" ");

/** A Lucide icon placed at a point and size, coloured by the class. */
export const iconAt = (options: Pick<SvgOptions, "icon">, name: string, x: number, y: number, size: number, cls: string): string => {
  const body = options.icon(name);
  if (!body) return "";
  return `<svg class="${cls}" x="${n(x)}" y="${n(y)}" width="${size}" height="${size}" viewBox="0 0 24 24">${body}</svg>`;
};

/** A kind's tinted icon tile at a point. */
export const tile = (options: Pick<SvgOptions, "icon">, kind: NodeKind, icon: string | undefined, x: number, y: number): string =>
  `<rect class="tile" x="${n(x)}" y="${n(y)}" width="${CARD.icon}" height="${CARD.icon}" rx="6"/>` +
  iconAt(options, icon ?? KIND_ICONS[kind], x + 4, y + 4, 14, "icon");

/** A status pill ending at `right`. */
export const pill = (status: Status, right: number, y: number): string => {
  const text = STATUS_LABEL[status].toUpperCase();
  const w = measure(text, { size: 10, weight: "bold" }) + 14;
  return `<rect class="pill" x="${n(right - w)}" y="${n(y)}" width="${n(w)}" height="18" rx="9"/><text class="pill-text" x="${n(right - w / 2)}" y="${n(y + 12.5)}" text-anchor="middle">${text}</text>`;
};

/** Lines of text, one `<text>` each, `step` apart. */
export const lines = (cls: string, items: string[], x: number, y: number, step: number): string =>
  items.map((line, index) => `<text class="${cls}" x="${n(x)}" y="${n(y + index * step)}">${escape(line)}</text>`).join("");

const memberCard = (options: SvgOptions, card: SceneCard, x: number, y: number): string => {
  const { node } = card;
  const pad = CARD.pad;
  const parts: string[] = [];
  parts.push(`<rect class="card" x="${n(x)}" y="${n(y)}" width="${n(card.w)}" height="${n(card.h)}" rx="10"/>`);
  parts.push(tile(options, node.kind, node.icon, x + pad, y + pad));
  parts.push(`<text class="kind" x="${n(x + pad + CARD.icon + 8)}" y="${n(y + pad + 15)}">${KIND_LABEL[node.kind].toUpperCase()}</text>`);
  if (node.status !== "built") parts.push(pill(node.status, x + card.w - pad, y + pad + 3));
  let cursor = y + pad + CARD.icon + 6 + 13;
  parts.push(lines("name", card.nameLines, x + pad, cursor, CARD.nameLine));
  cursor += (card.nameLines.length - 1) * CARD.nameLine;
  if (node.tech) {
    cursor += CARD.techLine;
    const tech = ellipsize(node.tech, card.w - pad * 2, { size: CARD.techSize, mono: true });
    parts.push(`<text class="meta mono" x="${n(x + pad)}" y="${n(cursor)}">${escape(tech)}</text>`);
  }
  if (card.summaryLines.length) {
    cursor += 4 + CARD.summaryLine;
    parts.push(lines("summary", card.summaryLines, x + pad, cursor, CARD.summaryLine));
  }
  if (card.inside > 0) {
    const top = y + card.h - CARD.footer;
    parts.push(`<line class="divider" x1="${n(x)}" x2="${n(x + card.w)}" y1="${n(top)}" y2="${n(top)}"/>`);
    parts.push(`<text class="inside" x="${n(x + pad)}" y="${n(top + 16)}">${card.inside} inside</text>`);
    parts.push(iconAt(options, "chevron-right", x + card.w - pad - 12, top + 6, 12, "chev"));
  }
  return `<g class="node k-${node.kind} ${statusClass(node.status)}" data-id="${escape(node.id)}">${parts.join("")}</g>`;
};

const neighborCard = (options: SvgOptions, card: SceneCard, x: number, y: number): string => {
  const { node } = card;
  const pad = CARD.pad;
  const textX = x + pad + CARD.icon + 8;
  const textW = card.w - (textX - x) - pad;
  const meta = ellipsize([KIND_LABEL[node.kind], node.tech].filter(Boolean).join(" · "), textW, { size: 10.5 });
  const top = y + (card.h - (card.nameLines.length * 15 + 13)) / 2 + 11;
  return (
    `<g class="node neighbor k-${node.kind} ${statusClass(node.status)}" data-id="${escape(node.id)}">` +
    `<rect class="ghost" x="${n(x)}" y="${n(y)}" width="${n(card.w)}" height="${n(card.h)}" rx="10"/>` +
    tile(options, node.kind, node.icon, x + pad, y + (card.h - CARD.icon) / 2) +
    lines("nb-name name", card.nameLines, textX, top, 15) +
    `<text class="meta" x="${n(textX)}" y="${n(top + (card.nameLines.length - 1) * 15 + 14)}">${escape(meta)}</text>` +
    `</g>`
  );
};

const frame = (options: SvgOptions, layout: MapLayout): string => {
  const focus = layout.scene.focus;
  const box = layout.frame;
  if (!focus || !box) return "";
  const x = box.x;
  const y = box.y;
  const meta = [KIND_LABEL[focus.kind], focus.tech].filter(Boolean).join(" · ");
  return (
    `<g class="focus k-${focus.kind} ${statusClass(focus.status)}" data-id="${escape(focus.id)}">` +
    `<rect class="frame" x="${n(x)}" y="${n(y)}" width="${n(box.w)}" height="${n(box.h)}" rx="14"/>` +
    tile(options, focus.kind, focus.icon, x + 16, y + 11) +
    `<text class="frame-name name" x="${n(x + 46)}" y="${n(y + 22)}">${escape(focus.name)}</text>` +
    `<text class="meta" x="${n(x + 46)}" y="${n(y + 36)}">${escape(meta)}</text>` +
    (focus.status !== "built" ? pill(focus.status, x + box.w - 16, y + 13) : "") +
    `</g>`
  );
};

const shortened = (from: Point, to: Point, by: number): Point => {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return { x: to.x - ((to.x - from.x) / length) * by, y: to.y - ((to.y - from.y) / length) * by };
};

/**
 * A route as a path: cubic segments when ELK answered a spline, else straight runs with rounded
 * corners; each end pulled back by its arrowhead's length.
 */
const routePath = (points: Point[], curved: boolean, trimStart: number, trimEnd: number): string => {
  const pts = points.map((point) => ({ ...point }));
  if (pts.length < 2) return "";
  pts[0] = shortened(pts[1]!, pts[0]!, trimStart);
  pts[pts.length - 1] = shortened(pts[pts.length - 2]!, pts[pts.length - 1]!, trimEnd);
  let d = `M${n(pts[0]!.x)} ${n(pts[0]!.y)}`;
  if (curved && (pts.length - 1) % 3 === 0) {
    for (let index = 1; index < pts.length; index += 3) {
      const [a, b, c] = [pts[index]!, pts[index + 1]!, pts[index + 2]!];
      d += ` C${n(a.x)} ${n(a.y)} ${n(b.x)} ${n(b.y)} ${n(c.x)} ${n(c.y)}`;
    }
    return d;
  }
  for (let index = 1; index < pts.length - 1; index++) {
    const prev = pts[index - 1]!;
    const at = pts[index]!;
    const next = pts[index + 1]!;
    const inLength = Math.hypot(at.x - prev.x, at.y - prev.y);
    const outLength = Math.hypot(next.x - at.x, next.y - at.y);
    const r = Math.min(10, inLength / 2, outLength / 2);
    const a = { x: at.x - ((at.x - prev.x) / (inLength || 1)) * r, y: at.y - ((at.y - prev.y) / (inLength || 1)) * r };
    const b = { x: at.x + ((next.x - at.x) / (outLength || 1)) * r, y: at.y + ((next.y - at.y) / (outLength || 1)) * r };
    d += ` L${n(a.x)} ${n(a.y)} Q${n(at.x)} ${n(at.y)} ${n(b.x)} ${n(b.y)}`;
  }
  const last = pts[pts.length - 1]!;
  return `${d} L${n(last.x)} ${n(last.y)}`;
};

/** A filled arrowhead at `end`, pointing away from `before`. */
export const arrowhead = (end: Point, before: Point, planned: boolean): string => {
  const length = Math.hypot(end.x - before.x, end.y - before.y) || 1;
  const ux = (end.x - before.x) / length;
  const uy = (end.y - before.y) / length;
  const back = { x: end.x - ux * 9, y: end.y - uy * 9 };
  const left = { x: back.x - uy * 4.5, y: back.y + ux * 4.5 };
  const right = { x: back.x + uy * 4.5, y: back.y - ux * 4.5 };
  return `<path class="head${planned ? " planned" : ""}" d="M${n(end.x)} ${n(end.y)} L${n(left.x)} ${n(left.y)} L${n(right.x)} ${n(right.y)} Z"/>`;
};

const edge = (layout: MapLayout, item: SceneEdge): { line: string; label: string } => {
  const route = layout.edges[item.id];
  if (!route || route.points.length < 2) return { line: "", label: "" };
  const planned = PLANNED.has(item.status);
  const dashed = item.kind === "depends";
  const context = item.context;
  const headAtEnd = item.both || !item.reversed;
  const headAtStart = item.both || item.reversed;
  const cls = ["edge", planned ? "planned" : "", dashed ? "dashed" : ""].filter(Boolean).join(" ");
  const line =
    `<g class="link${context ? " context" : ""}" data-id="${escape(item.id)}">` +
    `<path class="${cls}" d="${routePath(route.points, route.curved, headAtStart ? 7 : 0, headAtEnd ? 7 : 0)}"/>` +
    (headAtEnd ? arrowhead(route.points[route.points.length - 1]!, route.points[route.points.length - 2]!, planned) : "") +
    (headAtStart ? arrowhead(route.points[0]!, route.points[1]!, planned) : "") +
    `</g>`;
  const box = route.label;
  const label =
    box && item.label
      ? `<g class="link-label" data-id="${escape(item.id)}"><rect class="label" x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" rx="${n(box.h / 2)}"/>` +
        `<text class="label-text" x="${n(box.x + box.w / 2)}" y="${n(box.y + box.h / 2 + 4)}" text-anchor="middle">${escape(item.label)}</text></g>`
      : "";
  return { line, label };
};

/** What a board document holds around its drawing. */
export type BoardDocument = {
  id: string;
  width: number;
  height: number;
  theme: ThemeName;
  /** The breadcrumb over the title; with \`title\`, left out of a bare board. */
  crumb: string;
  title: string;
  bare?: boolean;
  /** The drawing, in coordinates below the header. */
  body: string;
};

/**
 * A standalone board: the stylesheet with the theme's palette, the shared shadow, the background,
 * the header unless bare, and the drawing under it.
 *
 * @param board The board's id, size, theme, header and drawing.
 * @returns The SVG markup.
 */
export const boardDocument = (board: BoardDocument): string => {
  const top = board.bare ? 0 : HEADER;
  const width = Math.max(board.width, board.bare ? 0 : 420);
  const height = board.height + top;
  const header = board.bare
    ? ""
    : `<text class="crumb" x="24" y="30">${escape(board.crumb)}</text><text class="title" x="24" y="56">${escape(board.title)}</text>`;
  const shadowOpacity = board.theme === "dark" ? 0.5 : 0.08;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" class="bp" width="${n(width)}" height="${n(height)}" viewBox="0 0 ${n(width)} ${n(height)}" data-view="${escape(board.id)}">` +
    `<defs><style>${STYLE(board.theme)}</style>` +
    `<filter id="bp-shadow" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="1" stdDeviation="1.6" flood-color="#101828" flood-opacity="${shadowOpacity}"/></filter></defs>` +
    `<rect class="bg" width="100%" height="100%"/>` +
    header +
    `<g transform="translate(0 ${top})">${board.body}</g></svg>`
  );
};

/**
 * Draw a placed map level as a standalone SVG document.
 *
 * @param layout The placed level.
 * @param options The theme, the icon lookup and whether to leave the header out.
 * @returns The SVG markup.
 */
export const renderMapSvg = (layout: MapLayout, options: SvgOptions): string => {
  const { scene } = layout;
  const cards = scene.cards
    .map((card) => {
      const box = layout.cards[card.id]!;
      return card.role === "member" ? memberCard(options, card, box.x, box.y) : neighborCard(options, card, box.x, box.y);
    })
    .join("");
  const edges = scene.edges.map((item) => edge(layout, item));
  return boardDocument({
    id: scene.id,
    width: layout.w,
    height: layout.h,
    theme: options.theme,
    crumb: ["Map", ...scene.path.slice(0, -1).map((item) => item.name)].join("  ›  "),
    title: scene.title,
    ...(options.bare ? { bare: true } : {}),
    body: frame(options, layout) + edges.map((item) => item.line).join("") + cards + edges.map((item) => item.label).join(""),
  });
};
