# AGENTS.md

The client of Your Canvas: one web UI that reaches both engines only through the supervisor's front door, in a browser
served by the supervisor or through the client program on the person's computer, wrapped by the desktop app
(Electron) and the phone app (Capacitor, `phone/`).

## Rules

- `docs/decisions.md` holds the owner's decisions; reopening one is the owner's call.
- Canonical JSON, signing, the approval text and the engines' types come from `@yourcanvas/protocol`; never copy them.
  A change it needs is made and tagged there.
- A change the supervisor or an engine needs is separate work in that repo: say what you need, do not edit across.
- After a change to `src/page/styles/`, the tokens or the walls, run `pnpm test:browser:visual`; run
  `pnpm test:browser:full` on the final head. While iterating, `node --test test/browser/<file>.browser.ts`.
- `origin` is the GitHub repo; agents never push to it.
- Never print the signing identity's name or team when packing the desktop app.

## Checks

| Rule | Enforced by |
|---|---|
| Screens' words: Your Canvas in two words, no avoided word, no ":" or ";" in prose, Dutch quotes “…” | `test/code-words.test.ts` |
| Comments only for licences, live directives and foreign constraints | `pnpm lint` (`yourcanvas-comments`, `comments-baseline.json`) |
| A test's name says behaviour, never who decided, when, a review round or a package code | `test/test-titles.test.ts` |
| `src/lib`, `src/page`, `src/program` import only what their part may | `test/boundaries.test.ts` |
| A test reaches only this computer, in a home and PATH of its own | `test/support/sandbox.ts` |
| A checkout's desktop app never runs against the default homes | `src/desktop/checkout-homes.ts` |
| Every backticked path in the docs exists | `test/doc-paths.test.ts` |

## Real accounts are at stake

- A person's signed-in sessions live in their home's engine machine
  (`~/Library/Application Support/yourcanvas-supervisor/engine-machine/data.img` on a Mac). Never start, stop, remove
  or wipe an engine machine, Docker container or volume you did not create. Tests use stand-ins and homes of
  their own, named `yct-…`.
- The default home may be a person's live one, run by the installed app
  (`~/Library/Application Support/yourcanvas/runtime/current`). Never install, start or stop it from a checkout; a test
  or a try-out uses a home folder of its own.
- Never contact a real site or a vendor's sign-in or model address.
- No device key, pairing code, pairing link or credential, nor part of one, in output, a log, a test result or a
  commit.
