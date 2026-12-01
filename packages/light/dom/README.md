# @lightstart/light/dom

The browser host of the renderer: everything in light that needs a document.

| File | What it owns |
|---|---|
| `index.js` | The browser host in one import: `View`, the definition wrappers, `configureView`, `DomHost` |
| `view.js` | The browser `View`: a custom element that carries the update cycle of `ViewCore` (`view/core.js`) on its own prototype. The class declares the cycle's methods as calls into the core so it has their types, then takes the core's functions themselves in their place, so an update costs no extra call; `$own` stays the element's, since it also takes a list. `View.define` builds a class from a definition, `View.register` installs one written by hand with signal fields, a tracked render and the props its `static props` declares |
| `host.js` | `DomHost`: templates through `<template>` + `innerHTML`, cloning with `importNode` and a TreeWalker, DOM nodes, attributes, properties, listeners, animation-frame flushes that fall back to a timeout while the page is hidden, `reportError` |
| `adopt.js` | Two-stage adoption of prerendered markup: the structural match walk, marker pairs, child-root skipping, and the `resolvePending`/`adoptPart`/`rootPart` hooks it installs into the engine |
| `slots.js` | Light-DOM `<slot>` projection: unit walkers, `SlotPart`, `projectSlots`, the `<unslotted>` holder |
| `types.ts` | `SlotHost`, `ProjectHooks`, `ProjectedUnit` |

`@lightstart/light/html` installs the DOM host when it loads; `@lightstart/light/html/core` is the same engine without it, for hosts that are not a browser.

## Trusted Types

A page that requires Trusted Types (`require-trusted-types-for 'script'`, as an installed web app's CSP does) refuses a string assigned to `innerHTML`. `DomHost` parses two kinds of markup, a template's own static strings and what an author passed to `unsafeHTML`, so both go through one policy named `light`, as lit does with its own. The policy is made the first time markup is parsed. On a page without Trusted Types, or whose CSP does not allow the name `light`, the host keeps plain strings, and in the second case the browser reports the refused assignment as it would have anyway. `html/trusted-types.browser.test.js` renders `html`, `svg` and `unsafeHTML` under the requirement.
