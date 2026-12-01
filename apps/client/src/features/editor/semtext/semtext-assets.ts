/**
 * Loads the scoped SemText runtime assets from the server's static mount
 * (/semtext-assets/*) exactly once per app session. The runtime exposes a
 * `SemText` global (Lit-based enhance* functions); the CSS file contains the
 * whitelist-tier themes scoped under `.semtext-root`.
 */
const SEMTEXT_ASSETS_BASE = "/semtext-assets";

let assetsPromise: Promise<void> | null = null;

function injectStylesheet(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = src;
    link.onload = () => resolve();
    link.onerror = () =>
      reject(new Error(`Failed to load SemText stylesheet: ${src}`));
    document.head.appendChild(link);
  });
}

function injectScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error(`Failed to load SemText runtime: ${src}`));
    document.head.appendChild(script);
  });
}

export function getSemTextGlobal(): any | null {
  return (window as any).SemText ?? null;
}

export async function ensureSemtextAssets(): Promise<void> {
  if (!assetsPromise) {
    assetsPromise = (async () => {
      // CSS first so the first enhance pass is styled immediately.
      await injectStylesheet(`${SEMTEXT_ASSETS_BASE}/semtext.css`);
      await injectScript(`${SEMTEXT_ASSETS_BASE}/semtext.js`);
    })().catch((err) => {
      // Allow a later retry if the server mount was briefly unavailable.
      assetsPromise = null;
      throw err;
    });
  }
  return assetsPromise;
}
