/**
 * @file A select: the rows it draws, every key, the filter and the type-ahead, the numbered and multi
 * forms, the window and its hints, the dropdown's open and close, mouse presses and the wheel, and the
 * ASCII glyphs.
 */
import { CustomEvent, KeyEvent, MouseEvent, TElement, View, WheelEvent, hitTestLayers, html } from "@lightstart/light/native/tui";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { Headless } from "@lightstart/test/headless.ts";
import { glyphs } from "../glyphs.ts";
import { Select, SelectItem } from "../select.ts";

const key = (name: string, text = "", ctrl = false, alt = false, shift = false): KeyEvent => new KeyEvent(name, text, ctrl, alt, shift);
const typed = (text: string): KeyEvent => key("char", text);
const space = (): KeyEvent => key("char", " ");

const fruits = (): SelectItem[] => [
  SelectItem.heading("Fruits"),
  new SelectItem("apple", "Apple", "red"),
  new SelectItem("banana", "Banana", "yellow"),
  SelectItem.heading("Vegetables"),
  new SelectItem("carrot", "Carrot", "root"),
];
const disabled = (items: SelectItem[]): SelectItem[] => {
  items[2].enabled = false;
  return items;
};

const first = new Select();
const items = disabled(fruits());
first.items.value = items;
first.rows.value = 8;
const head = new Headless(first, 40, 10);

const rows = (): string[] => head.screen();
eq("a header is dim bold and its rows are marked", rows()[0].slice(0, 14), "  Fruits");
eq("the first enabled row has the cursor and its detail", rows()[1].slice(0, 14), "› Apple  red");
eq("a disabled row still draws and is skipped by the keys", rows()[2].trimEnd(), "  Banana  yellow");
first.key(key("down"));
eq("Down moves over the disabled row", String(first.cursor.value), "4");
eq("and the cursor is drawn there", rows()[4].slice(0, 16), "› Carrot  root");
first.key(key("down"));
eq("Down wraps round the list", String(first.cursor.value), "1");
first.key(key("up"));
eq("Up wraps back", String(first.cursor.value), "4");
first.key(key("home"));
eq("Home is the first enabled row", String(first.cursor.value), "1");
first.key(key("end"));
eq("End is the last enabled row", String(first.cursor.value), "4");
first.key(key("pageup"));
eq("PageUp moves up by the shown rows", String(first.cursor.value), "1");
first.key(key("pagedown"));
eq("PageDown moves down by them", String(first.cursor.value), "4");
first.key(key("n", "", true));
eq("Ctrl+N moves down", String(first.cursor.value), "1");
first.key(key("p", "", true));
eq("Ctrl+P moves up", String(first.cursor.value), "4");
first.key(key("enter"));
eq("Enter chooses the row", first.value.value, "carrot");
eq("and closes nothing in list mode", String(first.open.value), "false");

const marked = new Select();
marked.items.value = fruits();
marked.multi.value = true;
marked.rows.value = 8;
const multiHead = new Headless(marked, 40, 10);
marked.key(space());
eq("Space toggles a chosen row", marked.chosen.value.join(","), "apple");
eq("and checks it", multiHead.screen()[1].slice(0, 18), "› ▣ Apple  red");
marked.key(key("down"));
marked.key(space());
eq("Space toggles another", marked.chosen.value.join(","), "apple,banana");
marked.key(space());
eq("and toggles it off", marked.chosen.value.join(","), "apple");
marked.key(key("down"));
marked.key(space());
eq("moving past a header skips it", marked.chosen.value.join(","), "apple,carrot");
eq("and the cursor stays on a real row", String(marked.cursor.value), "4");
multiHead.paint();
eq("the header has no mark", multiHead.screen()[3].slice(0, 14), "    Vegetables");

const numbered = new Select();
numbered.items.value = disabled(fruits());
numbered.numbered.value = true;
numbered.rows.value = 8;
const numberHead = new Headless(numbered, 40, 10);
eq("the numbered rows count the enabled items", numberHead.screen()[1].slice(0, 18), "› 1. Apple  red");
eq("a disabled row is not numbered", numberHead.screen()[2].trimEnd(), "     Banana  yellow");
numbered.key(typed("2"));
eq("a digit chooses its numbered row", numbered.value.value, "carrot");
eq("and moves the cursor there", String(numbered.cursor.value), "4");

const filtered = new Select();
const rankItems: SelectItem[] = [];
rankItems.push(SelectItem.heading("Fruit"));
rankItems.push(new SelectItem("pineapple", "Pineapple", "spiky"));
rankItems.push(new SelectItem("apple", "Apple", "red"));
rankItems.push(new SelectItem("banana", "Banana", "yellow"));
rankItems.push(new SelectItem("cherry", "Cherry", "small"));
filtered.items.value = rankItems;
filtered.filtering.value = true;
filtered.rows.value = 8;
const filterHead = new Headless(filtered, 40, 10);
filtered.key(typed("a"));
filtered.key(typed("p"));
eq("the filter text shows above the list", filterHead.screen()[0].slice(0, 4), "ap");
eq("a prefix match ranks first, then the rest", filterHead.screen()[2].slice(0, 12), "› Apple  red");
eq("the filtered list keeps its header", filterHead.screen()[1].slice(0, 10), "  Fruit");
eq("and keeps the ones that contain the word", filterHead.screen()[3].trimEnd(), "  Pineapple  spiky");
filtered.key(typed("p"));
filtered.key(typed("i"));
eq("a word that appears in no label leaves no rows", filterHead.screen()[0].slice(0, 4), "appi");
eq("and no header", String(filterHead.screen().length), "1");
filtered.key(key("backspace"));
eq("Backspace edits the filter", filterHead.screen()[0].slice(0, 4), "app");
filtered.key(key("backspace"));
eq("and again", filterHead.screen()[0].slice(0, 4), "ap");
filtered.key(key("backspace"));
filtered.key(key("backspace"));
eq("emptied, the list widens again", filterHead.screen()[0].slice(0, 10), "  Fruit");
ok("Backspace with no text is not used", !filtered.key(key("backspace")));

const ahead = new Select();
ahead.items.value = fruits();
ahead.rows.value = 8;
let now = 1000;
ahead.clock = () => now;
new Headless(ahead, 40, 10);
ahead.key(typed("c"));
eq("type-ahead finds a label", String(ahead.cursor.value), "4");
now += 600;
ahead.key(typed("b"));
eq("a new letter after the delay starts a new search", String(ahead.cursor.value), "2");

const off = new Select();
off.items.value = fruits();
off.rows.value = 8;
off.typeahead.value = false;
const offHead = new Headless(off, 40, 10);
ok("a letter with type-ahead off is not used", !off.key(typed("c")));
eq("and the cursor stays where it was", String(off.cursor.value), "-1");

const windowed = new Select();
const many: SelectItem[] = [];
for (let i = 0; i < 20; i++) many.push(new SelectItem("i" + String(i), "Item " + String(i)));
windowed.items.value = many;
windowed.rows.value = 3;
const windowHead = new Headless(windowed, 40, 10);
eq("a window shows its rows and how many are below", windowHead.screen()[3].trimEnd(), "↓ 17 more");
windowed.key(key("down"));
windowed.key(key("down"));
windowed.key(key("down"));
eq("scrolling down shows how many are above", windowHead.screen()[0].trimEnd(), "↑ 1 more");
eq("and keeps the cursor in view", windowHead.screen()[3].slice(0, 13), "› Item 3");
windowed.key(key("end"));
eq("End keeps the last row in view", windowHead.screen()[3].slice(0, 14), "› Item 19");

const dropdown = new Select();
dropdown.mode.value = "dropdown";
dropdown.items.value = fruits();
dropdown.value.value = "apple";
dropdown.placeholder.value = "Pick one";
const dropHead = new Headless(dropdown, 40, 12);
eq("closed, the field shows the chosen label and its mark", dropHead.screen()[0].slice(0, 5), "Apple");
eq("and the closed mark at the right", dropHead.screen()[0].slice(36, 40), "   ▾");
dropdown.key(key("enter"));
ok("Enter opens a dropdown", dropdown.open.value);
eq("the open layer starts under the field", dropHead.screen()[1].slice(0, 1), "▁");
eq("and draws the list", dropHead.screen()[3].trimEnd(), "▏     Fruits         ▕");
dropdown.key(key("escape"));
eq("Escape closes it", String(dropdown.open.value), "false");
dropdown.key(key("down"));
ok("Down opens it again", dropdown.open.value);
dropdown.key(key("escape"));
dropHead.paint();

let held: TElement | null = null;
const press = (x: number, y: number): void => {
  held = hitTestLayers(dropHead.root, x, y);
  if (held !== null) held.dispatch(new MouseEvent("mousedown", x, y, 0, false, false, false));
  dropHead.paint();
};
press(1, 0);
ok("a press on the field opens", dropdown.open.value);
press(30, 8);
eq("a press outside closes it", String(dropdown.open.value), "false");
press(1, 0);
press(3, 4);
eq("a press on a row chooses it", dropdown.value.value, "apple");
eq("and closes the dropdown", String(dropdown.open.value), "false");

const mouse = new Select();
mouse.items.value = fruits();
mouse.rows.value = 8;
const mouseHead = new Headless(mouse, 40, 10);
mouseHead.paint();
const mousePress = (x: number, y: number): void => {
  const el = hitTestLayers(mouseHead.root, x, y);
  if (el !== null) el.dispatch(new MouseEvent("mousedown", x, y, 0, false, false, false));
  mouseHead.paint();
};
mousePress(6, 4);
eq("a press on a row moves the cursor and chooses it", mouse.value.value, "carrot");
eq("and the cursor moved", String(mouse.cursor.value), "4");
const wheelSelect = new Select();
const wheelItems: SelectItem[] = [];
for (let i = 0; i < 20; i++) wheelItems.push(new SelectItem("i" + String(i), "Item " + String(i)));
wheelSelect.items.value = wheelItems;
wheelSelect.rows.value = 3;
const wheelHead = new Headless(wheelSelect, 40, 10);
wheelHead.paint();
const turn = (delta: number): void => {
  const el = hitTestLayers(wheelHead.root, 2, 1);
  if (el !== null) el.dispatch(new WheelEvent(2, 1, delta, false, false, false));
  wheelHead.paint();
};
turn(1);
eq("the wheel scrolls the window", wheelHead.screen()[0].trimEnd(), "↑ 3 more");
eq("without moving the cursor", String(wheelSelect.cursor.value), "-1");

const choices: string[] = [];
const events = new Select();
events.items.value = disabled(fruits());
events.rows.value = 8;
events.onChoose = (value: string) => choices.push(value);
events.onHighlight = (value: string) => choices.push("hi:" + value);
class Host extends View {
  got: string[] = [];
  inner: Select;
  constructor(inner: Select) {
    super();
    this.inner = inner;
  }
  override render(): unknown {
    return html`<box @change=${(e: CustomEvent) => this.got.push(String(e.detail))}>${this.inner}</box>`;
  }
}
const host = new Host(events);
const hostHead = new Headless(host, 40, 10);
hostHead.paint();
events.key(key("down"));
events.key(key("enter"));
eq("the callbacks hear the move and the choice", choices.join(","), "hi:carrot,carrot,hi:carrot");
eq("a view not made by a tag still emits to its parent", host.got.join(","), "carrot");
hostHead.unmount();

glyphs.useAscii();
const ascii = new Select();
ascii.items.value = fruits();
ascii.multi.value = true;
ascii.rows.value = 8;
const asciiHead = new Headless(ascii, 40, 10);
eq("ASCII draws its own cursor and its unchecked mark", asciiHead.screen()[1].slice(0, 18), "> [ ] Apple  red");
ascii.key(space());
eq("a checked ASCII row", asciiHead.screen()[1].slice(0, 18), "> [x] Apple  red");
glyphs.useUnicode();

// Rows that change while the list is shown, and a filter that reads the detail too.
const late = new Select();
late.filtering.value = true;
late.rows.value = 8;
late.items.value = [new SelectItem("a", "a/one", "First"), new SelectItem("b", "b/two", "Second")];
const lateHead = new Headless(late, 40, 12);
lateHead.paint();
late.key(key("down"));
late.replace([SelectItem.heading("group"), new SelectItem("c", "c/three", "Third"), new SelectItem("a", "a/one", "First"), new SelectItem("b", "b/two", "Second")]);
eq("the cursor stays on the value it was on", String(late.cursor.value), "3");
for (const c of "second") late.key(new KeyEvent("char", c, false, false, false));
const lateRows = lateHead.screen().join("|");
ok("the filter finds a row by its detail", lateRows.includes("b/two") && !lateRows.includes("a/one"));
lateHead.unmount();

head.unmount();
multiHead.unmount();
numberHead.unmount();
filterHead.unmount();
offHead.unmount();
windowHead.unmount();
dropHead.unmount();
mouseHead.unmount();
wheelHead.unmount();
asciiHead.unmount();
done();
