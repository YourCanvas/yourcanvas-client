<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/your-canvas-dark.png">
    <img src="docs/images/your-canvas-light.png" alt="Your Canvas" width="230">
  </picture><br>
  Client
</h1>

<p align="center">
  <a href="https://yourcanvas.ai/download/"><img src="https://img.shields.io/badge/beta-FFD84A" alt="Download the beta"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-AGPL--3.0--or--later-5E5A52" alt="AGPL-3.0-or-later"></a>
  <img src="https://img.shields.io/badge/Node-26%2B-2A7146" alt="Node 26 or later">
</p>

<p align="center"><b>One canvas on your computer, in your browser and on your phone.</b></p>

<p align="center">
  <a href="https://yourcanvas.ai/download/">Get the app</a> · <a href="#try-the-demo">Try the demo</a> · <a href="docs/architecture.md">Architecture</a> · <a href="https://github.com/YourCanvas/yourcanvas#source-code">All repositories</a>
</p>

<p align="center">
  <img src="docs/images/devices.png" alt="Desktop and phone examples in Tinted with the morning agenda, the next train to Amersfoort and a rain forecast" width="100%">
</p>

The client shows your widgets, conversations, approvals and settings. The browser, Electron desktop app and Capacitor phone app share one interface. Each device pairs with the [supervisor](https://github.com/YourCanvas/yourcanvas-supervisor) using its own key.

Away from home, you can [use your own VPN](https://github.com/YourCanvas/yourcanvas/blob/main/docs/install.md#use-your-own-vpn) today. **Connect** is coming soon as a paid option for anyone who’d like us to handle the connection.

## Try the demo

With Node 26 or later and pnpm 12, run these commands from this checkout.

```sh
pnpm install --frozen-lockfile
pnpm demo
```

The demo opens in **Tinted** unless you’ve chosen another look. Try **Discover** or resize the window to see the phone layout. It uses sample data and a small set of widgets, so you need no home or AI account.

## Build the app

| Target | Start here |
| --- | --- |
| Browser | `pnpm build` writes the web app to `dist/` for the supervisor to serve. |
| Desktop | `pnpm desktop` starts Electron. Pair with a [development home](https://github.com/YourCanvas/yourcanvas-supervisor#run-a-home-from-source). |
| Phone | Follow the [iOS and Android guide](phone/README.md). Store releases are pending. |

On Apple Silicon, install the Xcode Command Line Tools. Use `pnpm desktop:pack --adhoc` for a local Mac build.

<details>
<summary>Run the web client without Electron</summary>

After `pnpm build`, pair with a separate development home and start the client. Keep your pairing link private.

```sh
node src/program/main.ts pair '<pairing link>'
node src/program/main.ts start
```

</details>

## Test

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm exec playwright-core install chromium webkit
pnpm test:browser:full
```

Use `pnpm test:browser` for interactions or `pnpm test:browser:visual` for layouts and contrast. `pnpm test:heavy` needs the supervisor checkout next to this one.

[Supported platforms](https://github.com/YourCanvas/yourcanvas/blob/main/docs/install.md) · [Client API](https://github.com/YourCanvas/yourcanvas-supervisor/blob/main/docs/front-door.md) · [Glossary](GLOSSARY.md)

---

[Contributing](CONTRIBUTING.md) · [Report a security issue privately](SECURITY.md) · [AGPL-3.0-or-later](LICENSE)

[App store permission](LICENSE-APP-STORE) · [Extension permission](LICENSE-EXTENSIONS) · [Third-party notices](NOTICE)
