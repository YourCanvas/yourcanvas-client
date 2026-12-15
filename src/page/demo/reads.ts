import type { Account, CatalogueEntry, Operation, Package } from "@yourcanvas/protocol/contracts/connection-engine";
import { displayStandingGrant } from "@yourcanvas/protocol/approval";
import { canonical } from "@yourcanvas/protocol/canonical";
import type { Reason } from "@yourcanvas/protocol/codes";

const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const list = (item: Record<string, unknown>) => object({ items: { type: "array", items: item } }, ["items"]);
const text = { type: "string" };
const time = { type: "string", format: "date-time" };
const number = { type: "number" };

export const STAND_IN_ICONS: Record<string, { sha256: string; png: string }> = {
  "feeds": {
    sha256: "15a0ef58e163fd9adf608671ea0c4874ca50c47906edc6faf9eca5fba85045e8",
    png: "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",
  },
  "places": {
    sha256: "a17f7db9e150613b14f272627bba2a45cabb48dfc4841ef8c77795a35c3e88ce",
    png: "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",
  },
  "calendar": {
    sha256: "705f13e5eb5fc84a030a2c963ec1779bc521b20c593bd1282101b8220d1f7c85",
    png: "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",
  },
  "gmail": {
    sha256: "3f1f4b3e07fc48958d44f98ce706f6ae340baf98d63fa6398bf618f27a22b43f",
    png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAh0lEQVR42u2XSwrAIAxEc5nue/+beJp0J6XYNhONI5iBrMznIUQckYc0WPIlnSTq8CaEkkQdXiESIAHeDsp51PDK0sME4IGw1psBEAikFgL4a+apcQG0GqL53QBoDNkCdNhwAPSqQwCQNQsFuOeEP0T0lzAB9gTID8k+AHRjsoQ1W8Kcsuz5BYZQPot0c/F1AAAAAElFTkSuQmCC",
  },
  "reddit": {
    sha256: "ba9e43ec9c07056dee2ec97e0e46cf6b02eb349aa63ce0bff41c5105ce437c00",
    png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAkUlEQVR42t3XQQ6AMAgEQD7n/59U78amLOy2UBIvXhgssWDWKcZjw/McSSrBZJOnEKzkIQQ7OYRIJfkGikhX6QBMEZTP7AT8Iu4ARBsyVSVQ9RRBSw4iMAAaVEA0JIBVx0sB2ff9AcePoEQTKgBLhACA3wXK6ul/w+h0tOsyOjIP7psLq07G/RaTEqtZieVUHS/hKqSa4/v9tQAAAABJRU5ErkJggg==",
  },
  "weather": {
    sha256: "48d3fac4cb7af9511f46efb2ea470c70005401c7b34d0125a5ff4a41d3a385f1",
    png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAcElEQVR42mNgQAP69Q/+0xIz4AO0thyvI+hlOVZH0NtyFEcMlOVwR4w6YNQBQ9YB/6/5omC6OQDdYkodwkBNy8lxxNBxALGWk+qIUQcMHQeM5oJBURANiqJ4tDYcdcDwc8CAd0wGRddsUHROB6p7DgDN7g9PhGx5bgAAAABJRU5ErkJggg==",
  },
  "exchange-rates": {
    sha256: "f55943391368de400a393beb366fdf4280d75bcbb2edc5291736cce711adbe65",
    png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAlElEQVR42u2X3Q2AMAiEbw83cQcXc0K3ad9MNLURChw1kvBI72tK+QFutqx78XT0zFu8CxEl3oSIFr9AsMRPiCkByrE13R3gSXgEBJbCGhB4ib+FgNV7uwBoDpTGiAC0yaoCGMluSSysby+N/wHmAQhPQvo3TFGI6KU4RTOit+MUA0makeybUzF9MUmxmqVYTlnreQX+ljDFLqE3uQAAAABJRU5ErkJggg==",
  },
};

export const OPEN_PACKAGES: Package[] = [
  { id: "weather", name: "Weather", kind: "open", category: "weather", credit: { text: "Data from MET Norway", licence: "https://api.met.no/doc/License" }, settings: {}, operations: ["forecast.hours", "forecast.now"] },
  {
    id: "feeds", name: "Feeds", kind: "open", category: "news", operations: ["items.list"],
    settings: { type: "object", properties: { feed: { type: "string", format: "address", description: "The feed's address (RSS or Atom), as its site gives it." } }, required: ["feed"], additionalProperties: false },
  },
  { id: "places", name: "Places", kind: "open", category: "tools", credit: { text: "Places © OpenStreetMap contributors, found with Photon by komoot", licence: "https://www.openstreetmap.org/copyright" }, settings: {}, operations: ["place.lookup"] },
];

const op = (o: Pick<Operation, "source" | "id" | "title" | "description" | "sends" | "input" | "output">): Operation => ({ ...o, effect: "read", digest: `${o.source}-${o.id}`.padEnd(64, "0") });

export const IDEA_READS: Operation[] = [
  op({
    source: "weather", id: "forecast.now", title: "The weather now",
    description: "The weather at a place now: temperature, wind, humidity and clouds, and the sky and rain in the coming hour. From MET Norway's forecast.",
    sends: "Your coordinates, cut to four decimals, go to MET Norway's weather service (api.met.no), which keeps them in its log with your internet address.",
    input: object({ lat: { type: "number", minimum: -90, maximum: 90 }, lon: { type: "number", minimum: -180, maximum: 180 } }, ["lat", "lon"]),
    output: object({ at: time, updated: time, temperature: number, windSpeed: number, windFrom: number, humidity: number, cloud: { type: ["number", "null"] }, symbol: { type: ["string", "null"] }, rain: { type: ["number", "null"] } }),
  }),
  op({
    source: "feeds", id: "items.list", title: "The newest items",
    description: "The newest items of the feed, newest first: each with its title, time, link and a short summary, as plain text.",
    sends: "The engine asks the feed's own site for the feed, as any feed reader does; that site sees your internet address. Nothing else goes with it.",
    input: object({ limit: { type: "integer", minimum: 1, maximum: 50 } }),
    output: list(object({ title: text, published: { type: ["string", "null"] }, link: { type: ["string", "null"] }, summary: text })),
  }),
  op({
    source: "places", id: "place.lookup", title: "Look up a place",
    description: "The places that go by a name, at most five, each with its region, country and coordinates (cut to four decimals, as a weather read takes them). Ask once for each name the person fills in and submits, never while they type. From Photon by komoot, on OpenStreetMap's data.",
    sends: "The name you fill in goes to Photon by komoot (photon.komoot.io), which sees it with your internet address. Nothing else goes with it.",
    input: object({ name: { type: "string", minLength: 1, maxLength: 100, pattern: "\\S" }, language: { enum: ["en", "de", "fr"] } }, ["name"]),
    output: object({ places: { type: "array", items: object({ name: text, region: { type: ["string", "null"] }, country: { type: ["string", "null"] }, latitude: number, longitude: number }) } }, ["places"]),
  }),
  op({
    source: "gmail", id: "inbox.list", title: "List inbox",
    description: "The first page of your inbox as Gmail shows it (its first tab, when you use tabs): sender, subject, the start of the text, time received and whether it is unread.",
    input: object({}),
    output: list(object({ id: text, from: text, fromAddress: text, subject: text, snippet: text, receivedAt: text, unread: { type: "boolean" } })),
  }),
  op({
    source: "reddit", id: "feed.list", title: "List a feed",
    description: "Posts from your home feed, or from one subreddit when you name it, through old.reddit.com: title, subreddit, author, score, number of comments, time posted, link, picture, flair and, where the list holds it, the post's own text. Promoted posts are left out. It reads on, page by page, until it has as many as you asked for.",
    input: object({ subreddit: { type: "string", pattern: "^[A-Za-z0-9_]{2,21}$" }, sort: { enum: ["hot", "new", "top", "rising"] }, limit: { type: "integer", minimum: 1, maximum: 100 } }, ["limit"]),
    output: list(object({ id: text, post: text, title: text, subreddit: text, author: text, score: { type: ["number", "null"] }, comments: { type: ["number", "null"] }, created: text, link: text, permalink: text })),
  }),
  op({
    source: "x", id: "home.list", title: "List your timeline",
    description: "Posts from your \"For you\" timeline, in the order X shows them: who posted, the text, the time and the link.",
    input: object({ limit: { type: "integer", minimum: 1, maximum: 100 } }, ["limit"]),
    output: list(object({ id: text, handle: text, name: text, text, postedAt: text, link: text })),
  }),
];

export const SCHOOL_HOLIDAYS_PACKAGE: Package = { id: "school-holidays", name: "School holidays", kind: "open", category: "government", countries: ["NL"], credit: { text: "School holidays from Rijksoverheid.nl", licence: "https://creativecommons.org/publicdomain/zero/1.0/" }, settings: {}, operations: ["holidays.list"] };
export const SCHOOL_HOLIDAYS_READ: Operation = op({
    source: "school-holidays", id: "holidays.list", title: "School holidays per school year",
    description: "The school holidays in the Netherlands for each school year the government has set, oldest first: each holiday with its name, whether its dates are compulsory, and per region (noord, midden, zuid, or heel Nederland) when it starts and ends. From Rijksoverheid.nl.",
    sends: "Nothing of yours: the engine asks Rijksoverheid.nl (opendata.rijksoverheid.nl) for the national list, and it sees your internet address.",
    input: object({}),
    output: object({ years: { type: "array", items: object({ schoolyear: text, holidays: { type: "array", items: object({ name: text, compulsory: { type: "string", enum: ["true", "false"] },
      regions: { type: "array", items: object({ region: text, start: { type: "string", format: "date-time" }, end: { type: "string", format: "date-time" } }) } }) } }) } }),
  });

const DUTCH: Record<string, { name?: string; settings?: Record<string, { description: string }>; operations: Record<string, { title: string; sends?: string }> }> = {
  weather: { name: "Weer", operations: {
    "forecast.now": { title: "Het weer nu", sends: "Je coördinaten, afgekapt op vier decimalen, gaan naar de weerdienst van MET Norway (api.met.no), die ze met je internetadres in zijn log bewaart." },
    "forecast.hours": { title: "Het weer de komende uren", sends: "Je coördinaten, afgekapt op vier decimalen, gaan naar de weerdienst van MET Norway (api.met.no), die ze met je internetadres in zijn log bewaart." },
  } },
  feeds: { name: "Nieuwsfeeds", settings: { feed: { description: "Het adres van de feed (RSS of Atom), zoals de site het geeft." } }, operations: {
    "items.list": { title: "De nieuwste berichten", sends: "Your Canvas vraagt de feed op bij de site zelf, zoals elke feedlezer doet; die site ziet je internetadres. Verder gaat er niets mee." },
  } },
  calendar: { name: "Agenda", operations: {
    "events.list": { title: "Je afspraken", sends: "De engine vraagt de agenda op bij het adres van de agenda zelf, zoals elke agenda-app doet. Die site ziet je internetadres. Het adres blijft op je eigen machine." },
  } },
  places: { name: "Plaatsen", operations: {
    "place.lookup": { title: "Een plaats opzoeken", sends: "De naam die je invult gaat naar Photon van komoot (photon.komoot.io), dat hem samen met je internetadres ziet. Verder gaat er niets mee." },
  } },
  "air-quality": { name: "Luchtkwaliteit", operations: {
    "index.hours": { title: "Luchtkwaliteit bij jou in de buurt, per uur", sends: "Je coördinaten, afgekapt op drie decimalen (zo'n honderd meter), gaan naar Luchtmeetnet (api.luchtmeetnet.nl), dat ze samen met je internetadres ziet." },
  } },
  "school-holidays": { name: "Schoolvakanties", operations: {
    "holidays.list": { title: "Schoolvakanties per schooljaar", sends: "Niets van jou: Your Canvas vraagt Rijksoverheid.nl (opendata.rijksoverheid.nl) om de landelijke lijst, en die ziet je internetadres." },
  } },
  "exchange-rates": { name: "Wisselkoersen van de euro", operations: {
    "rate.latest": { title: "De euro tegenover een andere munt", sends: "De munt die je opvraagt gaat naar de datadienst van de Europese Centrale Bank (data-api.ecb.europa.eu), die hem samen met je internetadres ziet." },
  } },
  outages: { name: "Stroomstoringen", operations: {
    "outages.list": { title: "Storingen en werkzaamheden in je postcodegebied", sends: "De vier cijfers van je postcode gaan naar de kaartdienst van Liander, bij Esri (services1.arcgis.com), die ze samen met je internetadres ziet." },
  } },
  parliament: { operations: {
    "agenda.list": { title: "Wat er op de agenda staat", sends: "Niets van jou: Your Canvas vraagt de opendatadienst van de Tweede Kamer (gegevensmagazijn.tweedekamer.nl), die je internetadres ziet." },
    "votes.list": { title: "De nieuwste stemmingen", sends: "Niets van jou: Your Canvas vraagt de opendatadienst van de Tweede Kamer (gegevensmagazijn.tweedekamer.nl), die je internetadres ziet." },
  } },
  "energy-prices": { name: "Energieprijzen", operations: {
    "electricity.hours": { title: "Stroomprijzen per uur", sends: "Niets van jou: Your Canvas vraagt EnergyZero (api.energyzero.nl) om de prijzen van vandaag en morgen, en EnergyZero ziet je internetadres." },
  } },
  gmail: { operations: { "inbox.list": { title: "Je inbox bekijken" } } },
  reddit: { operations: { "feed.list": { title: "Een feed bekijken" } } },
  x: { operations: { "home.list": { title: "Je tijdlijn bekijken" } } },
};

const dutch = (language: string | null) => language !== null && /^nl(-|$)/i.test(language);

export function packagesIn<P extends Package>(packages: P[], language: string | null): P[] {
  if (!dutch(language)) return packages;
  return packages.map((p) => {
    const words = DUTCH[p.id];
    if (!words) return p;
    const properties = (p.settings as { properties?: Record<string, object> }).properties;
    const settings = properties && words.settings
      ? { ...p.settings, properties: Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, { ...v, ...words.settings![k] }])) }
      : p.settings;
    return { ...p, name: words.name ?? p.name, settings };
  });
}

export function accountsIn<A extends Pick<Account, "source" | "name">>(accounts: A[], packages: Pick<Package, "id" | "name" | "kind">[], language: string | null): A[] {
  if (!dutch(language)) return accounts;
  return accounts.map((a) => {
    const pkg = packages.find((p) => p.id === a.source);
    const name = pkg?.kind === "open" && pkg.name === a.name ? DUTCH[pkg.id]?.name : undefined;
    return name ? { ...a, name } : a;
  });
}

export function operationsIn<O extends Pick<Operation, "source" | "id">>(operations: O[], language: string | null): O[] {
  if (language === null) return operations;
  return operations.map((o) => {
    const words = dutch(language) ? DUTCH[o.source]?.operations[o.id] : undefined;
    return words ? { ...o, ...words, language: "nl" } : { ...o, language: "en" };
  });
}

const PLACES: Record<string, { name: string; region: string | null; country: string | null; latitude: number; longitude: number }[]> = {
  utrecht: [
    { name: "Utrecht", region: "Utrecht", country: "Netherlands", latitude: 52.0907, longitude: 5.1214 },
    { name: "Utrecht", region: "KwaZulu-Natal", country: "South Africa", latitude: -27.6553, longitude: 30.3189 },
  ],
  amsterdam: [{ name: "Amsterdam", region: "North Holland", country: "Netherlands", latitude: 52.3676, longitude: 4.9041 }],
  springfield: [
    { name: "Springfield", region: "Illinois", country: "United States", latitude: 39.7817, longitude: -89.6501 },
    { name: "Springfield", region: "Massachusetts", country: "United States", latitude: 42.1015, longitude: -72.5898 },
    { name: "Springfield", region: "Missouri", country: "United States", latitude: 37.209, longitude: -93.2923 },
  ],
};

export function sampleOutput(source: string, operation: string, input: Record<string, any> = {}, settings: Record<string, unknown> = {}, now = Date.now()): Record<string, unknown> | undefined {
  const iso = (ago: number) => new Date(now - ago).toISOString();
  const MIN = 60_000;
  const key = `${source}/${operation}`;
  if (key === "places/place.lookup") return { places: PLACES[String(input.name ?? "").trim().toLowerCase()] ?? [] };
  if (key === "weather/forecast.now") {
    const t = Math.round((8 + (Math.abs(Number(input.lat ?? 0)) % 7) - 3) * 10) / 10;
    return { at: iso(0), updated: iso(40 * MIN), temperature: t, windSpeed: 4.2, windFrom: 230, humidity: 81, cloud: 64, symbol: "partlycloudy_day", rain: 0 };
  }
  if (key === "feeds/items.list") {
    const host = (() => { try { return new URL(String(settings.feed)).host; } catch { return "the feed"; } })();
    return { items: [
      { title: "Night trains to Vienna return from December", published: iso(25 * MIN), link: `https://${host}/1`, summary: "" },
      { title: "Utrecht opens Europe's longest bike tunnel", published: iso(2 * 60 * MIN), link: `https://${host}/2`, summary: "" },
      { title: "Storm warning for the coast on Thursday", published: iso(4 * 60 * MIN), link: `https://${host}/3`, summary: "" },
      { title: "Housing plan for 2,000 homes in Leidsche Rijn", published: iso(7 * 60 * MIN), link: `https://${host}/4`, summary: "" },
    ].slice(0, Number(input.limit ?? 50)) };
  }
  if (key === "gmail/inbox.list") {
    const mail = (from: string, subject: string, ago: number, unread: boolean) => ({ id: `19a4${ago.toString(16)}`, from, fromAddress: "", subject, snippet: "", receivedAt: iso(ago * MIN), unread });
    return { items: [mail("Jan de Vries", "Boiler service on Thursday", 40, true), mail("Studio Haven", "Invoice November", 120, true), mail("NS", "Your journey on Saturday has changed", 180, false), mail("Sanne Bakker", "Dinner on Sunday?", 300, true)] };
  }
  if (key === "reddit/feed.list") {
    const sub = String(input.subreddit ?? "popular");
    const post = (title: string, score: number, comments: number, ago: number) => ({ id: `t3_${ago}ab`, post: `${ago}ab`, title, subreddit: sub, author: "someone", score, comments, created: iso(ago * MIN), link: "", permalink: "https://old.reddit.com/" });
    return { items: [post("The new bike tunnel under Centraal opens on Saturday", 212, 96, 50), post("Where to watch the fireworks this year?", 96, 41, 140), post("Best bakery near the Neude?", 58, 30, 260), post("Canals the fullest in years: photos", 41, 12, 400)].slice(0, Number(input.limit ?? 25)) };
  }
  if (key === "school-holidays/holidays.list") {
    const all = (start: string, end: string) => [{ region: "heel Nederland", start, end }];
    const per = (n: [string, string], m: [string, string], z: [string, string]) => [["noord", n], ["midden", m], ["zuid", z]].map(([region, [start, end]]) => ({ region, start, end })) as { region: string; start: string; end: string }[];
    return { years: [{ schoolyear: "2026-2027", holidays: [
      { name: "Kerstvakantie", compulsory: "true", regions: all("2026-12-19T00:00:00+01:00", "2027-01-03T00:00:00+01:00") },
      { name: "Voorjaarsvakantie", compulsory: "true", regions: per(["2027-02-13T00:00:00+01:00", "2027-02-21T00:00:00+01:00"], ["2027-02-20T00:00:00+01:00", "2027-02-28T00:00:00+01:00"], ["2027-02-13T00:00:00+01:00", "2027-02-21T00:00:00+01:00"]) },
      { name: "Meivakantie", compulsory: "true", regions: all("2027-04-24T00:00:00+02:00", "2027-05-02T00:00:00+02:00") },
      { name: "Zomervakantie", compulsory: "true", regions: per(["2027-07-10T00:00:00+02:00", "2027-08-22T00:00:00+02:00"], ["2027-07-17T00:00:00+02:00", "2027-08-29T00:00:00+02:00"], ["2027-07-24T00:00:00+02:00", "2027-09-05T00:00:00+02:00"]) },
    ] }] };
  }
  if (key === "whatsapp/chats.list") {
    const chat = (name: string, lastMessage: string, ago: number, unread = 0) => ({ name, lastMessage, lastSender: "", lastAt: iso(ago * MIN), unread, muted: false, pinned: false });
    return { items: [
      chat("Priya Shah", "See you at seven!", 6, 2), chat("Climbing crew", "Who's in for Sunday?", 18, 5), chat("Tom Becker", "Thanks for the photos", 42), chat("Mum", "Call me when you're home", 75, 1),
      chat("Book club", "Next one is on the 18th", 130), chat("Sam Ortiz", "The keys are under the mat", 190), chat("Lena Fischer", "Lovely, thank you", 260), chat("Neighbours Lombok", "Bins go out tonight", 330),
      chat("Noor's class", "Bring a lunch box on Friday", 420), chat("Studio Haven", "Invoice sent", 600), chat("Jan de Vries", "Thursday works", 900), chat("Football Tuesdays", "Pitch 3 this week", 1300),
    ].slice(0, Number(input.limit ?? 30)) };
  }
  if (key === "google-tasks/lists.list") {
    const list = (id: string, title: string, days: number) => ({ id, title, updated: iso(days * 24 * 60 * MIN) });
    return { items: [list("MTc0NjQ5ODQyMDU2", "My Tasks", 1), list("Z3JvY2VyaWVzLTIw", "Groceries", 0), list("d29yay1zdHVkaW8t", "Studio Haven", 2), list("aG9tZS1yZW5vdmF0", "Kitchen renovation", 5)] };
  }
  if (key === "google-tasks/tasks.list") {
    const task = (id: string, title: string, position: number) => ({ id, title, notes: "", listId: String(input.taskListId ?? "~default"), due: null, scheduledDate: null, scheduledTime: null, deadlineDate: null,
      completed: false, deleted: false, parentId: null, position, link: `https://tasks.google.com/task/${id}`, updated: iso(60 * MIN) });
    return { items: [task("t1", "Oat milk", 0), task("t2", "Coffee beans", 1), task("t3", "Basil", 2), task("t4", "Dishwasher tablets", 3)] };
  }
  if (key === "x/home.list") {
    const p = (name: string, handle: string, t: string, ago: number) => ({ id: String(1000 + ago), handle, name, text: t, postedAt: iso(ago * MIN), link: `https://x.com/${handle}` });
    return { items: [p("Rijkswaterstaat", "RWSverkeersinfo", "A2 closed tonight near Maarssen", 12), p("Gemeente Utrecht", "gemeenteutrecht", "Utrecht wins the European cycling city award", 55), p("NS", "NS_online", "Two new trains an hour to Amersfoort from December", 130)].slice(0, Number(input.limit ?? 20)) };
  }
  return undefined;
}

export interface CatalogueSource {
  pkg: Package;
  reads: Operation[];
  about?: { en: string; nl: string };
  via?: { en: string; nl: string };
}

const SAID: Record<string, Pick<CatalogueSource, "about" | "via">> = {
  gmail: { about: { en: "Read, sort and answer your mail in Gmail.", nl: "Lees, orden en beantwoord je mail in Gmail." }, via: { en: "the website", nl: "de website" } },
  reddit: { about: { en: "Read your feeds, inbox and saved posts on Reddit, or search for posts.", nl: "Lees je feeds, inbox en bewaarde berichten op Reddit, of zoek naar berichten." }, via: { en: "the website", nl: "de website" } },
  x: { about: { en: "Read your timeline, lists, bookmarks and notifications on X, or search posts.", nl: "Lees je tijdlijn, lijsten, bladwijzers en meldingen op X, of zoek naar berichten." }, via: { en: "the website", nl: "de website" } },
  weather: { about: { en: "The weather now and in the coming hours, with sunrise and sunset.", nl: "Het weer nu en de komende uren, met zonsopkomst en zonsondergang." }, via: { en: "MET Norway open data", nl: "open data van MET Norway" } },
  feeds: { about: { en: "News and posts from any site's RSS or Atom feed.", nl: "Nieuws en berichten uit de RSS- of Atom-feed van elke site." }, via: { en: "RSS or Atom", nl: "RSS of Atom" } },
  places: { about: { en: "Finds addresses and places on the map.", nl: "Vindt adressen en plekken op de kaart." }, via: { en: "OpenStreetMap", nl: "OpenStreetMap" } },
  calendar: { about: { en: "Events from a calendar you share by link, from Google, Outlook or iCloud.", nl: "Afspraken uit een agenda die je deelt via een link, van Google, Outlook of iCloud." }, via: { en: "iCal", nl: "iCal" } },
  "air-quality": { about: { en: "How clean the air is where you are in the Netherlands, hour by hour.", nl: "Hoe schoon de lucht is waar je bent in Nederland, uur voor uur." }, via: { en: "Luchtmeetnet open data", nl: "open data van Luchtmeetnet" } },
  "exchange-rates": { about: { en: "What the euro is worth in other currencies, day by day.", nl: "Wat de euro waard is in andere valuta, dag voor dag." }, via: { en: "ECB open data", nl: "open data van de ECB" } },
  outages: { about: { en: "Power and gas outages and planned work in your postcode area.", nl: "Storingen en gepland werk aan stroom en gas in jouw postcodegebied." }, via: { en: "Liander open data", nl: "open data van Liander" } },
  parliament: { about: { en: "What the Tweede Kamer debates and votes on, and how each party voted.", nl: "Waar de Tweede Kamer over debatteert en stemt, en hoe elke partij stemde." }, via: { en: "Tweede Kamer open data", nl: "open data van de Tweede Kamer" } },
};

const open = (id: string, name: string, credit: Package["credit"], countries: string[] | undefined, category: Package["category"], reads: Pick<Operation, "id" | "title" | "sends">[]): CatalogueSource => ({
  pkg: { id, name, kind: "open", category, ...(credit ? { credit } : {}), ...(countries ? { countries } : {}), settings: {}, operations: reads.map((r) => r.id) },
  reads: reads.map((r) => op({ ...r, source: id, description: r.title, input: object({}), output: object({}) })),
});
const signedIn = (id: string, name: string, category: Package["category"], reads: Operation[]): CatalogueSource => ({
  pkg: { id, name, kind: "signed-in", category, settings: { type: "object", properties: {} }, operations: reads.map((r) => r.id) },
  reads,
});
const action = (source: string, id: string, title: string, description: string): Operation =>
  ({ source, id, title, description, effect: "action", sendsOut: true, digest: `${source}-${id}`.padEnd(64, "0"), input: object({}), output: object({}) });
const ideaRead = (source: string) => IDEA_READS.filter((o) => o.source === source);

const CALENDAR: CatalogueSource = open("calendar", "Calendar", undefined, undefined, "tools", [
  { id: "events.list", title: "Your events", sends: "The engine asks the calendar's own address for the calendar, as any calendar app does. That site sees your internet address. The address stays on your machine." },
]);

export const CATALOGUE: CatalogueSource[] = [
  signedIn("gmail", "Gmail", "mail", [...ideaRead("gmail"), action("gmail", "send-reply", "Send a reply", "Replies in a conversation, from your address.")]),
  signedIn("reddit", "Reddit", "social", [...ideaRead("reddit"), action("reddit", "comment", "Post a comment", "Comments under a post, as you.")]),
  signedIn("x", "X", "social", [...ideaRead("x"), action("x", "post", "Post", "Posts on X, as you.")]),
  { pkg: OPEN_PACKAGES[0]!, reads: ideaRead("weather") },
  { pkg: OPEN_PACKAGES[1]!, reads: ideaRead("feeds") },
  { pkg: OPEN_PACKAGES[2]!, reads: ideaRead("places") },
  CALENDAR,
  open("air-quality", "Air quality", { text: "Air quality from Luchtmeetnet (www.luchtmeetnet.nl)", licence: "https://creativecommons.org/licenses/by-nd/4.0/" }, ["NL"], "weather", [
    { id: "index.hours", title: "Air quality near you, hour by hour", sends: "Your coordinates, cut to three decimals (about a hundred metres), go to Luchtmeetnet (api.luchtmeetnet.nl), which sees them with your internet address." },
  ]),
  open("exchange-rates", "Euro exchange rates", { text: "Source: ECB Data Portal (European Central Bank)", licence: "https://www.ecb.europa.eu/services/disclaimer/html/index.en.html" }, undefined, "money", [
    { id: "rate.latest", title: "The euro against a currency", sends: "The currency you ask for goes to the European Central Bank's data service (data-api.ecb.europa.eu), which sees it with your internet address." },
  ]),
  open("energy-prices", "Energy prices", { text: "Prices from EnergyZero", licence: "https://www.energyzero.nl/algemene-voorwaarden" }, ["NL"], "money", [
    { id: "electricity.hours", title: "Electricity prices hour by hour", sends: "Nothing of yours: the engine asks EnergyZero (api.energyzero.nl) for today's and tomorrow's prices, and it sees your internet address." },
  ]),
  open("outages", "Power outages", { text: "Outages from Liander", licence: "https://creativecommons.org/licenses/by/4.0/" }, ["NL"], "home", [
    { id: "outages.list", title: "Outages and work in your postcode area", sends: "The four digits of your postcode go to Liander's map service, hosted by Esri (services1.arcgis.com), which sees them with your internet address." },
  ]),
  open("parliament", "Tweede Kamer", { text: "Open data of the Tweede Kamer der Staten-Generaal", licence: "https://creativecommons.org/publicdomain/zero/1.0/" }, ["NL"], "government", [
    { id: "agenda.list", title: "What is on the agenda", sends: "Nothing of yours: the engine asks the Tweede Kamer's open data service (gegevensmagazijn.tweedekamer.nl), which sees your internet address." },
    { id: "votes.list", title: "The newest votes", sends: "Nothing of yours: the engine asks the Tweede Kamer's open data service (gegevensmagazijn.tweedekamer.nl), which sees your internet address." },
  ]),
].map((c) => ({ ...c, ...SAID[c.pkg.id] }));

export function actionsIn<A extends { status: string; askedAt: string }>(actions: A[], query: URLSearchParams): A[] {
  const status = query.get("status")?.split(",");
  const since = Date.parse(query.get("since") ?? "") || 0;
  return actions.filter((a) => (!status || status.includes(a.status)) && Date.parse(a.askedAt) >= since);
}

export function catalogueIn(catalogue: CatalogueSource[], added: string[], language: string | null, withdrawn: string[] = []): CatalogueEntry[] {
  const said = (texts: { en: string; nl: string } | undefined) => texts && (dutch(language) ? texts.nl : texts.en);
  return catalogue.filter((c) => !withdrawn.includes(c.pkg.id)).map(({ pkg, reads, about, via }) => {
    const [named] = packagesIn([pkg], language);
    return {
      id: pkg.id, name: named!.name, kind: pkg.kind ?? "signed-in", ...(pkg.countries ? { countries: pkg.countries } : {}),
      ...(about ? { about: said(about) } : {}), ...(via ? { via: said(via) } : {}),
      operations: operationsIn(reads, language).map((o) => ({ id: o.id, title: o.title, effect: o.effect, ...(o.sends ? { sends: o.sends } : {}), ...(o.sendsOut ? { sendsOut: true as const } : {}), ...(o.language ? { language: o.language } : {}), ...(o.versions ? { versions: o.versions } : {}) })),
      added: added.includes(pkg.id), category: pkg.category, ...(pkg.credit ? { credit: pkg.credit } : {}), ...(pkg.versions ? { versions: pkg.versions } : {}),
    };
  });
}

type Kept = Pick<Operation, "source" | "id" | "effect" | "on" | "test" | "free" | "last"> & { digest?: string };

export function switchOnOwn(operations: Kept[], account: { id: string; source: string }): void {
  for (const o of operations) {
    if (o.source !== account.source) continue;
    o.on = [...(o.on ?? []).filter((a) => a !== account.id), account.id];
  }
}

export function grantFields(account: { id: string; source: string; name: string }, o: Kept, engine: string, at = new Date().toISOString()): string {
  return canonical({ kind: "standing", engine, account: { id: account.id, source: account.source, name: account.name }, operation: o.id, digest: o.digest ?? "", mode: "free", grantedAt: at });
}

export function grantMatches(fields: unknown, account: { id: string; source: string; name: string }, o: Kept, engine: string): boolean {
  if (typeof fields !== "string") return false;
  const shown = displayStandingGrant(new TextEncoder().encode(fields));
  return shown.ok && grantFields(account, o, engine, shown.fields.grantedAt) === fields;
}

export function switchOperation(operations: Kept[], account: { id: string; source: string } | undefined, operation: string,
  asked: { on?: unknown; mode?: unknown; fields?: unknown; signature?: unknown }, signed: (fields: unknown, signature: unknown) => boolean): { status: number; body: unknown; changed?: boolean } {
  if (!account) return { status: 404, body: { code: "no such account" } };
  const o = operations.find((x) => x.source === account.source && x.id === operation);
  if (!o) return { status: 404, body: { error: "This account's source has no operation with this id." } };
  const { on, mode } = asked;
  if (on === undefined && mode === undefined) return { status: 400, body: { error: "Give on, mode, or both." } };
  if (on !== undefined && typeof on !== "boolean") return { status: 400, body: { error: "on must be true or false." } };
  if (mode !== undefined && o.effect !== "action") return { status: 400, body: { error: "A read has no mode: it runs without asking while it is on." } };
  if (mode !== undefined && mode !== "ask" && mode !== "free") return { status: 400, body: { error: "mode is ask or free." } };
  if (mode === "free" && !signed(asked.fields, asked.signature)) return { status: 403, body: { code: "grant refused" } };
  const was = { on: o.on?.includes(account.id) ?? false, free: o.free?.includes(account.id) ?? false };
  if (typeof on === "boolean") o.on = on ? [...(o.on ?? []).filter((a) => a !== account.id), account.id] : (o.on ?? []).filter((a) => a !== account.id);
  if (mode !== undefined) o.free = mode === "free" ? [...(o.free ?? []).filter((a) => a !== account.id), account.id] : (o.free ?? []).filter((a) => a !== account.id);
  const now = { on: o.on?.includes(account.id) ?? false, free: o.free?.includes(account.id) ?? false };
  const changed = was.on !== now.on || was.free !== now.free || mode === "free";
  if (o.effect === "action") {
    const last = o.last?.[account.id];
    return { status: 200, body: { account: account.id, operation, on: now.on, mode: now.free ? "free" : "ask", ...(last ? { last } : {}) }, changed };
  }
  const test = o.test?.[account.id];
  return { status: 200, body: { account: account.id, operation, on: now.on, ...(test ? { test } : {}) }, changed };
}

export function keepTest(o: Kept, account: string, result: { outcome: "verified" | "failed"; reason?: string }, at = new Date().toISOString()) {
  const test = { at, outcome: result.outcome, ...(result.outcome === "failed" && result.reason ? { reason: result.reason as Reason } : {}) };
  o.test = { ...o.test, [account]: test };
  return test;
}

export const STANDARD_PACING_MS = 1000;

export const standardPacing = (over: Partial<NonNullable<Account["pacing"]>> = {}): NonNullable<Account["pacing"]> =>
  ({ minIntervalMs: STANDARD_PACING_MS, own: false, actionsPerDay: 0, actionsPerDayOwn: false, minActionIntervalMs: 0, minActionIntervalOwn: false, ...over });

export function setPacing(accounts: Pick<Account, "id" | "source" | "pacing">[], packages: Pick<Package, "id" | "kind">[], id: string, body: Record<string, unknown>): { status: number; body: unknown } {
  const a = accounts.find((x) => x.id === id);
  if (!a) return { status: 404, body: { code: "no such account" } };
  if (packages.find((p) => p.id === a.source)?.kind === "open") return { status: 400, body: { error: "A connection of an open source has no pacing." } };
  const limits = { minIntervalMs: [500, 10000], actionsPerDay: [0, 100], minActionIntervalMs: [0, 3_600_000] } as const;
  const given = (Object.keys(limits) as Array<keyof typeof limits>).filter((k) => Object.hasOwn(body, k));
  if (!given.length) return { status: 400, body: { error: "Give minIntervalMs, actionsPerDay or minActionIntervalMs." } };
  for (const k of given) {
    const v = body[k];
    if (v !== null && (typeof v !== "number" || !Number.isInteger(v) || v < limits[k][0] || v > limits[k][1])) return { status: 400, body: { error: `${k} is null or a whole number from ${limits[k][0]} to ${limits[k][1]}.` } };
  }
  const p = a.pacing ?? standardPacing();
  const v = (k: keyof typeof limits) => body[k] as number | null;
  a.pacing = {
    ...p,
    ...(given.includes("minIntervalMs") ? { minIntervalMs: v("minIntervalMs") ?? STANDARD_PACING_MS, own: v("minIntervalMs") !== null } : {}),
    ...(given.includes("actionsPerDay") ? { actionsPerDay: v("actionsPerDay") ?? 0, actionsPerDayOwn: v("actionsPerDay") !== null } : {}),
    ...(given.includes("minActionIntervalMs") ? { minActionIntervalMs: v("minActionIntervalMs") ?? 0, minActionIntervalOwn: v("minActionIntervalMs") !== null } : {}),
  };
  return { status: 200, body: a };
}

export function withHeld<O extends Pick<Operation, "on" | "versions">>(operations: O[], accounts: Pick<Account, "id" | "version">[]): O[] {
  return operations.map((o) => {
    if (!o.versions || !o.on) return o;
    const on = o.on.filter((id) => { const v = accounts.find((a) => a.id === id)?.version; return !v || o.versions!.includes(v); });
    return on.length === o.on.length ? o : { ...o, on };
  });
}

export function switchVersion(accounts: Pick<Account, "id" | "source" | "version">[], packages: Pick<Package, "id" | "versions">[], operations: Kept[],
  actions: { account: string; status: string; reason?: unknown; detail?: unknown }[], id: string, body: Record<string, unknown>): { status: number; body: unknown; changed?: boolean } {
  const a = accounts.find((x) => x.id === id);
  if (!a) return { status: 404, body: { code: "no such account" } };
  if (!packages.find((p) => p.id === a.source)?.versions || !a.version) return { status: 400, body: { error: "This account's source has one version." } };
  if (body.version !== "browser" && body.version !== "mcp") return { status: 400, body: { error: "version is browser or mcp." } };
  if (body.version === a.version) return { status: 200, body: a };
  if (actions.some((x) => x.account === id && x.status === "running")) return { status: 409, body: { code: "version busy" } };
  for (const x of actions) if (x.account === id && x.status === "pending") Object.assign(x, { status: "failed", reason: "changed", detail: "The account switched version before the action was approved." });
  for (const o of operations) if (o.test?.[id]) o.test = Object.fromEntries(Object.entries(o.test).filter(([k]) => k !== id));
  a.version = body.version;
  return { status: 200, body: a, changed: true };
}
