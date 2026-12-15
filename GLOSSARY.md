# Client

The web UI a person uses, and the client program that can serve it.

## Language

**Client**:
The web UI a person uses, served either by the supervisor at `/` or by the client program.
_Avoid_: app, frontend, UI (as a name for the whole)

**Client program**:
The program on the person's computer that serves the client on its own loopback address, keeps the device key itself
and reaches a supervisor on the same or another host.
_Avoid_: local server, helper

**Home**:
The engines with their supervisor on one machine, where the person's canvases, sources and sign-ins live. What a person
reads calls it "your home", in Dutch "Your Canvas thuis" or "thuis"; code and docs may still say home server.
_Avoid_: home server, server, hub (in what a person reads)

**MCP server** (a person's own):
A server of another provider at an address that the person added in Settings › Assistant, not reviewed by Your Canvas; an
account of the connection engine of its own, whose tools the assistant may use, each by its own switch.
_Avoid_: connector, integration, plugin

**App link**:
An address of the app's own, taken by the desktop or phone app: `yourcanvas://oauth/return#…`, where a sign-in at an MCP
server's provider comes back to (the return page on yourcanvas.ai opens it), and `yourcanvas://gallery/<widget id>`,
which opens that widget's page in Discover (Add to Your Canvas on the website).
_Avoid_: deep link, callback URL

**Way**:
How a device reaches its home over the home network, a private VPN or Connect. The phone and desktop apps
choose between these with one device key. A browser pairs separately at each address.
_Avoid_: route, path, channel

**Connect**:
A service for reaching your home without setting up a VPN. Available by invitation and coming soon as a paid
option. The relay forwards encrypted traffic by the name requested. The device checks the home's Connect
certificate by its chain and name and by its key.
_Avoid_: tunnel (that is the supervisor's side), proxy

**Away from home**:
The menu shows this mark while the device uses Connect. A device can also reach home over a VPN without the mark.
_Avoid_: remote, offline

**Desktop app**:
The client program in a thin Electron shell, with one window on its own loopback address; at its first start it
pairs by itself with the supervisor on the same computer, when one answers. Closing the window leaves it running,
with its menu bar icon.
_Avoid_: native client, Electron app, wrapper

**Menu bar icon**:
The desktop app's icon in the macOS menu bar, which keeps the client program running while its window is closed;
its menu opens the window, sets starting at login and keeping the Dock icon, and quits. On Windows and Linux the
same icon, in the mark's colours, sits in the tray.
_Avoid_: tray icon, status item, menulet

**Library**:
The client's lasting part: pairing, signing, the event streams, approvals, the sign-in view and the device key, with
no screen in it. The screens use it; the client program uses it.
_Avoid_: SDK, API layer, core

**Screens**:
What a person sees, built on the library and following the designer's prototypes.
_Avoid_: views (the connection engine's word for the remote browser), pages

**Introduction**:
The steps a person takes before the shell, in the real design: the welcome, their name, their first canvas, pairing
this device (only when it did not pair by itself), and connecting their AI and signing it in.
One flow on one wall, in the chosen language.
_Avoid_: onboarding, wizard, setup

**Your name**:
What the person wants to be called: one per home, kept by the assistant engine (`name.get`, `name.set`, `name changed`),
asked right after the welcome and changed in Settings › Assistant. The canvas greets with it ("Good morning, Robin.").
_Avoid_: username, display name, account name

**Shell**:
What is around the canvas and every screen, in the real design: the menu (at the top or on the left, the person's
choice), Help, the assistant's dock and the home server's line.
_Avoid_: chrome, frame, layout, top bar

**Canvas**:
A wall of tiles, the assistant engine's, the same on every device: its name, its wall (a photo or a colour), the colour
of its words and its place among the canvases. The start screen shows the one looked at last on this device; its name
at the top lists the canvases, and "+" makes a new one.
_Avoid_: dashboard, board, page, home (the home is the engines with their supervisor; its part in Settings is Home & devices)

**Tile**:
One thing a person wants to see, kept fresh by its task: a tree of building blocks (its **view**, widget format 5 and later)
resolved from the task's latest good result and drawn by the protocol's renderer on the look's tokens, with its
header (label, the source's icon, how old it is) and what is wrong. In every word a person reads it is a **widget** (Dutch "de widget", "hij"); the code, the routes, the test
ids and the engines say tile.
_Avoid_: card, panel; "tile" or "tegel" in the screens

**View**:
A widget's tree of building blocks (col, row, repeat, text with a role, badge, avatar, chart, check, button, ask…),
naming roles and tones only, never a colour or a size; the engine resolves it from the task's result and the client
draws it with `@yourcanvas/protocol/view` (widget format 5 and later). Opening a widget (`hasDetail`) shows more
of it.
_Avoid_: shape, mapping (format 4's words)

**Trouble**:
What is wrong with a tile, as a layer over it below its header: its sign, a heading, a sentence and one way to
put it right (not refreshed yet, signed out, a robot check, the site changed, waiting for your approval, the last
refresh did not finish, its source removed); the engine's problem, with a robot check told apart by its account's
session state, and a removed source by an account it reads with that the connection engine no longer lists.
_Avoid_: error card, problem band, alert

**Placement**:
Where a tile stands on one canvas: its place and size in each form of the free grid, and its look there. A tile may
stand on several canvases, each with a placement of its own.
_Avoid_: position, slot, layout item

**Free grid**:
The grid a canvas's widgets stand on, its cells growing with the window. Each of its three **forms** (the engine's
`wide`, `medium`, `narrow`) has a layout of its own per canvas, the same widgets on all three; what is in the way moves
down, a gap may stay. The engine pushes down and finds the first free spot; the client draws the same only while a drag
lasts.
_Avoid_: breakpoint layout, responsive grid; "scale" for the canvas

**Form**:
One of the free grid's three: `wide`, `medium`, `narrow`, picked by the window's width.
_Avoid_: breakpoint, size class, device type

**Look**:
How a placement draws its tile: frosted (the engine's `standard`), clear or card, in Dutch matglas, helder, kaart:
words of their own, apart from the surfaces' (Settings' part Appearance sets the surface look: Dark, Paper, Glass, Tinted).
_Avoid_: theme, style, skin; glass and paper for a tile (the code's key for card is `paper`)

**Text widget**:
A widget of the person's own words in a big line and a small one, with values in them as chips: a local value written
on this device, a value another widget on the canvas shows, or one from its own task. Every canvas comes with one, its greeting, where the day stood before 4
December 2026. Changed with Edit text.
_Avoid_: day, hero, header, title block

**Header**:
The line at the top of a tile, the shell's and not its view's: the source's icon, its label and context, else the
source's name with the account beside it only when the canvas has tiles of more than one account of that source, how
old its values are. A text widget has none.
_Avoid_: source line, attribution, badge

**More line**:
The quiet line at the foot of a list in a widget whose box cannot hold every item ("3 more"): how many of the list's items it does
not show (beyond what the view carries, or left out by `fit`), or the header's count when not even that line fits.
_Avoid_: overflow, truncated, "show more" (it is no button)

**Arrange**:
The canvas's mode, from the pencil in the menu or a widget's menu, in which a person moves and resizes widgets on the
free grid by mouse, finger or keyboard, takes one off, adds one or removes all; a bar of three buttons stands where
the assistant's button stood. With a mouse a widget is dragged without it too. A placement's look is in the widget's
menu.
_Avoid_: edit mode, layout mode, customise

**Build a tile**:
Any conversation builds one: asked for a widget, the assistant shows its steps, proposes a task with a tile, and the
person tries it and adds it to the canvas shown, with Undo.
_Avoid_: tile wizard, generator, editor, Build mode

**Source proposal**:
An assistant's proposal to add a source from the catalogue, with one sentence why (the assistant engine's
`propose_source`). It shows as a card in the conversation where it was made, and a task's on the chat's start screen;
only the card's own Add adds it, at the connection engine, and only the person's yes does.
_Avoid_: source request, suggestion, recommendation

**Try it**:
Running a proposed task once as proposed (the engine's `proposal.run`), so the person sees the real tile before adding it:
in the conversation where it was proposed.
_Avoid_: preview run, test, dry run

**Read switch**:
The person's on or off for one read or action on one account, on its row on the account's page; saved at once. A new
account has its source's reads on.
_Avoid_: permission, enabled, try-out

**Test**:
The person's run of one read or action on one account, once, now. A read's (`POST /tryouts`) shows what it read and
becomes the read's chip (Verified, Failed, Not tested yet); an action's really happens, after the approval card for
exactly what it sends. It never moves the switch.
_Avoid_: try, try-out, preview

**Ideas**:
The shelf of ready-made widgets, in the menu: the widgets of the gallery's list, each as the assistant engine's check
derives it, that each add a task and its tile to the canvas shown, without AI, bringing the sources they need. In the
screens **Discover** ("Ontdekken"), with a compass; the route (`#/ideas`) and the code keep Ideas.
_Avoid_: gallery, store, templates (as the place's name); "Ideas" or "Ideeën" in the screens

**Your library**:
Everything that is the person's: the widgets on their canvases, those saved or taken off a canvas (on no canvas, their
task off), those the assistant made, and the gallery's widgets they liked; the other side of Discover's sheet. In the
screens **Library** ("Bibliotheek"), in a sentence "your library" ("je bibliotheek"); the docs write "the Library".
Not the client's library (`src/lib/`).
_Avoid_: archive, shelf, trash, saved widgets (as its name)

**Account window**:
The window over Discover when a like or a report needs the Your Canvas account and none is signed in: what you did, why
it needs an account, and the sign-in of Settings › Account; signed in there, what you did goes through.
_Avoid_: sign-up, login popup, gate (in the screens)

**Throw away**:
Removing a widget from the Library for good, from every canvas, which takes its task along when it was that task's last
widget ("weggooien"). Taking a widget off a canvas is not throwing it away: it stays in the Library.
_Avoid_: delete, remove (as the Library's word)

**Card**:
One widget of the gallery's list on the shelf: its example, its own name and line, and one button. Added again, it makes
another widget.
_Avoid_: template (in the screens), recipe, preset

**Open (a widget)**:
The widget on the big sheet (`#/open/<tile>`): everything of its last read, and an item read at the moment it is tapped
(`tile.open`). Its menu calls it Show all.
_Avoid_: detail view (in the screens), expand

**Customise**:
The panel beside a widget that changes its size, look, parts, header and how often it reads, each drawn at once and
kept on Save. A part is a block of its tree with a name (`slot`), shown as a switch.
_Avoid_: edit (that is Edit text, for a text widget), settings

**Time between reads**:
How long the connection engine waits between two reads on one account: the source's own, or the person's (half a
second to 10 seconds, typed as a number), under that account in Sources.
_Avoid_: pacing, rate limit (in the screens)

**Actions per day**, **Time between actions**:
How often the connection engine may act on one account: the most actions in any 24 hours, and the shortest wait
between two. Each is the source's own, or the person's (no limit to 100; none to an hour), under that account in
Sources, shown for a source that has actions.
_Avoid_: pacing, rate limit (in the screens)

**Widget file**:
One widget as data only (`../yourcanvas-assistant-engine/docs/widget-file.md`): what it asks, its steps, its
tile, a made-up sample for its example, and its words per language. The gallery's list holds them whole; the client
shows only what `widget.check` derives from one as what it does.
_Avoid_: template, card (for the file)

**Gallery's list**:
The list of widgets the gallery publishes, as the supervisor keeps it (`GET /supervisor/gallery/index`): not signed;
the last good one stays when a fetch fails.
_Avoid_: index (in the screens), store

**Where does this come from?**:
A tile's own sheet, from its menu: its task's steps in plain words, its schedule, its last runs, what it may do, which
service gets which input, the source's credit, and Refresh now.
_Avoid_: details, info, provenance

**Connection**:
An open source switched on: an account without a sign-in in the connection engine, for the weather, the place lookup,
or one feed's address.
_Avoid_: account (for an open source), subscription

**Settings**:
A sheet with its parts on the left in groups, each with an icon and its present value, the part chosen on the right;
each part has an address.
_Avoid_: preferences, options, settings page

**Surface look**:
How the shell's surfaces look on this device, the person's choice under Settings, Appearance: Dark, Paper, Glass or Tinted,
or following the computer's light or dark setting (Paper or Dark). It reaches Settings, the sheets, the
assistant's panel, small menus and dialogs that are not trusted; never the canvas, its tiles or the introduction.
_Avoid_: theme, skin, mode; "look" alone is a placement's

**Tinted**:
The surface look in a deep tone of the canvas's wall (each bundled photo's own, a colour's derived), or of a colour the
person picks.
_Avoid_: accent colour, wall colour

**Dock**:
The assistant's place at the bottom right of the shell: its button, and the panel that grows out of it, with your
conversations (one assistant, no Build side).
_Avoid_: chat bubble, sidebar

**Tour**:
The few tips over the canvas, once per device after the introduction and again from Help; the first asks where the
menu goes.
_Avoid_: onboarding, walkthrough, tooltips

**Wall**:
The photo or colour behind everything, one element that stays in place from step to step: sharp on the welcome, soft
(blurred and darkened) behind a form.
_Avoid_: background (as the element's name; a canvas's background is what the person chooses for its wall)

**Placeholder tile**:
A tile in the introduction that shows what a canvas holds, with sample content; the canvas itself shows real tiles.
_Avoid_: mock tile, fake tile, demo tile

**Device key**:
The person's device's key, with the device id the supervisor gave it at pairing, kept by the browser or by the
client program.
_Avoid_: credential, identity, token

**Add a device**:
Pairing one new device from a paired one: a one-time pairing link for ten minutes, made on Settings › Home & devices.
_Avoid_: invite, share access, second pairing

**Device note**:
The solid trusted note at the bottom of every screen that tells of a device paired after this one, a known one revoked
on the host, or the engine's keys changed outside Your Canvas, until answered; this device keeps what it answered.
_Avoid_: alert, warning, notification

**Front door**:
The supervisor's one HTTPS listener, which every request of the client goes to.
_Avoid_: server, backend, API

**Session state**:
The connection engine's word, used as it is: what it last knew of an account's sign-in, changed only on evidence; the
client shows it and never infers it.
_Avoid_: login status

**Default assistant**:
The one choice in Settings, Assistant, that every task and new conversation runs on: a harness (with its account,
"Claude Code · your Claude plan"), which runs with that harness's own choice; and what a run does when it cannot run:
wait and tell, or switch to another harness that can run ("Then use"). The assistant engine's word. A home has none until the person chooses one,
in the introduction or in Settings; the engine never picks one itself.
_Avoid_: provider (that is who runs the model), preset, profile

**Choice**:
A harness's own model and effort, set on its card under Settings, Assistant, whether or not it is the default; every run
on it asks for them, unless a pin sets its own. The assistant engine's word.
_Avoid_: preset, config, settings (as one harness's)

**Model**:
The AI model an assistant asks for, by its own id from its harness's list (`models.list`), or the harness's own choice;
an alias such as Opus is "always the newest". One typed by hand is marked so. OpenCode's is always typed, with its
provider's list as suggestions; it picks none itself.
_Avoid_: engine, brain

**Effort**:
How hard a model thinks, by the level's own name as the model calls it (low, medium, high, xhigh, max), never renamed
or translated; a model without levels has none.
_Avoid_: thinking level, reasoning, intensity

**Pin**:
A task's own assistant, set under its own advanced part, which it keeps whatever the default and never switches from;
without one it follows the default.
_Avoid_: override, lock

**Switch**:
A run going to another harness in the default's place ("Then use", one that can run), because the default could not
run (signed out, limit used up, its model gone), when the person chose "Switch"; told each time.
_Avoid_: fallback, failover

**Key**:
What OpenCode signs in with: a key for one provider, OpenRouter or OpenCode Go, pasted once on its card's trusted
surface and never shown again. One at a time; another provider's replaces it.
_Avoid_: token, API key (in the screens), password

**Saved password**:
A site account's username and password, kept by the supervisor on the host for the guided fill in the sign-in window.
Saved, replaced or removed only from the account's row on Sources, on a trusted surface; never shown again, to nobody.
_Avoid_: vault, saved login (the supervisor's word), credentials

**Your Canvas account**:
The home server's one account at Your Canvas, for liking, sharing and reporting in the gallery; not needed to use the
app. Signed in on the account site in the person's browser, with a code the app shows to compare (Settings › Account);
the supervisor keeps the sign-in, the client never sees it.
_Avoid_: login, profile, a site account (that is a source's)

**Like**:
A heart a person gives a widget in Discover, as the host's Your Canvas account; each widget shows how many it has. In
Dutch "liken", "like".
_Avoid_: favourite, star, vote

**Maker**:
Who made a widget or a source of the gallery: a person, by their GitHub login, or the Your Canvas team (every source, as
the gallery's list names makers for widgets only). In Dutch "maker".
_Avoid_: author, creator, owner (the gallery's word for who may change it)

**Made by Your Canvas**:
The mark of a widget or a source the Your Canvas team made; its filter in Discover is "By Your Canvas". In Dutch
"Gemaakt door Your Canvas", "Door Your Canvas". On a card and after a source's title, short: "Made by YC" (Dutch "Gemaakt
door YC"), its whole words its name and tooltip.
_Avoid_: verified, official, checked

**Reviewed by Your Canvas**:
The mark of a maker's widget (or, later, source) that passed the team's review, as every maker's widget in the gallery did: an open ring
with the same check, beside the maker's name ("Reviewed" on a card); its filter in Discover is "By makers". In Dutch
"Gecontroleerd door Your Canvas", "Door makers".
_Avoid_: verified, approved

**Report**:
Telling the Your Canvas team a widget of the gallery is wrong, for one of four reasons, as the host's Your Canvas account
("Report this widget", "Deze widget melden"); again, the reason replaces the one before.
_Avoid_: flag, complaint, abuse

**Sheet**:
A large frame over the dimmed canvas, with its parts on the left and the part chosen on the right. Discover, "Where
does this come from?", Sources, Approvals and Settings open on one.
_Avoid_: screen, page, modal, overlay, drawer (for these)

**Catalogue**:
Every source a person may add, from the connection engine (`GET /catalogue`): from the gallery, each card
marked Made by Your Canvas, or the engine's own folder. Shown under Sources as All sources and by category; a source in it is added
at once with Add, and is then one of **Yours**.
_Avoid_: store, marketplace, library

**Category**:
What a source is for, one of the list in `src/lib/types.ts` (`CATEGORIES`). A category with no source is not shown. Whether it signs in, and the countries it is
about, are on its card, not categories.
_Avoid_: kind (Ideas' word), type, country (as a category)

**Site icon**:
The small square at the left of a source's or an account's row, card or page: the site's own favicon as the gallery
serves it through the supervisor (`icon` per source in the gallery's list; an image only, never SVG), else the first
letter of the site's name.
_Avoid_: logo, brand mark, avatar

**Sign-in window**:
The window of the app in which a person signs in to a site for an account (`src/page/sign-in/`): Your Canvas's own dark
bar with the page's host, the site's screen (the connection engine's view), and Your Canvas's own strip with the buttons.
A trusted surface, the same in every look.
_Avoid_: sign-in layer, popup, browser window

**Harness sign-in**:
Signing a harness (Claude Code, Codex, OpenCode) in for the assistant engine: the supervisor runs the harness's own sign-in,
the person opens its link and gives what it asks.
_Avoid_: login, OAuth, connect (an account's sign-in is the connection engine's)

**Chat**:
Where a person talks with the assistant, in the dock: their conversations, and one conversation (the assistant
engine's word) with its messages and answers.
_Avoid_: assistant (the place where a harness is signed in), messages, inbox

**Question**:
What the assistant asks the person in a conversation (the engine's `ask_question`), as a card with numbered choices,
the recommended one first; the person's next message answers it, by a choice or in words of their own.
_Avoid_: prompt, poll, form

**Outcome**:
What became of an action the assistant asked for, afterwards, in the engine's four states (done, did not work, not
sure, stopped or declined) with the engine's own sentence.
_Avoid_: result (a run's), status (the connection engine's)

**Larger**:
The chat beside the canvas: the dock's panel taking two thirds of the window, the canvas smaller in the last third.
Kept on the device: the dock opens again as it was left.
_Avoid_: fullscreen, chat-first, expanded mode

**Step**:
One thing the assistant does, said as one plain line: while it answers in Chat ("Reading the inbox on Gmail"), or
one read or action of a task, in its order ("Read a post's comments on u/annadv, for each of the 3 items of step 1
with the most comments").
_Avoid_: tool call (the engine's word), operation (the connection engine's word for what a step calls)

**Flow**:
A task's step on one account that takes what a step on another read, said as one sentence ("What your assistant reads
on anna@gmail.com (…) is sent to Reddit as …"). The person accepts a task's flows once, on a trusted surface, before
it is saved, accepted or tried, and again when one changes.
_Avoid_: transfer, pipe, data sharing

**Approvals**:
The place that holds everything that waits for the person: actions to approve, tasks to accept, and
what was settled; in the menu with the count of the actions and tasks that wait. Only an action is approved on the trusted surface; a task is accepted with a plain button.
_Avoid_: Proposals, inbox, to-do

**Encrypt your sign-ins** (until 28 November 2026 "Encrypt everything", still the supervisor's word):
The home server's one switch that keeps its sign-ins encrypted under a password; in Settings › Security. The sites'
sessions stay unencrypted, as in any browser. On, the home server is locked after each restart until a person's
device or its own terminal unlocks it.
_Avoid_: vault, encryption mode, secure mode

**Recovery phrase**:
Twelve words, shown once when Encrypt your sign-ins is turned on or a new phrase is made, that unlock the home server
with a new password when the password is lost.
_Avoid_: seed, mnemonic, backup code

**Locked**:
The home server after a restart with Encrypt your sign-ins on: it answers nothing but its state and the unlock, and the
client shows only the surface that unlocks it.
_Avoid_: sealed, frozen

**Remember on this device**:
The desktop app keeps a secret the home server gave it, sealed by the system's store, and unlocks the home server with
it after a restart, saying so. A switch on Settings › Security: on with the password once, off at once, without it.
Forget device on Settings › Home & devices takes it too.
_Avoid_: save the password (the password is not kept), auto-unlock

**This machine**:
The home server runs on the device the person uses: the supervisor's `thisMachine`, which the client program there says
on the supervisor's socket. Never inferred from a loopback address.
_Avoid_: local, localhost

**Sample data**:
Made-up content on a page of its own, so the screens can be judged without engines.
_Avoid_: mock, fake, fixture (the tests' word)

**Notice**:
What the client tells a person outside the page: the page's own browser notification, or the client program's
system notice. It names the kind of matter and the account, never what would be sent, and opens the matter.
_Avoid_: alert, push, notification (as the client's word; the browser's API is the Notification API)

**Out of reach**:
The front door gives no answer at all (`unreachable`, `away` in the code). The available connections might be down
or the home server might be off. The client says "Can't reach your home" and keeps what it read last.
_Avoid_: away from home (the device might be connected over a VPN or Connect), offline (the home server may be off
while the device is online), disconnected
