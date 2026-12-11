/**
 * @file A tree: the rows it draws, expand and collapse from the keys and the mouse, the lazy children,
 * the refresh that keeps the cursor, the guides, type-ahead, and a deep and a wide hierarchy.
 */
import { KeyEvent, MouseEvent, TElement, hitTestLayers } from "@lightstart/light/native/tui";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { Headless } from "@lightstart/test/headless.ts";
import { glyphs } from "../glyphs.ts";
import { StaticTreeSource, Tree, TreeNode, TreeSource } from "../tree.ts";

const key = (name: string, text = "", ctrl = false, alt = false, shift = false): KeyEvent => new KeyEvent(name, text, ctrl, alt, shift);
const typed = (text: string): KeyEvent => key("char", text);

const build = (): { tree: Tree; src: TreeNode; a: TreeNode; b: TreeNode; test: TreeNode; c: TreeNode } => {
  const src = new TreeNode("src", "src");
  src.folder = true;
  const a = new TreeNode("a", "a.ts", "detail");
  a.mark = "M";
  a.markFg = "yellow";
  const b = new TreeNode("b", "b.ts");
  const test = new TreeNode("test", "test");
  test.folder = true;
  const c = new TreeNode("c", "c.ts");
  const kids = new Map<string, TreeNode[]>();
  kids.set("src", [a, b]);
  kids.set("test", [c]);
  const tree = new Tree();
  tree.setSource(new StaticTreeSource([src, test], kids));
  tree.expanded.value = ["src"];
  tree.refresh();
  return { tree, src, a, b, test, c };
};

const built = build();
const tree = built.tree;
const head = new Headless(tree, 30, 8);
const rows = (): string[] => head.screen();
eq("a folder is marked open and bold at depth 0", rows()[0].trimEnd(), "▾ src");
eq("a child is indented and shows its detail and mark", rows()[1].trimEnd(), "    a.ts  detail  M");
eq("a leaf has a blank marker of the folder's width", rows()[2].trimEnd(), "    b.ts");
eq("a closed folder", rows()[3].trimEnd(), "▸ test");
eq("the first row starts under the cursor", tree.cursor.value, "src");

tree.key(key("down"));
eq("Down moves to the child", tree.cursor.value, "a");
tree.key(key("down"));
eq("and to the next one", tree.cursor.value, "b");
tree.key(key("down"));
eq("and to the next root", tree.cursor.value, "test");
tree.key(key("down"));
eq("Down stops at the last row", tree.cursor.value, "test");
tree.key(key("up"));
eq("Up moves back", tree.cursor.value, "b");
tree.key(key("left"));
eq("Left on a leaf moves to its parent", tree.cursor.value, "src");
tree.key(key("left"));
eq("Left on an open folder collapses it", tree.expanded.value.join(","), "");
eq("so its children leave", rows()[1].trimEnd(), "▸ test");
tree.key(key("right"));
eq("Right expands a closed folder", tree.expanded.value.join(","), "src");
tree.key(key("right"));
eq("Right on an open folder moves to its first child", tree.cursor.value, "a");
tree.key(key("home"));
eq("Home is the first row", tree.cursor.value, "src");
tree.key(key("end"));
eq("End is the last row", tree.cursor.value, "test");
tree.key(key("pageup"));
ok("PageUp moves up", tree.cursor.value !== "test");
tree.key(key("pagedown"));
eq("PageDown returns to the last row", tree.cursor.value, "test");
tree.key(key(" "));
eq("Space toggles a folder", tree.expanded.value.join(","), "src,test");
tree.key(key(" "));
eq("and closes it again", tree.expanded.value.join(","), "src");

const activated: string[] = [];
tree.onActivate = (id: string) => activated.push(id);
tree.cursor.value = "a";
tree.key(key("enter"));
eq("Enter activates the row", activated.join(","), "a");

let now = 5000;
tree.clock = () => now;
tree.cursor.value = "src";
tree.key(typed("t"));
eq("type-ahead moves to a label", tree.cursor.value, "test");
now = 5600;
tree.cursor.value = "src";
tree.key(typed("b"));
eq("type-ahead finds a child", tree.cursor.value, "b");

class Counting extends TreeSource {
  rootNodes: TreeNode[];
  kids: Map<string, TreeNode[]>;
  calls: string[] = [];
  constructor(rootNodes: TreeNode[], kids: Map<string, TreeNode[]>) {
    super();
    this.rootNodes = rootNodes;
    this.kids = kids;
  }
  roots(): TreeNode[] {
    return this.rootNodes;
  }
  children(id: string): TreeNode[] {
    this.calls.push(id);
    const found = this.kids.get(id);
    return found === undefined ? [] : found;
  }
}

const lazySrc = new TreeNode("s", "s");
lazySrc.folder = true;
const lazyKids = new Map<string, TreeNode[]>();
const lazyChild = new TreeNode("d", "d");
lazyChild.folder = true;
lazyKids.set("s", [lazyChild]);
lazyKids.set("d", [new TreeNode("e", "e")]);
const counting = new Counting([lazySrc], lazyKids);
const lazyTree = new Tree();
lazyTree.setSource(counting);
lazyTree.expanded.value = ["s"];
lazyTree.refresh();
eq("only the open folder's children are read", counting.calls.join(","), "s");
lazyTree.expanded.value = ["s", "d"];
lazyTree.refresh();
eq("opening a child reads it too", counting.calls.join(","), "s,s,d");

const refreshed = build();
const refreshedHead = new Headless(refreshed.tree, 30, 8);
refreshedHead.paint();
refreshed.tree.cursor.value = "b";
refreshed.tree.refresh();
eq("refresh keeps the cursor on its id", refreshed.tree.cursor.value, "b");
const keep = refreshed.tree;
const source = new StaticTreeSource([built.src, built.test], new Map<string, TreeNode[]>());
source.setChildren("src", [built.a]);
keep.source = source;
keep.refresh();
eq("when the row is gone, the cursor moves to the nearest row above", keep.cursor.value, "a");
source.setChildren("src", []);
keep.refresh();
eq("with nothing above, it moves to the tree's first row", keep.cursor.value, "src");

const revealed = build();
const revealedHead = new Headless(revealed.tree, 30, 8);
revealedHead.paint();
revealed.tree.expanded.value = [];
eq("reveal opens the path first and moves the cursor", String(revealed.tree.reveal("b", ["src"])) + " " + revealed.tree.cursor.value + " " + revealed.tree.expandedIds().join(","), "true b src");
eq("revealing an id that is not there answers false", String(revealed.tree.reveal("nope")), "false");
revealed.tree.setExpanded([]);
eq("setExpanded replaces the open folders", String(revealed.tree.expandedIds().length) + " " + String(revealed.tree.visibleCount()), "0 2");

const pressed = build();
const pressedHead = new Headless(pressed.tree, 30, 8);
pressedHead.paint();
const pressedActivated: string[] = [];
pressed.tree.onActivate = (id: string) => pressedActivated.push(id);
pressed.tree.activateOnPress = true;
pressed.tree.pressAt(1, 5);
eq("a press away from the marker activates with activateOnPress", pressedActivated.join(",") + " " + pressed.tree.cursor.value, "a a");
pressed.tree.pressAt(0, 0);
eq("a press on the marker still toggles", pressed.tree.expandedIds().join(","), "");

const styled = new Tree();
const boldNode = new TreeNode("n", "name");
boldNode.fg = "red";
boldNode.bold = true;
boldNode.dim = true;
styled.setSource(new StaticTreeSource([boldNode], new Map<string, TreeNode[]>()));
const styledLine = styled.visibleLine(0);
eq("a node's fg, bold and dim reach its label", styledLine.runs[2].fg + " " + String(styledLine.runs[2].bold) + " " + String(styledLine.runs[2].dim), "red true true");

const guided = new Tree();
const gsrc = new TreeNode("src", "src");
gsrc.folder = true;
const glib = new TreeNode("lib", "lib");
glib.folder = true;
const gx = new TreeNode("x", "x");
const gb = new TreeNode("b", "b");
const gtest = new TreeNode("test", "test");
gtest.folder = true;
const gkids = new Map<string, TreeNode[]>();
gkids.set("src", [glib, gb]);
gkids.set("lib", [gx]);
gkids.set("test", []);
guided.setSource(new StaticTreeSource([gsrc, gtest], gkids));
guided.expanded.value = ["src", "lib"];
guided.guides.value = true;
guided.refresh();
const guideHead = new Headless(guided, 30, 8);
eq("a branch leads to a child that is not last", guideHead.screen()[1].trimEnd(), "├─▾ lib");
eq("an ancestor that continues draws a passing line", guideHead.screen()[2].trimEnd(), "│ └─  x");
eq("the last child gets the closing branch", guideHead.screen()[3].trimEnd(), "└─  b");
eq("a root has no guide", guideHead.screen()[0].trimEnd(), "▾ src");

const mouse = build();
const mouseHead = new Headless(mouse.tree, 30, 8);
mouseHead.paint();
let held: TElement | null = null;
const press = (x: number, y: number): void => {
  held = hitTestLayers(mouseHead.root, x, y);
  if (held !== null) {
    held.dispatch(new MouseEvent("mousedown", x, y, 0, false, false, false));
    held.dispatch(new MouseEvent("mouseup", x, y, 0, false, false, false));
  }
  mouseHead.paint();
};
press(0, 3);
eq("a press on a folder's marker toggles it", mouse.tree.expanded.value.join(","), "src,test");
press(0, 3);
eq("and toggles it back", mouse.tree.expanded.value.join(","), "src");
press(5, 1);
eq("a press elsewhere moves the cursor", mouse.tree.cursor.value, "a");

const ascii = build();
glyphs.useAscii();
const asciiHead = new Headless(ascii.tree, 30, 8);
eq("ASCII draws its open and closed marks", asciiHead.screen()[0].trimEnd() + "|" + asciiHead.screen()[3].trimEnd(), "v src|> test");
ascii.tree.guides.value = true;
asciiHead.paint();
eq("and its branches", asciiHead.screen()[1].trimEnd(), "|-  a.ts  detail  M");
glyphs.useUnicode();

const deepNodes = 100000;
const root = new TreeNode("n0", "0");
root.folder = true;
const deepKids = new Map<string, TreeNode[]>();
let previous = root;
const deepExpanded: string[] = ["n0"];
for (let i = 1; i <= deepNodes; i++) {
  const node = new TreeNode("n" + String(i), String(i));
  node.folder = i < deepNodes;
  deepKids.set(previous.id, [node]);
  previous = node;
  if (node.folder) deepExpanded.push(node.id);
}
const deep = new Tree();
deep.setSource(new StaticTreeSource([root], deepKids));
deep.expanded.value = deepExpanded;
deep.refresh();
eq("a 100k-deep chain flattens without recursion", String(deep.visibleCount()), String(deepNodes + 1));
const last = deep.visibleLine(deepNodes);
ok("and its last row draws", last.runs.length > 0);

const wideKids: TreeNode[] = [];
for (let i = 0; i < 20000; i++) wideKids.push(new TreeNode("w" + String(i), "item " + String(i)));
const wideRoot = new TreeNode("wide", "wide");
wideRoot.folder = true;
const wideMap = new Map<string, TreeNode[]>();
wideMap.set("wide", wideKids);
const wide = new Tree();
wide.setSource(new StaticTreeSource([wideRoot], wideMap));
wide.expanded.value = ["wide"];
wide.refresh();
eq("a 20k-wide folder flattens", String(wide.visibleCount()), "20001");
ok("and its last row draws", wide.visibleLine(20000).runs.length > 0);

head.unmount();
refreshedHead.unmount();
revealedHead.unmount();
pressedHead.unmount();
guideHead.unmount();
mouseHead.unmount();
asciiHead.unmount();
done();
