// SemText server-side save validation: cheap structural check (no happy-dom).
// Parses the HTML with cheerio (already a server dependency) and rejects
// anything outside the committed whitelist, plus script/style and other
// active content. The full schema validator stays client-side in the preview.
import * as cheerio from 'cheerio';
import {
  SEMTEXT_CORE_BLOCK_TAGS,
  SEMTEXT_ALLOWED_INLINE_TAGS,
  SEMTEXT_SPEC_VERSION,
} from './semtext-whitelist.gen';

export const SEMTEXT_STUB = { type: 'semtext-stub' } as const;

const ALLOWED_TAGS = new Set<string>([
  ...SEMTEXT_CORE_BLOCK_TAGS,
  ...SEMTEXT_ALLOWED_INLINE_TAGS,
]);

// Never allowed anywhere, at any nesting depth.
const FORBIDDEN_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'svg',
  'math',
  'template',
  'slot',
]);

export interface SemtextValidationResult {
  ok: boolean;
  /** Human-readable reason when ok is false. */
  reason?: string;
  /** Non-whitelisted tags found (also reported when a forbidden tag triggered rejection). */
  unknownTags?: string[];
}

export function validateSemtextSource(html: string): SemtextValidationResult {
  if (typeof html !== 'string' || html.trim().length === 0) {
    return { ok: false, reason: 'SemText source is empty' };
  }
  if (html.length > 1_000_000) {
    return { ok: false, reason: 'SemText source exceeds 1MB' };
  }

  let $: cheerio.CheerioAPI;
  try {
    $ = cheerio.load(html);
  } catch {
    return { ok: false, reason: 'SemText source is not parseable HTML' };
  }

  const unknown = new Set<string>();
  let forbidden: string | undefined;

  $('[data-sem-fallback]').removeAttr('data-sem-fallback');
  $('[data-sem-upgraded]').removeAttr('data-sem-upgraded');

  $('*').each((_i, el) => {
    const tag = ((el as unknown as { tagName?: string }).tagName || '').toLowerCase();
    if (!tag || tag === 'body' || tag === 'html' || tag === 'head') return;
    if (FORBIDDEN_TAGS.has(tag) && !forbidden) {
      forbidden = tag;
    }
    if (!ALLOWED_TAGS.has(tag)) {
      unknown.add(tag);
    }
  });

  if (forbidden) {
    return {
      ok: false,
      reason: `Forbidden element <${forbidden}> in SemText source`,
      unknownTags: [...unknown],
    };
  }

  if (unknown.size > 0) {
    return {
      ok: false,
      reason: `Non-whitelisted element(s): ${[...unknown]
        .map((t) => `<${t}>`)
        .join(', ')} (whitelist specVersion ${SEMTEXT_SPEC_VERSION})`,
      unknownTags: [...unknown],
    };
  }

  return { ok: true };
}
