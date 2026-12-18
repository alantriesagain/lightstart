/**
 * @file The explorer's navigation: the outline of the whole tree in the sidebar, following the map,
 * and search over nodes, decisions and milestones (`/` or ⌘K), driven from the keyboard.
 */
import { KIND_ICONS } from "../svg.ts";
import { h } from "./dom.ts";
import { icon } from "./icons.ts";
import { app, go, node, pathOf, PLANNED, routeTo, type Route } from "./state.ts";

const open = new Set<string>();

/** The outline: every node with children opens; the current level and selection are marked. */
export const outline = (route: Route): HTMLElement => {
  const focus = route.page === "map" ? route.focus : undefined;
  const select = route.page === "map" ? route.select : undefined;
  for (const item of [...(focus ? pathOf(focus) : []), ...(select ? pathOf(select).slice(0, -1) : [])]) open.add(item.id);
  const branch = (ids: string[], depth: number): HTMLElement =>
    h("ul", { role: depth ? "group" : "tree" }, ids.map((id) => {
      const item = node(id)!;
      const parent = item.children.length > 0;
      const expanded = open.has(id);
      return h("li", { role: "treeitem", "aria-expanded": parent ? String(expanded) : undefined },
        h("div.row", { class: [id === focus ? "focus" : "", id === select ? "selected" : "", PLANNED.has(item.status) ? "planned" : ""].join(" "), style: `--depth:${depth}` },
          parent
            ? h("button.twisty", { "aria-label": expanded ? "Collapse" : "Expand", onclick: (event) => {
                event.stopPropagation();
                if (expanded) open.delete(id);
                else open.add(id);
                document.dispatchEvent(new Event("outline-toggle"));
              } }, icon("chevron-right"))
            : h("span.twisty"),
          h("a", { href: "#", "data-kind": item.kind, onclick: (event) => (event.preventDefault(), go(parent ? { page: "map", focus: id } : routeTo(id))) },
            icon(item.icon ?? KIND_ICONS[item.kind]),
            h("span", {}, item.name),
          ),
        ),
        parent && expanded ? branch(item.children, depth + 1) : null,
      );
    }));
  return h("nav.outline", { "aria-label": "Outline" }, branch(app.blueprint.roots, 0));
};

type Hit = { kind: string; title: string; detail: string; icon: string; route: Route; score: number };

const score = (query: string, ...fields: Array<string | undefined>): number => {
  let best = 0;
  fields.forEach((field, index) => {
    const text = (field ?? "").toLowerCase();
    const at = text.indexOf(query);
    if (at === -1) return;
    const weight = index === 0 ? 100 : index === 1 ? 60 : 20;
    best = Math.max(best, weight - (at === 0 ? 0 : 10) - Math.min(9, text.length / 20));
  });
  return best;
};

const search = (query: string): Hit[] => {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: Hit[] = [];
  for (const item of Object.values(app.blueprint.nodes)) {
    const s = score(q, item.name, item.id, `${item.summary ?? ""} ${item.tech ?? ""}`);
    if (s) hits.push({ kind: item.kind, title: item.name, detail: pathOf(item.id).slice(0, -1).map((step) => step.name).join(" › ") || item.kind, icon: item.icon ?? KIND_ICONS[item.kind], route: item.children.length ? { page: "map", focus: item.id } : routeTo(item.id), score: s });
  }
  for (const item of Object.values(app.blueprint.decisions)) {
    const s = score(q, item.title, item.id, item.choice);
    if (s) hits.push({ kind: "decision", title: item.title, detail: item.choice, icon: "scale", route: { page: "decisions", select: item.id }, score: s - 5 });
  }
  for (const item of Object.values(app.blueprint.milestones)) {
    const s = score(q, item.title, item.id, item.summary);
    if (s) hits.push({ kind: "milestone", title: item.title, detail: item.status, icon: "flag", route: { page: "roadmap", select: item.id }, score: s - 5 });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 30);
};

/** Open the search dialog over the page. */
export const openSearch = (): void => {
  if (document.querySelector(".search-dialog")) return;
  let hits: Hit[] = [];
  let active = 0;
  const list = h("ul.hits", { role: "listbox" });
  const input = h("input", { type: "search", placeholder: "Search parts, decisions, milestones…", "aria-label": "Search" });
  const close = (): void => dialog.remove();
  const choose = (hit: Hit | undefined): void => {
    if (!hit) return;
    close();
    go(hit.route);
  };
  const draw = (): void => {
    list.replaceChildren(...hits.map((hit, index) =>
      h("li", { role: "option", "aria-selected": String(index === active), "data-kind": hit.kind, onclick: () => choose(hit), onpointermove: () => {
        if (active !== index) (active = index, draw());
      } },
        icon(hit.icon),
        h("span.hit-title", {}, hit.title),
        h("span.hit-detail", {}, hit.detail),
      )));
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  };
  input.addEventListener("input", () => {
    hits = search(input.value);
    active = 0;
    draw();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") (active = Math.min(hits.length - 1, active + 1), draw(), event.preventDefault());
    else if (event.key === "ArrowUp") (active = Math.max(0, active - 1), draw(), event.preventDefault());
    else if (event.key === "Enter") choose(hits[active]);
    else if (event.key === "Escape") close();
  });
  const dialog: HTMLDivElement = h("div.search-dialog", { onclick: (event) => event.target === dialog && close() },
    h("div.search-box", {}, h("div.search-input", {}, icon("search"), input), list));
  document.body.appendChild(dialog);
  input.focus();
};
