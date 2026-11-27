# @lightstart/pty

A program started in a pseudo-terminal, for a native app compiled by scriptc
and for tests under node. The C binding (`native/pty.c`) uses `forkpty` on
Linux and macOS; the wrapper keeps one handle per child and never blocks.

```js
import { Pty } from "@lightstart/pty";

const pty = Pty.start(["sh"], { cwd: "/tmp", env: null, cols: 80, rows: 24 });
if (pty !== null) {
  pty.write("echo hi\n");
  const text = pty.read();
  if (pty.exited()) console.log(pty.exitCode());
  pty.close();
}
```

## A terminal

- `Pty.start(argv, options)` answers a `Pty`, or null when no terminal could
  be made. `options.cwd` defaults to the parent's, `options.env` is
  `name=value` strings or null for the parent's environment, and `cols`/`rows`
  default to 80 by 24.
- `read()` answers what waits now as a string, and "" when nothing does. It
  never waits. A UTF-8 sequence split across two reads is held back and comes
  out whole on the next read. Poll it every 10 to 20 ms from a UI.
- `eof()` says the child closed its side, so no further output will come.
- `write(text)`, `resize(cols, rows)` (which also sends the child SIGWINCH),
  `exited()`, `exitCode()` (128 plus the signal when it was killed, -1 before
  it exits), `kill(signal)` and `close()`.
- `close()` releases the terminal; it does not kill the child, and it reaps only a child that already exited. A process that starts many programs (a daemon) stops a child it is done with (`kill`), polls `exited()` until it is true, then calls `close()`, so no child is left unreaped. Each master is close-on-exec, so a program started later does not hold an earlier one's terminal open.

The C API is `pty_spawn`, `pty_read`, `pty_write`, `pty_resize`,
`pty_exited`, `pty_exit_code`, `pty_eof`, `pty_kill` and `pty_close`, bound by
`native/ffi.json`. `argv` and `env` cross as newline-separated text (so an
argument cannot contain a newline), and a read copies bytes into the caller's
buffer.

## Building

```sh
native/build.sh
```

This makes `native/out/libpty.a`, which the manifest links; Linux additionally
links `-lutil` (listed in the manifest). `light test` runs the `native`
prepare step first.

## Under node

node has no pseudo-terminal without a native module, so the test stand-in
`native/pty-node.mjs` runs the child under `script -qfec <command> /dev/null`
on Linux, with the size set by `stty` before the command, and on macOS under a
small python3 relay over `pty.fork` (macOS's `script` needs a terminal on its
own stdin, which a test's pipe is not) that sets the size and exits with the
child's status. Reads are raw bytes, so the wrapper's UTF-8 handling is the
same.
`resize()` answers false there, because the running child's terminal size
cannot be changed.
