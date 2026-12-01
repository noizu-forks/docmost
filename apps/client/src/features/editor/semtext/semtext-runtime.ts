/**
 * SemText rendering helpers shared by the live preview and the readonly
 * viewer. Source HTML is injected into a `.semtext-root` container and the
 * runtime's exported enhance* functions run over it (idempotent).
 */
import { SEMTEXT_ALL_TAGS } from "./semtext-whitelist.gen";
import { ensureSemtextAssets, getSemTextGlobal } from "./semtext-assets";

const ALLOWED_TAG_SET = new Set<string>(SEMTEXT_ALL_TAGS);

export function findNonWhitelistedTags(source: string): string[] {
  if (typeof window === "undefined" || typeof DOMParser === "undefined") {
    return [];
  }
  try {
    const doc = new DOMParser().parseFromString(source, "text/html");
    const unknown = new Set<string>();
    doc.body.querySelectorAll("*").forEach((el) => {
      const tag = el.tagName.toLowerCase();
      if (!ALLOWED_TAG_SET.has(tag)) {
        unknown.add(tag);
      }
    });
    return [...unknown];
  } catch {
    return [];
  }
}

/**
 * Renders `source` into `container` (a `.semtext-root` element) and runs the
 * SemText runtime's enhance pass. The runtime is idempotent, so re-enhancing
 * after an innerHTML reset is safe.
 */
export function renderSemtext(
  container: HTMLElement,
  source: string,
  theme: string | null,
): void {
  container.classList.add("semtext-root");
  if (theme) {
    container.setAttribute("data-sem-theme", theme);
  } else {
    container.removeAttribute("data-sem-theme");
  }

  // innerHTML: validated server-side on save; preview-only XSS surface is the
  // source the current user typed (script tags are stripped by the browser's
  // innerHTML parser; the whitelist banner warns about non-whitelisted tags).
  container.innerHTML = source;

  const SemText = getSemTextGlobal();
  if (SemText) {
    try {
      // The runtime's full upgrade pass is the ordered trio exported by the
      // bundled semtext.js (there is no bare `enhance` global): core fallback
      // handlers, the markdown block scan, then the reading/chrome pass last.
      for (const pass of [
        "enhanceCore",
        "enhanceMdDocument",
        "enhanceReading",
      ] as const) {
        if (typeof SemText[pass] === "function") {
          SemText[pass](container);
        }
      }
    } catch (err) {
      // Rendering must never break the editor; degraded preview is fine.
      // eslint-disable-next-line no-console
      console.warn("SemText enhance failed", err);
    }
  }
}

export { ensureSemtextAssets };
