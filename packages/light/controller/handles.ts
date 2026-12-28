/**
 * @lightstart/light/controller/handles: the handles defineController made
 * What a host reads to name and start its controllers, apart from
 * `defineController` itself: that defines accessors by run-time keys, and in a
 * native build one such definition makes every getter of the program look for
 * an own property first (which scriptc 0.6.0 throws on for a class it cannot
 * view as a dynamic value, SC1090). A terminal app loads this and not that.
 */

import { getAdapter } from "./sync.ts";

/** What naming a handle needs from the controller behind it. */
export interface HandleEntry {
  named(): boolean;
  register(): void;
}

const handles: WeakMap<object, HandleEntry> = new WeakMap();

/** Record a handle `defineController` made. */
export const recordHandle = (handle: Record<string, unknown>, entry: HandleEntry): void => {
  handles.set(handle, entry);
};

/** Whether `value` is a handle `defineController` made: every member it declares is the app's, and light's own all begin with `$`. */
export const isControllerHandle = (value: unknown): boolean => typeof value === "object" && value !== null && handles.has(value as Record<string, unknown>);

/**
 * Make each controller a sync target by its name: `sync: "<name>"` binds to
 * it, building it on the first binding, and after `dispose()` a later binding
 * reaches the next instance. A name a sync adapter already holds is refused,
 * since one of the two would answer for both; a controller named twice is
 * named once.
 */
export const nameControllers = (controllers: ReadonlyArray<Record<string, unknown>>) => {
  for (const handle of controllers) {
    const entry = handles.get(handle);
    if (!entry || entry.named()) continue;
    const { name } = handle.definition as { name: string };
    if (getAdapter(name)) throw new Error(`Controller "${name}" has the name of the sync adapter "${name}"; rename the controller`);
    entry.register();
  }
};
