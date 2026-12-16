// A harness's columns, left to right: the ones a role fills (the chat, the code column, the
// assistant's board) and the tab columns the shell adds while tabs name them, with the function key
// that makes each active.

/** One column of a harness's layout. */
export class LayoutColumn {
  /** The column's id, as its plugin or the shell registers it. */
  readonly id: string;
  /** A tab column's title before a tab shows ("" for a role's column, which its plugin titles). */
  readonly title: string;
  /** Left to right among the columns. */
  readonly order: number;
  /** A tab column, which the shell adds while tabs name it; false for a role's column. */
  readonly tabs: boolean;
  /** The function key that makes it active ("f1"), "" for none. */
  readonly key: string;

  constructor(id: string, title: string, order: number, tabs: boolean, key: string) {
    this.id = id;
    this.title = title;
    this.order = order;
    this.tabs = tabs;
    this.key = key;
  }
}

/** lightcode's columns as they have always been: the chat, the tools, the files, the code. */
export const codingLayout = (): LayoutColumn[] => [
  new LayoutColumn("chat", "", 0, false, "f1"),
  new LayoutColumn("tools", "Tools", 0.5, true, "f6"),
  new LayoutColumn("side", "Files", 1, true, "f2"),
  new LayoutColumn("code", "", 2, false, "f3"),
];
