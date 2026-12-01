/**
 * Paste guard (phase 1d): SemText markup pasted into a markdown/TipTap page
 * would be silently mangled by the PM schema. Detect sem-* elements in the
 * pasted HTML, strip them (unwrapping their children), insert the cleaned
 * content, and warn instead of letting the mangling happen quietly.
 */
import { Editor } from "@tiptap/core";
import { notifications } from "@mantine/notifications";

const SEM_ELEMENT_RE = /<sem-[a-z0-9-]+[\s>/]/i;

function unwrapSemElements(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  let removed = 0;
  doc.body.querySelectorAll("*").forEach((el) => {
    if (el.tagName.toLowerCase().startsWith("sem-")) {
      removed++;
      const parent = el.parentNode;
      if (parent) {
        while (el.firstChild) {
          parent.insertBefore(el.firstChild, el);
        }
        el.remove();
      }
    }
  });
  return removed > 0 ? doc.body.innerHTML : html;
}

export function stripSemtextFromPaste(
  editor: Editor,
  event: ClipboardEvent,
): boolean {
  const html = event.clipboardData?.getData("text/html");
  if (!html || !SEM_ELEMENT_RE.test(html)) {
    return false;
  }

  event.preventDefault();

  const cleaned = unwrapSemElements(html);
  if (cleaned) {
    editor.commands.insertContent(cleaned);
  }

  // eslint-disable-next-line no-console
  console.warn(
    "[semtext] SemText elements detected in pasted content and stripped; paste into a SemText page to keep them.",
  );
  notifications.show({
    title: "SemText content removed",
    message:
      "The paste contained SemText elements, which this markdown page cannot display. The surrounding content was kept.",
    color: "yellow",
  });
  return true;
}
