export type Given = { home?: string; supervisorHome?: string; runtimeHome?: string };

export function checkoutRefusal(packaged: boolean, given: Given): string | undefined {
  if (packaged) return undefined;
  const missing = [
    !given.home && "--home",
    !given.supervisorHome && "--supervisor-home",
    !given.runtimeHome && "--runtime-home",
  ].filter((flag) => typeof flag === "string");
  if (missing.length === 0) return undefined;
  return `From a checkout, give ${new Intl.ListFormat("en").format(missing)} with folders of your own, so the installed app's homes stay untouched.`;
}
