# Where the client sits

The page reaches the engines only through the supervisor's front door (`../yourcanvas-supervisor/docs/front-door.md`):
in a browser it signs each request with its own device key; through the client program it talks plain HTTP on
loopback with a session secret, and the program signs and pins the front door's certificate.

| Part | Folder | |
|---|---|---|
| The library | `src/lib/` | Lasting. Runs in a browser, a phone's webview and Node. |
| The client program | `src/program/` | Lasting. Its command line runs without Electron. |
| The desktop app | `src/desktop/` | A thin Electron shell around the client program. |
| The phone app | `phone/` | A thin Capacitor shell around the built screens (`phone/README.md`). |
| The screens | `src/page/` | The web UI; they reach the engines only through `src/lib/`. |

## Copied code

- `src/page/styles/shell.css` and `src/page/components/` (Dialog, Announcer, controls, Page, ChatText): shared UI
  components and shell styles.
- `src/page/styles/base.css`: design tokens inside `.yc-base`; this copy is the source of truth (`docs/decisions.md`).
- `src/page/styles/builder.css`, `src/page/styles/ideas.css`, `src/page/styles/motion.css`, `src/page/styles/intro.css`,
  `src/page/intro/` and the walls in `src/page/wall/` (public domain, its `LICENSES`).
- `src/page/fonts/`: Instrument Sans, Bricolage Grotesque, JetBrains Mono and Caveat (SIL OFL 1.1).
- `src/page/security/recovery-words/`: BIP-39's English list and its licence (MIT), the same list as
  `../yourcanvas-supervisor/src/recovery-words/`.
- `test/fixtures/widgets/`: the gallery's widget files at `ad999ad` (27 November 2026), as they are.
