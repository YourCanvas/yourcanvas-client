import type { Catalogue, CatalogueServer } from "@yourcanvas/protocol/contracts/connection-engine";
import { useLanguage } from "../intro/language.ts";
import { useRead } from "../live.tsx";

export const sameServer = (a: string, b: string) => {
  const [x, y] = [URL.parse(a), URL.parse(b)];
  return !!x && !!y && x.origin === y.origin && x.pathname.replace(/\/$/, "") === y.pathname.replace(/\/$/, "");
};

export function useGalleryServers(): CatalogueServer[] | undefined {
  const [lang] = useLanguage();
  return useRead((c) => c.engine<Catalogue>("GET", `/catalogue?language=${encodeURIComponent(lang)}`), [lang], ["catalogue", "mcp"]).data?.mcpServers;
}

export function useGalleryServerLookup(address: string | undefined): { server: CatalogueServer | undefined; ready: boolean } {
  const [lang] = useLanguage();
  const read = useRead((c) => c.engine<Catalogue>("GET", `/catalogue?language=${encodeURIComponent(lang)}`), [lang], ["catalogue", "mcp"]);
  const ready = !address || read.data !== undefined || read.error !== undefined;
  const server = address ? read.data?.mcpServers?.find((s) => sameServer(s.address, address)) : undefined;
  return { server, ready };
}

export function useGalleryServer(address: string | undefined): CatalogueServer | undefined {
  return useGalleryServerLookup(address).server;
}
