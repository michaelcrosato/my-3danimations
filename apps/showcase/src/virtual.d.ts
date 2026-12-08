// The module the showcase's Vite plugin makes (vite.config.ts) besides the gallery's library module (whose
// declaration, apps/gallery/src/virtual.d.ts, this app shares): what the build checked and the page shows.
declare module "virtual:m3a-showcase" {
  /** game.json's clips, in its order, each with its motion hash (64 hex) as the build measured it. */
  export const SHOWN: { id: string; hash: string }[];
  /** The documents the page's tools read, by path: the demo graph, its script and game.json. */
  export const DOCS: Record<string, string>;
}
