import type { WidgetDerived } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Answer } from "@yourcanvas/protocol/widget";
import type { Client } from "../../lib/client.ts";
import { pageLog } from "../../lib/page-log.ts";
import { takeBack } from "../builder/build.ts";
import { addWidget, knownNow, lookUpPlace, Stopped } from "../ideas/add.ts";
import { filesOf, type WidgetFile } from "../ideas/widgets.ts";
import { message } from "../words.ts";
import type { SettingValue } from "@yourcanvas/protocol/widget/settings";
import type { Lang } from "./language.ts";

const STEP_MS = 30_000;

export const FIRST_FEEDS: Record<Lang, { news: string; business: string }> = {
  en: { news: "https://feeds.bbci.co.uk/news/world/rss.xml", business: "https://feeds.bbci.co.uk/news/business/rss.xml" },
  nl: { news: "https://feeds.nos.nl/nosnieuwsalgemeen", business: "https://feeds.nos.nl/nosnieuwseconomie" },
};

export interface Pick {
  widget: "weather" | "news";
  answers: Record<string, Answer> | "place";
}

export function firstPicks({ city, personal, business }: { city: string; personal: boolean; business: boolean }, lang: Lang): Pick[] {
  const feed = personal ? FIRST_FEEDS[lang].news : business ? FIRST_FEEDS[lang].business : undefined;
  return [
    ...(city.trim() && (personal || business) ? [{ widget: "weather" as const, answers: "place" as const }] : []),
    ...(feed ? [{ widget: "news" as const, answers: { feed } }] : []),
  ];
}

const withRetry = async <T>(job: () => Promise<T>): Promise<T> => {
  try {
    return await job();
  } catch {
    await new Promise((r) => setTimeout(r, 3_000));
    return job();
  }
};

export async function addFirstWidgets(given: Client, canvas: { id: number; name: string }, picks: Pick[], city: string, lang: Lang, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone): Promise<void> {
  if (!picks.length) return;
  const client = given.within(STEP_MS);
  let files: WidgetFile[];
  try {
    files = filesOf((await client.galleryIndex()).index).files;
  } catch (error) {
    return pageLog(`First widgets left out: the gallery could not be read (${message(error)}).`);
  }
  for (const pick of picks) {
    const file = files.find((f) => f.id === pick.widget);
    if (!file) {
      pageLog(`First widget ${pick.widget} left out: not in the gallery.`);
      continue;
    }
    let made: { tile: number; task: string } | undefined;
    try {
      const derived = await withRetry(() => client.assistant<WidgetDerived>("widget.check", { widget: file }));
      if (derived.sources.some((s) => s.signIn !== false)) throw new Error("it needs a sign-in");
      const settings = pick.answers === "place" ? await placeOf(client, file, city, lang) : undefined;
      if (pick.answers === "place" && !settings) throw new Error("the place was not found");
      const known = await knownNow(client, lang, () => false);
      const plan = { file, derived, answers: pick.answers === "place" ? {} : pick.answers, ...(settings ? { settings } : {}), lang, chosen: {}, canvas, timeZone };
      await addWidget(client, known, plan, () => {}, () => Promise.reject(new Stopped("it needs a sign-in")));
    } catch (error) {
      made = error instanceof Stopped ? error.made : undefined;
      pageLog(`First widget ${pick.widget} left out: ${message(error)}`);
      if (made) await takeBack(client, made).catch((e) => pageLog(`First widget ${pick.widget} could not be taken back: ${message(e)}`));
    }
  }
}

async function placeOf(client: Client, file: WidgetFile, city: string, lang: Lang): Promise<Record<string, SettingValue> | undefined> {
  const id = Object.entries(file.settings ?? {}).find(([, s]) => s.kind === "place")?.[0];
  const [place] = id ? (await lookUpPlace(client, city, lang)).places : [];
  return id && place ? { [id]: place } : undefined;
}
