/**
 * CodeMirror 6 source editor for SemText HTML. StreamLanguage tokenizes
 * sem-* tag names, attribute names and attribute values; everything else is
 * plain text. Controlled component: value flows in via a State.Effect when
 * the prop changes (e.g. snippet insertion), edits flow out through onChange.
 */
import { useEffect, useRef } from "react";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  StreamLanguage,
  syntaxHighlighting,
  HighlightStyle,
} from "@codemirror/language";
import { tags as lezerTags } from "@lezer/highlight";

const semtextHighlightStyle = HighlightStyle.define([
  { tag: lezerTags.tagName, color: "#7c3aed", fontWeight: "600" },
  { tag: lezerTags.attributeName, color: "#2563eb" },
  { tag: lezerTags.attributeValue, color: "#059669" },
]);

interface SemtextStreamState {
  inTag: boolean;
}

const semtextStreamParser = StreamLanguage.define<SemtextStreamState>({
  name: "semtext",
  startState(): SemtextStreamState {
    return { inTag: false };
  },
  token(stream, state): string | null {
    if (stream.eatSpace()) return null;

    if (state.inTag) {
      if (stream.match(/"[^"]*"|'[^']*'/)) {
        return "attributeValue";
      }
      if (stream.match(/[a-zA-Z_:][-a-zA-Z0-9_:.]*/)) {
        return "attributeName";
      }
      if (stream.eat(">")) {
        state.inTag = false;
        return null;
      }
      stream.next();
      return null;
    }

    // outside a tag
    if (stream.match(/<!--/)) {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.match(/<\/?sem-[a-z0-9-]+/i)) {
      state.inTag = true;
      return "tagName";
    }
    if (stream.peek() === "<") {
      // plain HTML tag: consume to '>' (or to end-of-line for comments)
      stream.next();
      if (stream.match(/!--/)) {
        stream.skipToEnd();
        return "comment";
      }
      stream.eatWhile(/[^\n>]/);
      if (stream.peek() === ">") stream.next();
      return "tagName";
    }
    stream.eatWhile(/[^\n<]/);
    return null;
  },
});

interface SemtextSourceEditorProps {
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  height?: string;
}

export default function SemtextSourceEditor({
  value,
  onChange,
  readOnly = false,
  height = "100%",
}: SemtextSourceEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!hostRef.current) return;

    const view = new EditorView({
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          semtextStreamParser,
          syntaxHighlighting(semtextHighlightStyle),
          EditorView.editable.of(!readOnly),
          EditorView.lineWrapping,
          EditorView.theme({
            "&": { height, fontSize: "13px" },
            ".cm-scroller": { overflow: "auto", fontFamily: "monospace" },
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              onChangeRef.current(update.state.doc.toString());
            }
          }),
        ],
      }),
      parent: hostRef.current,
    });

    viewRef.current = view;
    return () => view.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, height]);

  // external value sync (snippet inserts, saves, resets)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: {
          from: 0,
          to: current.length,
          insert: value,
        },
      });
    }
  }, [value]);

  return <div ref={hostRef} className="semtext-source-editor" />;
}
