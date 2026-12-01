/**
 * Snippet palette driven by the committed whitelist. Each core block tag gets
 * a starter snippet; clicking inserts it into the source editor at the cursor
 * position handled by the parent (insert-at-end for simplicity in phase 1).
 */
import { useMemo } from "react";
import {
  SEMTEXT_CORE_BLOCK_TAGS,
  SEMTEXT_SPEC_VERSION,
} from "./semtext-whitelist.gen";

/** Starter snippets for core block tags; tags not listed here fall back to a bare element. */
const SNIPPETS: Record<string, string> = {
  "sem-enhanced-document": `<sem-enhanced-document>\n  <sem-section>\n    <h2>Section</h2>\n    <p>Text</p>\n  </sem-section>\n</sem-enhanced-document>`,
  "sem-section": `<sem-section>\n  <h2>Section title</h2>\n  <p>Body text</p>\n</sem-section>`,
  "sem-note": `<sem-note tone="info">\n  <p>Note text</p>\n</sem-note>`,
  "sem-list": `<sem-list>\n  <li>First item</li>\n  <li>Second item</li>\n</sem-list>`,
  "sem-table": `<sem-table>\n  <table>\n    <tbody>\n      <tr><td>Cell</td></tr>\n    </tbody>\n  </table>\n</sem-table>`,
  "sem-tldr": `<sem-tldr>\n  <p>TL;DR summary</p>\n</sem-tldr>`,
  "sem-code": `<sem-code language="text">\n  <pre><code>code here</code></pre>\n</sem-code>`,
  "sem-md": `<sem-md>\n  <p>**markdown** content</p>\n</sem-md>`,
  "sem-highlight": `<sem-highlight>\n  <p>Highlighted quote</p>\n</sem-highlight>`,
  "sem-guard-rails": `<sem-guard-rails>\n  <sem-guard-rail tone="warning">\n    <p>Guard rail text</p>\n  </sem-guard-rail>\n</sem-guard-rails>`,
  "sem-faqs": `<sem-faqs>\n  <sem-faq>\n    <h3>Question?</h3>\n    <p>Answer</p>\n  </sem-faq>\n</sem-faqs>`,
  "sem-reference": `<sem-reference>\n  <p>Reference entry</p>\n</sem-reference>`,
  "sem-procedure": `<sem-procedure>\n  <sem-step>\n    <p>Step one</p>\n  </sem-step>\n</sem-procedure>`,
  "sem-reader": `<sem-reader>\n  <p>Audience-specific content</p>\n</sem-reader>`,
};

interface SemtextSnippetPaletteProps {
  onInsert: (snippet: string) => void;
}

export default function SemtextSnippetPalette({
  onInsert,
}: SemtextSnippetPaletteProps) {
  const items = useMemo(
    () =>
      SEMTEXT_CORE_BLOCK_TAGS.map((tag) => ({
        tag,
        snippet: SNIPPETS[tag] ?? `<${tag}>\n</${tag}>`,
      })),
    [],
  );

  return (
    <div className="semtext-snippet-palette" aria-label="SemText snippets">
      {items.map(({ tag, snippet }) => (
        <button
          key={tag}
          type="button"
          className="semtext-snippet-button"
          title={snippet}
          onClick={() => onInsert(snippet)}
        >
          {tag.replace("sem-", "")}
        </button>
      ))}
      <span className="semtext-snippet-version">wl v{SEMTEXT_SPEC_VERSION}</span>
    </div>
  );
}
