const mine = new Set<string>();

export function stateOf(text: string): string | undefined {
  try {
    const url = new URL(text);
    return new URLSearchParams(url.hash.slice(1)).get("state") ?? url.searchParams.get("state") ?? undefined;
  } catch {
    return undefined;
  }
}

export function ownMailSignIn(authorize: string): void {
  const state = stateOf(authorize);
  if (state) mine.add(state);
}

export const isMailLink = (link: string): boolean => {
  const state = stateOf(link);
  return state !== undefined && mine.has(state);
};
