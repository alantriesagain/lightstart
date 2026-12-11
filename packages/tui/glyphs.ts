/**
 * @file The characters the controls draw with, by what they mean, and the one table the process draws
 * with: the controls read its fields when they render, and an app sets the fields it wants otherwise at
 * start, or calls `useAscii()` for a terminal or font without the box-drawing and geometric shapes.
 */

export class Glyphs {
  /** A switch on and off: its knob at the end of the track it has crossed, or at the start. */
  switchOn = "━━●";
  switchOff = "○──";
  /** A box of a multiple choice, ticked and not; a choice of one, chosen and not. */
  checked = "▣";
  unchecked = "□";
  radioOn = "◉";
  radioOff = "○";
  /** The row the keys are on, and the mark of a chosen row. */
  cursor = "›";
  chosen = "✓";
  /** A tree's folder open and closed, and its guides: a branch, the last branch, a line passing by. */
  expanded = "▾";
  collapsed = "▸";
  branch = "├─";
  lastBranch = "└─";
  pass = "│ ";
  /** A select's field while its list is open and closed. */
  selectOpen = "▴";
  selectClosed = "▾";
  /** A slider's track before and after its knob, and the knob. */
  sliderFilled = "━";
  sliderEmpty = "─";
  sliderKnob = "●";
  /** A meter's full cell, its empty cell, and the parts of a cell from one eighth to seven. */
  meterFull = "█";
  meterEmpty = " ";
  meterParts = "▏▎▍▌▋▊▉";
  /** A segmented meter's filled and empty cells. */
  meterOn = "▰";
  meterOff = "▱";
  /** A tab's close mark, the marks of tabs hidden to the left and right, and what stands between segments. */
  close = "×";
  moreLeft = "‹";
  moreRight = "›";
  separator = "│";
  /** What a list shows before the count of rows hidden above and below it. */
  moreUp = "↑";
  moreDown = "↓";

  /** Set every field to its ASCII stand-in. */
  useAscii(): void {
    this.switchOn = "[on ]";
    this.switchOff = "[off]";
    this.checked = "[x]";
    this.unchecked = "[ ]";
    this.radioOn = "(*)";
    this.radioOff = "( )";
    this.cursor = ">";
    this.chosen = "*";
    this.expanded = "v";
    this.collapsed = ">";
    this.branch = "|-";
    this.lastBranch = "`-";
    this.pass = "| ";
    this.selectOpen = "^";
    this.selectClosed = "v";
    this.sliderFilled = "=";
    this.sliderEmpty = "-";
    this.sliderKnob = "o";
    this.meterFull = "#";
    this.meterEmpty = "-";
    this.meterParts = "";
    this.meterOn = "#";
    this.meterOff = "-";
    this.close = "x";
    this.moreLeft = "<";
    this.moreRight = ">";
    this.separator = "|";
    this.moreUp = "^";
    this.moreDown = "v";
  }

  /** Set every field back to its default. */
  useUnicode(): void {
    const fresh = new Glyphs();
    this.switchOn = fresh.switchOn;
    this.switchOff = fresh.switchOff;
    this.checked = fresh.checked;
    this.unchecked = fresh.unchecked;
    this.radioOn = fresh.radioOn;
    this.radioOff = fresh.radioOff;
    this.cursor = fresh.cursor;
    this.chosen = fresh.chosen;
    this.expanded = fresh.expanded;
    this.collapsed = fresh.collapsed;
    this.branch = fresh.branch;
    this.lastBranch = fresh.lastBranch;
    this.pass = fresh.pass;
    this.selectOpen = fresh.selectOpen;
    this.selectClosed = fresh.selectClosed;
    this.sliderFilled = fresh.sliderFilled;
    this.sliderEmpty = fresh.sliderEmpty;
    this.sliderKnob = fresh.sliderKnob;
    this.meterFull = fresh.meterFull;
    this.meterEmpty = fresh.meterEmpty;
    this.meterParts = fresh.meterParts;
    this.meterOn = fresh.meterOn;
    this.meterOff = fresh.meterOff;
    this.close = fresh.close;
    this.moreLeft = fresh.moreLeft;
    this.moreRight = fresh.moreRight;
    this.separator = fresh.separator;
    this.moreUp = fresh.moreUp;
    this.moreDown = fresh.moreDown;
  }
}

/** The glyphs the process draws with. */
export const glyphs = new Glyphs();
