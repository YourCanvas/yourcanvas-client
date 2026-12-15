# What is decided

Every decision of the owner and every alternative turned down, one line each, with who decided and when. "The
coordinator" decided for the owner. Reopening one is the owner's call.

## The product

- One web UI, the way T3 Code works: in any browser served by the supervisor, or through the client program on the
  person's computer (owner, 22 November 2026).
- The client is built in its own repo; the supervisor serves its built files (owner, 22 November 2026).
- The library is kept apart from the screens and free of Node-only code (owner, 22 and 23 November 2026).
- React and Vite with plain CSS; no Tailwind (owner, 22 November 2026).
- One web UI in thin shells (Electron around the client program, Capacitor on phones): wrap, never rewrite (owner,
  23 November 2026).
- The phone app is the web client: every screen works the same in a phone's browser; a native plugin is welcome where it
  clearly beats the web (QR scanner, haptics, share sheet, push) (owner, 30 November and 7 December 2026).
- Licence AGPL-3.0-or-later with the app-store and extensions permissions, `NOTICE` and the DCO, as the four AGPL repos
  (owner, 24 November 2026).
- One format, one way: no code for an old shape; kept device data is read forward only (owner, 28 November 2026).
- The browser floor is Safari and iOS 17.4, Chrome 137 and Firefox 129 (`build.target`); an older browser is told so
  on the pairing step and does not pair (owner, 7 December 2026). WebKit is in the browser tests, as the iPhone's way in.
- English and Dutch; the default is the system's language, the choice kept on the device (owner, 23 November 2026).
- The person's time zone is the home's, one per home: the first device sets it from its own, Settings › General › You
  changes it (under Language), and a device in another zone says so there, quietly; times on a widget stay in the
  device's zone (coordinator, 10 December 2026).
- The name is written Your Canvas, two words, in every word a person reads, the app's own name and the phone's under
  its icon included; identifiers, addresses, bundle ids and the legal files keep YourCanvas or yourcanvas (owner,
  7 December 2026; it was YourCanvas from 30 November 2026). A tile is a "widget" and Ideas is "Discover" in every word
  a person reads, while the code keeps `tile` and `ideas` (owner, 26 and 30 November 2026).
- The wordmark beside the mark follows the name: "Your" and a bold "Canvas", with a space (owner, 7 December 2026; it
  was "your" and a bold "canvas" as one word).
- What a person reads calls the engines with their supervisor "your home" / "thuis", no longer "home server" /
  "thuisserver"; code and docs may keep the old words (owner, 6 December 2026).
- The screens follow the designer's prototypes, kept outside this repo (owner, 5 December 2026).

## Walls

- Only a person's paired device approves an action, by its own signature over exactly the fields it showed (owner,
  22 November 2026).
- Trusted surfaces (approving, pairing, signing in, consent to flows, passwords, keys, encryption, the lock) are always
  solid, above the shell, the same in every look, and nothing else looks like them (owner, 22 and 24 November 2026).
- The client keeps no copy of the engines' lists or canvases: it shows what it read from the front door (owner, 22 and
  23 November 2026).
- A password, recovery phrase or key lives only in the asking surface's state and its one request body, never in the
  address, storage, a log or an error; the browser neither fills nor keeps it (coordinator, 25 November 2026).
- Nothing an assistant writes is markup or a control (coordinator, 26 November 2026).
- The client bundles its own sign-in view; only the view's socket comes from the engine (coordinator, 28 November 2026).
- The program's page gets in by a session secret, not by being on loopback (coordinator, 22 and 28 November 2026).
- Other programs of the same user are outside the desktop app's threat model for the session secret, an owner-only
  file (coordinator, 6 December 2026). The approval screens are not: the packed app carries its screens in the checked
  `app.asar` and drops Chromium's remote-debugging switches; from the checkout they stay, for development and the tests
  (owner, 8 December 2026).

## The desktop app

- While not paired, the desktop app asks the supervisor on this computer for a pairing link; without one the page asks
  for a link (owner, 23 November 2026). On a computer it cannot set up as the home, the pairing step says why (Windows,
  Linux, an Intel Mac, macOS before 26, too little room) and the way on (owner, 7 December 2026).
- On Windows 11 (22H2 or newer, x64, 8 GB) the app sets up a home in a Linux of its own (WSL), the Linux home unchanged
  inside (owner, 9 December 2026). One administrator prompt makes the front door's firewall rule for every network
  profile and the task that starts the home at start-up, at sign-in and on a timer, with nobody signed in too.
  Uninstalling the app asks once, default No, whether the home goes too; a silent uninstall keeps it (owner,
  9 December 2026).
- The Windows home task runs as the same limited user every minute and reports private IPv4 addresses to the
  local supervisor so VPN routes can stay reachable after the desktop quits. The app updates the old ten-minute
  task without requesting administrator rights (coordinator, 15 December 2026).
- A home removed with its data kept keeps this device paired, so the device keeps its key: set up again over that data,
  the app takes the same pairing and asks no new one. A home kept over a reinstall of the Windows app gets its task
  and firewall rule again at the app's start, with the one administrator prompt (coordinator, for the owner,
  10 December 2026).
- A restart the person asks for first lets running tasks end, at most 5 minutes: Settings says "Waiting for N tasks to
  finish" with "Restart now" (owner, 10 December 2026).
- Closing the window keeps the app running with an icon in the menu bar; the Dock icon goes unless kept (owner,
  23 November 2026).
- The app starts at login by default where the system offers it, and then opens no window (owner, 23 November 2026).
  Settings › General has the switch wherever the app offers it, also on a computer that is not the home; on Linux the
  AppImage writes an XDG autostart entry (owner, 7 December 2026). On Windows the app runs under its
  installer's id (`ai.yourcanvas.client`), which its notices need; the login item is named by it too, so a 0.0.x
  install keeps its older entry `electron.app.Your Canvas` until removed by hand (no 0.0.x compatibility).
- On Linux the AppImage puts itself in the applications menu at each start, with an entry under the person's own
  folders that takes `yourcanvas://` links; it names the AppImage's path, which an update keeps (owner,
  7 December 2026).
- The Mac app is signed with the owner's Developer ID by this repo's own script, never by electron-builder, and
  notarized only by the landing repo's release workflow; Windows is unsigned today; Linux stays unsigned, as there is no
  common mechanism and the signed release list and SHA256SUMS cover it (owner, 23 and 25 November 2026).
- The device key is sealed by the system's store on every platform; only a Linux without a keyring and the command line
  keep it in the clear (owner, 29 November 2026).
- A key kept in the clear where a store now seals is not converted: the device forgets it and pairs again, and says why
  (owner, 29 November 2026).
- The desktop window has no system title bar: the system's buttons stand in a band over the page (owner,
  1 December 2026).
- A Mac update checks the installed and staged apps and accepts a different signing team only with a separate,
  time-limited approval for this app and direction. Refused Keychain access leaves encrypted files intact. The
  person can retry or explicitly forget this pairing (owner and coordinator, 15 December 2026).
- The app updates itself from its signed list, not Squirrel; the website first, GitHub's release as fallback; it takes
  a newer release than the one offered (owner, 30 November and 3 December 2026).
- The app looks for a new release every hour, not every six (vote, 9 December 2026).
- The desktop app is named Your Canvas (`Your Canvas.app`, `Your Canvas.exe`, the menus, the installers' names); its
  internal name stays yourcanvas, so its key in the system's store keeps its name and nobody pairs again; release file
  names stay lowercase (owner, 7 December 2026, from 0.0.34; 0.0.33's update took the renamed app).
- A failed update says why in one plain line by its code, never the program's English sentence; otherwise it points to
  the download on yourcanvas.ai (owner, 3 December 2026).
- The app's update moves the home on this computer first and swaps the app only once that home runs the new release;
  when the home's move stops, nothing is swapped (owner, 6 December 2026). The home moves by its own commands
  (`update --fetch-only --version`, then that release's `switch`), on a Mac as on Linux (owner, 8 December 2026).
- Updating looks like the owner's variant E: a button at the bottom left, its card above it, the last minute under a
  cover; the work happens in the background until the person finishes it; "Later" keeps the button quiet (owner,
  6 December 2026).
- Every home updates itself, asked from any device, a phone's browser too, a Mac's home as a Linux one (owner,
  8 December 2026; it replaces "a Mac home's update is asked of the app on that Mac"). An urgent release has no "Later",
  and the app takes it by itself, never the release a going back set aside. Going back to the release before is a row in
  Settings › Home & devices and in the menu bar, asked once more (owner, 8 December 2026).
- Windows and Linux update the app the same way, checked against the signed list, not Authenticode: the new installer
  or AppImage replaces the old one and starts the new app. An app run unpacked or from a folder it cannot write to
  offers the download instead. Both apps carry their release's signed list in their resources
  (owner, 8 December 2026).
- On Linux a .deb for Ubuntu and Debian comes beside the AppImage, from the same build: the app under /opt with the
  package's own menu entry, the sandbox helper SUID root and an AppArmor profile that allows the app user namespaces, so
  the renderers run sandboxed on Ubuntu 24.04, where the AppImage cannot be. No /usr/bin link: `yourcanvas` on the PATH
  is the home's command. The app run from /opt writes its autostart entry for the program there. A .deb does not
  replace itself: its update card offers the new .deb to download, and the new app brings the home on this computer to
  its release at its next start. No apt repository yet (owner, 8 December 2026).
- The Mac app carries no runtime: the app on a Mac or Linux sets a home up from the home's package of its own release
  (`yourcanvas-server-<v>-<mac|linux>-<arch>.tar.xz`), checked against that release's whole signed list, and brings an
  older home to its own release the same way. On Linux the job's /dev/kvm comes from one system prompt (pkexec:
  `gpasswd` and `setfacl`), or a restart of the computer. The home is restarted and its log read from any device in
  Settings › Home & devices; `yourcanvas` is on the person's PATH, without a home it says so (owner, 8 December 2026).
  One bridge release instead of a download (owner, 8 December 2026, replacing "download once"): the Mac app of 0.0.41
  carries its home package inside as well, where a 0.0.40 app looks for it, so a 0.0.40 Mac updates itself and its home
  with no manual download. The release workflow does that for 0.0.41 only (`macRuntimeInApp` in
  `../yourcanvas-landing/release.json`); 0.0.42 drops the runtime from the app again. This app never reads a runtime inside itself: it sets
  up and updates its home through the home's package and the home's own commands.

## The phone app

- Route A: the bundled page talks to the front door itself, pinned by the webview's TLS check (coordinator,
  30 November 2026).
- `trust=ca` on Android trusts the system's authorities, not ones a person added, except in a debug build (coordinator,
  30 November 2026).
- The page runs edge to edge, kept clear by the safe areas (owner, 30 November 2026).
- The keyboard: `@capacitor/keyboard`; the screen resizes, except under the assistant's sheet, where the keyboard
  slides over and the sheet's foot lifts (owner, 1 December 2026).
- Every field on a touch screen has 16px text, never by disabling zoom (owner, 1 December 2026).
- The icon is the desktop's mark; the name under it is Your Canvas (owner, 30 November and 7 December 2026).
- On a touch screen the sign-in window has Keyboard, which opens the phone's keyboard for the page, and Paste, which
  sends the clipboard or else offers a field for the phone's own Paste (owner, 9 December 2026).
- A file is saved through the share sheet: written to the app's cache with `@capacitor/filesystem`, shared with
  `@capacitor/share` (owner, 9 December 2026).

## Pairing, devices and the home

- Pairing is a step of the introduction after the welcome and a trusted surface; a pairing link pairs at once (owner,
  23 November 2026), except in a browser on a phone, which first says in plain words what the browser's warning meant
  and shows the fingerprint to compare, and pairs on Connect (owner, 7 December 2026).
- Only the home's own refusal, over its pinned certificate, unpairs a device; another certificate at the home's address
  is out of reach and forgets nothing (owner, 7 December 2026). A home out of reach offers "Pair with another home"
  behind a trusted confirmation that this device forgets it, then the pairing step (coordinator, 8 December 2026).
- Pairing, the device list, Add a device and revoking are the supervisor's; pairing always takes a code (owner,
  29 November 2026).
- A pairing link pins a certificate, or says `trust=ca` with a host name (owner, 29 November 2026).
- One pairing can reach the same home on the local network or the person's VPN, including Tailscale and NetBird
  (owner, 15 December 2026). Home addresses under Home & devices shows which address is in use, which the app has
  saved and which this device can reach. Address changes need the desktop app on the home computer or its local
  command. Add a device puts one chosen address in the code and link. After pairing, phone and desktop apps learn
  the rest from the authenticated home. A browser keeps the origin it paired with. Connect remains optional.
- One "Forget device" per device row: it revokes the device and its remembered password, after a trusted confirmation
  (owner, 25 November 2026).
- The device note tells one change at a time on a trusted note until answered: a device paired after this one, one
  revoked or gone, keys changed (owner, 29 November 2026).
- After a key the system refused, the pairing step says why only until the app quits, on purpose (coordinator,
  6 December 2026).
- Back to the welcome after a first canvas, then "Connect to your home", goes on by the kept draft; a rare path
  with no harm, left as it is (coordinator, 6 December 2026).
- A quiet mark in the menu only while this device is on Connect (owner, 30 November 2026).

## Notices

- A waiting approval is told in the page, as a browser notification and as a system notice from the client program,
  also with no tab open (owner, 22 November 2026). The desktop app posts its notices through the system on macOS,
  Windows and Linux alike (owner, 7 December 2026).
- Notices are off until the person switches them on; the system asks then, never at load; a notice names the kind and
  the account, never what would be sent (coordinator, 22 November 2026).
- In the phone app a notice is the phone's own, through `@capacitor/local-notifications`; a phone's browser shows it
  through a service worker. Both only while the app or page runs: push comes later (owner, 9 December 2026).

## The introduction

- The order: Welcome, the name, your first canvas, pairing (only when not paired), connect your AI (owner, 29 November
  2026); "Encrypt your sign-ins?" left the introduction and is in Settings › Security only (owner, 7 December 2026).
- "What should I call you?": one name per home; the day greets with it (owner, 29 November 2026).
- The AI a person signs in with becomes the default when the home has none; "Start without AI" sets none; a home that
  has a default keeps it (owner, 25 November 2026).
- Ways in: one glass list, ChatGPT ("A free account works"), Claude ("Needs Claude Pro or higher"), OpenCode ("Free to
  start, or use your own key"), no badges; "Start without AI" a link under it with its reason beside it; one quiet line
  under the trust line points to Settings › Assistant › Advanced for a local model or another address; "Connect
  another AI" offers the rest (owner, 7 December 2026, replacing the blocks of 25 November and 2 December 2026).
- The sign-in step's three steps stand on the wall as the designer drew them; the provider's page is a still picture
  (owner, 24 November 2026).
- The wizard's solid cards turn light in a light look; the wall stays (owner, 29 November 2026).
- The start screen is one calm wall, no words or spinner; after three seconds one line "Connecting to your home…"
  (owner, 30 November 2026).
- The first canvas's answers reach the home: what it is for and an own photo as its wall with the canvas, where the
  person wakes up beside the name. The device keeps them only until the home made the canvas, then only that it was
  made. The city's field shows the sample as its placeholder, so an untouched field keeps no city. The city fills in
  Discover's question for a place; what the canvas is for orders the assistant's suggestions and Discover's groups
  (owner, 8 December 2026).
- The first canvas gets its first widgets from the city and what it is for, by fixed rules, no AI, unless the person
  chose "Start with an empty canvas" (owner, 9 December 2026): the weather where they wake up when the city is found,
  and the news, BBC News or NOS for personal, BBC Business or NOS Economie for business only, by the app's language.
  They are added after the canvas shows, as Discover adds them; one that cannot be added is left out without a word
  (coordinator, 10 December 2026).

## The shell and the canvas

- A canvas is saved as a file from its own menu ("Save as a file": a download, or a phone's share sheet) and comes in
  from the New canvas form ("Or import a canvas from a file"); the home checks and binds it. A widget that never read
  here and has no account of its source says "Needs <source>"; one switched off before it ever read says "Switched off"
  with Switch on (owner, 8 December 2026).
- Canvases and widgets belong to the assistant engine; a widget can stand on several canvases with its place, size and
  look per placement (owner, 23 November 2026).
- The canvas is the start screen; Discover, the Library, Sources, Approvals, Settings and "Where does this come from?"
  are sheets over it, the dock's panel is not; closing a sheet goes back to where it was opened (owner, 23, 24 and
  26 November 2026).
- The home is a part of Settings, no screen of its own (owner, 4 December 2026).
- A free grid of 16 columns, 12 on a medium window, 8 on a phone; the client never finds a free spot itself (owner,
  26 November 2026).
- Arranging: the pencil, a dot on every cell corner, a cross and the arc on every widget, a bar with Add widget, Remove
  all and Done; nothing scales (owner, 26 November 2026).
- Taking a widget off asks nothing (Undo covers it); Remove all asks first (owner, 26 November 2026).
- A widget has no ••• button: its menu opens by right-click, a held finger, or a click while arranging; the keyboard
  keeps a button that shows only while focused (owner, 6 December 2026).
- "Ask your assistant" is first in every widget's menu; the widget goes into the field as a chip with a small picture,
  up to five; the home draws the picture the assistant gets, never the device (owner, 6 December 2026).
- A widget's menu: what it reads first, then how it looks and where it stands, then Take off; its look as one row, its
  size with the present one at the item's end (owner, 6 December 2026).
- Small menus: items of 34px with a mouse, 44px under a finger (owner, 6 December 2026).
- The menu at the top or on the left is the person's choice per device; Approvals stays with its count on every width
  (owner, 23 and 26 November 2026).
- The home's line at the bottom left shows only while something is wrong or needs you, and then leaves no room behind
  (owner, 4 December 2026).
- The day is a text widget, placed, moved and taken off as any widget (owner, 4 December 2026).
- Motion: only transform and opacity move, and no blur moves; the tour's light changes its width and height on purpose,
  as a scale would scale its ring and the dim around it; with reduced motion the shell stays still (owner, 1 and
  2 December 2026; 6 December 2026).

## Widgets

- A widget is never empty: its last good result, how old it is and what is wrong (owner, 23 November 2026).
- Trouble is a layer over the widget with a sign, one sentence and one button (owner, 26 November 2026).
- When the default assistant's sign-in ended, a whole-screen note once per ending leads to Settings › Assistant;
  widgets without AI keep refreshing (owner, 26 November 2026).
- Every widget is drawn by the protocol's renderer, no drawing of the client's own; how old shows while refreshing,
  within a quarter of an hour (owner, 1 and 5 December 2026), and once its data is stale: older than twice its task's
  own interval, a task without a schedule after a day (owner, 8 December 2026).
- The widgets follow the look the person chose (owner, 5 December 2026).
- A widget opened is the big sheet over the canvas; an item is read only when the person taps it (opening a mail marks
  it read on the site) (owner and coordinator, 5 December 2026).
- A widget opened whose list reads further ends in one bordered row, "Show 50 more", that keeps its place and never
  reads by itself while scrolling (owner, 6 December 2026).
- Customise changes a widget only with the commands there are; a part turned off stays in its tree, so it can come back
  (coordinator, for the owner, 5 December 2026).
- Time between reads is the engine's one second; a person may set an account's own under Sources (owner,
  9 December 2026).
- "Where does this come from?" reads everything from the engines; a source's credit shows there and on the source's
  page, not on a widget (owner, 23 and 26 November 2026).
- Your own widget may have a button or an approval; the gallery's stay read-only (owner, 30 November 2026).

## Discover and the Library

- Discover shows what the engine's check derives, never what the gallery's list says about itself; the last good list stays
  usable offline (owner and coordinator, 26 November 2026).
- Discover is ready at home (owner, 8 December 2026; replaces 0.0.30's "kept for the session, nothing kept across
  restarts"): the home keeps the list and checks every widget itself, across restarts. The client reads the list and
  `gallery.checks` at unlock and the checks again on each `gallery checked`, so Discover opens on them; on open it reads
  only the list again (owner, 8 December 2026). A card draws its example only near the screen or when focus enters it;
  those in view come in the first frame. Switching kinds keeps the shelf as it is, nothing rises again (owner,
  8 December 2026).
- Adding a widget brings its sources in order; stopping half-way keeps what is done and says so (owner and coordinator,
  26 November 2026).
- An address a widget asks for is shown and approved, with how often it is read, before anything is sent (owner,
  23 November 2026).
- Adding a widget never switches a read on; a read that is off stops the add (coordinator, 28 November 2026).
- Discover filters No sign-in, By Your Canvas and By makers, orders by Most liked or Newest; Made by Your Canvas (on a
  card "Made by YC") and Reviewed by Your Canvas are two marks; a heart tapped does not move its card (owner, 30 November and 1 December 2026).
- A heart with its count, and Report this widget with four reasons; signed out, the account window opens and the like or
  report goes through once signed in (owner, 27 and 29 November 2026).
- A gallery link (`yourcanvas://gallery/<widget id>`, from the website's Discover) opens that widget's page in Discover
  once the app is paired and unlocked; nothing is added until the person presses Add. An id not in the list shows
  Discover with a short note (coordinator with the owner, 9 December 2026).
- The Library is Discover's other side; a widget on no canvas does not refresh; throwing away is from there, asked first
  (owner, 26 and 27 November 2026).

## The assistant

- One assistant with one list of conversations in the dock on every screen: no Build side, mode or switch (owner, 4 and
  5 December 2026).
- The panel's head names the model and effort, never the harness; Larger takes two thirds of the window and is kept on
  the device (owner, 26 November and 5 December 2026); with neither chosen it says only "Your assistant", not "Auto"
  (owner, 7 December 2026).
- In the small panel a conversation's row has ‹ to all your conversations, + for a new one and a bin that asks first,
  no ⋯ menu and no delete on hover; on a phone the sheet's way back to the canvas is a chevron down (owner, 7 December
  2026; it was variant C's ‹ and ⋯, 1 December 2026).
- The start screen: an invitation, suggestions for a widget, source proposals and at most three conversations (owner, 1
  and 5 December 2026).
- A question is a card with numbered choices, the recommended first, answered by your next message (owner,
  26 November 2026); a message sent at or after the question appeared is its answer, also while that turn still runs,
  one typed before it appeared is not (owner, 8 December 2026).
- Busy shows the seconds and the engine's steps as one line at the start of the answer (owner, 26 November 2026).
- Approving inside the conversation uses the same approval card as Approvals (owner, 26 November 2026).
- A proposed widget is tried in the conversation before Add; Save to library needs no try (owner, 26 and 27 November
  2026).
- An assistant's proposal to add a source is a card whose facts come from the client's own catalogue (owner and
  coordinator, 26 November 2026).
- A conversation goes on after a sign-in it waited for, with one fixed message, once per sign-in (owner,
  4 December 2026).
- Consent to a task's flows is a trusted surface, one sentence per flow, sent exactly as shown; changed flows are asked
  anew (owner, 23 November 2026).
- A turn the engine starts after an approved action settled (`continues`) is the assistant's: its words are never shown
  as the person's and never answer a question (6 December 2026).
- While it answers, Enter and Send send, with Stop beside Send: the message waits as one row above the field with Take
  back, which puts its words and widgets back in the field; Stop leaves it to go next (owner, 7 December 2026).

## Sources and Approvals

- Sources and Approvals are sheets over the canvas (owner, 26 November 2026).
- Sources: yours in two groups (signed in, open), a row per account with one state and one button; Needs you; All
  sources; categories (owner, 26 and 29 November 2026).
- A source's page says what it reads, what goes where, whether it signs in and its credit; the engine names the account
  (owner, 26 and 28 November 2026).
- A catalogue card shows only what needs you: an open source no mark; "You sign in" a soft pill with a key; a signed-in
  account "Signed in" in place of Added; an added source that needs you a "Sign in" or "Sign in again" button that
  starts the sign-in. "Made by Your Canvas" is "Made by YC" in the card's corner (Dutch "Gemaakt door YC"), after the title on
  a source's page, right of the name on Discover's cards; the whole words are its name and tooltip (owner,
  7 December 2026). A source for more than one country says how many on its card ("16 countries"), the list
  in the tag's tooltip and in full on its page; one country keeps its name (owner, 8 December 2026). Every card
  says what its source is for (its about, at most two lines) in place of its reads, and has a quiet "Via …" tag, how
  the source reads, as an MCP server's "Via MCP"; a source's page shows its about under its name and the tag under
  that; an added source without an account has its about as its line (owner, 9 December 2026).
- An account's page: Test moves a read's chip, never its switch (owner, 28 November 2026). Reads your assistant wrote
  are gone, with the builder's token (owner, 7 December 2026).
- An action's row is a read's: its last status, Test, Ask first or Without asking, and its switch; the one switch for
  all of an X or Reddit account's actions is gone. Without asking is a grant this device signs (the program checks its
  fields against the engine before it signs), and an action that sends something to someone else says in one line,
  while it runs without asking, that what the assistant read can reach others through it. An action's Test really
  happens: its input, a plain line that it does, then the approval card for exactly what it sends; closed before
  approving, it is declined. No Test all for actions (owner, 7 December 2026).
- Test all runs in the engine, closing the sheet does not stop it; no results panel (owner, 4 December 2026).
- A fixed run's result shows plain rows, never raw JSON, without ids or links (owner and coordinator, 22 and
  23 November 2026).
- A site's password is saved, replaced or removed only on its account's page, never shown and never offered after a
  sign-in (owner, 25 and 29 November 2026).
- An account's sign-in is the connection engine's kept session state (owner, 24 November 2026).
- The site sign-in is a modal window of the app with its own bar, the page's host and a lock; closing cancels it
  (owner, 24 November 2026).
- The client reads the connection engine's listings in the person's language (owner and coordinator,
  26 November 2026).
- A widget whose source was removed offers a signed-in account of a source with its reads in its place (task.reconnect),
  one tap for one account named in the layer, else a small menu; the engine decides (owner, 7 December 2026).
- Approvals: only an action gets the trusted signing surface; the count in the menu is the sheet's (owner, 22 and
  26 November 2026).
- A source someone shared is imported from one button under All sources, by a file or an https address: the dialog
  shows "Not reviewed by Your Canvas", where it signs in, every address it can reach and what it reads and does before
  anything is added. The mark stands where a gallery source says who made it (a row in Yours, its page, the account's
  page), never on an approval. Its action goes on Without asking only after one more dialog with the action's own words
  and its addresses (owner, 8 December 2026).

## Settings

- Settings is a smaller sheet with eight parts in three labelled groups, App (General, Appearance), Assistant (Assistant,
  Instructions & Memory, Tasks) and Home & account (Home & devices, Security, Account with Connect), rows of 44px;
  Sources and Approvals keep the large sheet (owner, 6 and 9 December 2026). The count of suggestions waiting sits on
  Instructions & Memory's icon, so the list keeps its width (owner, 9 December 2026).
- The look of the surfaces is the person's: Dark, Paper, Glass, Tinted, and "Follow my computer" by default; WCAG AA in
  every look over every wall (owner, 24 and 29 November 2026).
- The demo and README images start in Tinted with the wall’s colours. The app still follows the computer by default.
  A saved choice wins in both (owner, 15 December 2026).
- How long an action waits is one of 5, 15, 30 minutes, 1, 2 or 6 hours (owner, 28 November 2026).
- A row has a line under its name only for a state, a consequence, a promise or a cost; no tooltip carries meaning, as a
  phone has none (owner, 24 November and 6 December 2026).
- Account: the Your Canvas account by a code you approve on the account site; only an https site is linked (owner,
  27 November 2026).

## The assistant's settings

- One default assistant names a harness; each harness has its own card with its model, effort and sign-in; changing the
  default asks first when tasks or conversations follow it (owner, 24 November 2026).
- "When it cannot run": Wait and tell me (default) or Switch; no switch by hand (owner, 24 and 25 November 2026).
- Without a default, one calm sentence leads to Settings › Assistant (owner, 25 November 2026).
- OpenCode's card: OpenRouter or OpenCode Go, one key at a time, or Sign in for Go; the model is typed with suggestions;
  without a model it cannot be the default (owner, 25 November and 2 December 2026). Without a key it runs on OpenCode's
  own free models, the first preselected in the introduction; removing the key goes back to them; a free model (also
  OpenRouter's `:free`) has one line that its provider may keep what it reads (owner, 7 December 2026).
- No AI costs anywhere in the app: they cannot be shown reliably. No screen says what using the assistant costs or
  advises a spending limit; whether a task uses AI stays. A service's own price on a gallery MCP server (\`costs\`) is
  not an AI cost and stays. Each AI run's token use is kept for diagnosis only, in the home's log and so in Export
  diagnosis, never on a screen (owner, 9 December 2026).
- A task may pin its own harness with its model and effort, under its own advanced part (owner, 24 November 2026).
- Settings › Assistant › Advanced, tucked away as the last row of the part: per harness that takes them, its own model
  address with an optional key (which replaces its sign-in) and its own settings as JSON, "Less shielded" with the
  settings that make it so, and Reset; settable from any paired device, a phone too; which addresses it takes is the
  engine's to say (owner, 7 December 2026: the first beta is for technical people, do not gatekeep).

## A person's own MCP servers

- They live under Settings › Assistant, not in Sources and with no part of their own (owner, 6 December 2026).
- "Not reviewed by Your Canvas" stands only in Settings, never on an approval, in a conversation or on the canvas
  (owner, 6 December 2026).
- A server's tools stand in two groups by what the server says of them, a help and never a judgement; each tool has its
  own switch and Ask first or Without asking; a new or changed tool is off (owner, 6 December 2026).
- An approval of a call names the server by its fixed name at its signed host ("Linear, on mcp.linear.app"), never
  `mcp:<id>`, and the tool by its title with its raw name under it (owner, 7 December 2026; replaces "its
  name alone" of 6 December 2026); "Not reviewed by Your Canvas" stays out of approvals (owner, 7 December 2026).
- Before the button that opens a provider's page stand what it will ask to allow (its scopes) and, where the provider
  lets only a hand-registered app sign in, fields for your own client id and secret with the return address to make it
  with; your own app given for one server is used for a second server of that provider only once you tick that it may
  (owner, 7 December 2026).
- At "Before it runs" of a tool that does not say it only reads, one sentence: what your assistant read, it can pass to
  this tool (owner, 7 December 2026).
- An MCP server the gallery lists looks like an official source: its card has "Made by YC" top right and a quiet "Via
  MCP" tag at the bottom left, and opens its own page in Sources (what it connects, who runs it, how you sign in, that
  its tools are not reviewed) with Add, and once added Open in Settings. Its Add screen has a calm "Listed by Your
  Canvas" line instead of the warning, and its server page says who runs it and "Tools not reviewed"; a server added by
  hand keeps the warning (owner, 9 December 2026).

## Instructions and memory

- Settings › Instructions & Memory holds, top down, the suggestions still waiting in any conversation (only while there
  are any, on the chat's own trusted card), the person's instructions, two rows of switches for which tasks read them
  and the memory, and the facts with pin, edit and forget, then Add, Export and Clear all (owner, 9 December 2026).
- Under each fact, where it is used and who saved it, as "In any chat or task" or "When using Gmail
  (anna@example.com)", then "You added this", "Your assistant remembered this" or "You accepted this"; on the memory
  card one sentence above the fact says the same. An account is always its source with the account (owner and
  coordinator, 9 December 2026).
- "Remember that" in a turn that read nothing from outside shows one line under the answer with Undo; every other
  change comes on a trusted card, and only Accept applies it; an out-of-date card only offers Dismiss (owner,
  9 December 2026).
- A task that uses AI has Default, On and Off for each on its page; its proposal's card says what it reads in one line,
  only when that differs from the default (owner, 9 December 2026).

## Security

- "Encrypt your sign-ins" is in Settings › Security and says plainly what stays unencrypted (owner, 25 and
  28 November 2026).
- No rules for the password, only that it is not empty; the recovery phrase is shown once and checked before anything
  is sent (owner and coordinator, 25 November 2026).
- The locked surface is a modal over the whole window, solid (owner, 29 November 2026).
- "Remember on this device": only the client program holds the secret, sealed by the system's store, offered where the
  system has a store: the keychain, Windows' own lock (DPAPI) and the Linux keyring, one rule for the three desktops; on
  Windows and Linux the page says that other programs of the same person can still reach it (owner, 7 December 2026;
  it was the keychain only, owner and coordinator, 25 November 2026).
- Sending fails closed (owner, 9 December 2026): an approval says nothing is sent only for an action of a source the
  gallery reviewed that leaves `sendsOut` out, as the gallery's check names every action that sends. An imported or
  assistant-written source's action, a connected service's tool, or one not listed asks as one that may reach
  others. The import card shows the source's WebSocket hosts, that its actions may reach others, and a warning in the
  app's own words when no gallery source signs in at its sign-in site; the site itself stays outside the warning.

## The log

- Equal lines are one row with a count; every row is in the chosen language (owner, 26 November 2026).

## Codes and words

- Dutch quotes are “…”, as English ones, not „…” (owner, 7 December 2026).
- A coded refusal's or a run outcome's `detail` is never shown, and nothing matches on sentences (coordinator,
  29 November 2026). The one exception is Settings › Assistant › Advanced: for a `settings invalid` refusal it shows
  the settings checker's own reason, never a raw JSON error (owner, 8 December 2026).

## Build and test

- The stand-ins answer only what the protocol's contracts allow; the supervisor's own routes stay unchecked
  (coordinator, 3 December 2026).
- The client's tokens are the source of truth for the app's look and the website follows the app (owner, 7 December
  2026); `src/page/security/recovery-words/` stays the supervisor's list (coordinator, 23 and 25 November 2026).
- A value a person picks for a gallery widget is a setting they change later in Customise, a place included; a
  question asked once only picks a source's connection (coordinator, 10 December 2026). A widget withdrawn from the
  gallery is said on its tile with the team's reason and Remove, and keeps running; it is not switched off
  (coordinator, 10 December 2026). A newer version of a gallery widget is offered, never taken
  on its own: the widget is the person's own copy.
