/**
 * SemText split-pane editor: CodeMirror source + live scoped preview, REST
 * saves (last-write-wins), solo-mode banner, dirty indicator, theme picker
 * and whitelist snippet palette.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Divider,
  Group,
  SegmentedControl,
  Stack,
  Text,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconAlertTriangle,
  IconDeviceFloppy,
  IconInfoCircle,
} from "@tabler/icons-react";
import SemtextSourceEditor from "./semtext-source-editor";
import SemtextPreview from "./semtext-preview";
import SemtextSnippetPalette from "./semtext-snippet-palette";
import SemtextThemePicker from "./semtext-theme-picker";
import {
  getSemtextSource,
  putSemtextSource,
} from "./semtext-api";

const SAVE_DEBOUNCE_MS = 500;
const VIEW_MODE_KEY = "semtext-view-mode";

type SemtextViewMode = "code" | "split" | "render";
const VIEW_MODES: { label: string; value: SemtextViewMode }[] = [
  { label: "Code", value: "code" },
  { label: "Split", value: "split" },
  { label: "Render", value: "render" },
];

function loadViewMode(): SemtextViewMode {
  try {
    const stored = localStorage.getItem(VIEW_MODE_KEY);
    return stored === "code" || stored === "render" ? stored : "split";
  } catch {
    return "split";
  }
}

function saveViewMode(mode: SemtextViewMode): void {
  try {
    localStorage.setItem(VIEW_MODE_KEY, mode);
  } catch {
    // storage unavailable — view mode stays session-only
  }
}

interface SemtextEditorProps {
  pageId: string;
  editable: boolean;
}

export default function SemtextEditor({
  pageId,
  editable,
}: SemtextEditorProps) {
  const [source, setSource] = useState<string | null>(null);
  const [savedSource, setSavedSource] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [theme, setTheme] = useState<string | null>(() => {
    try {
      return localStorage.getItem(`semtext-theme:${pageId}`);
    } catch {
      return null;
    }
  });

  const [viewMode, setViewMode] = useState<SemtextViewMode>(loadViewMode);

  const handleViewModeChange = useCallback((next: string) => {
    const mode = next as SemtextViewMode;
    setViewMode(mode);
    saveViewMode(mode);
  }, []);

  const debouncedSource = useDebouncedSource(source, SAVE_DEBOUNCE_MS);
  const sourceRef = useRef(source);
  sourceRef.current = source;

  useEffect(() => {
    let cancelled = false;
    getSemtextSource(pageId)
      .then((res) => {
        if (cancelled) return;
        setSource(res.source);
        setSavedSource(res.source);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err?.response?.status === 403
            ? "You do not have permission to view this page."
            : err?.message ?? "Failed to load the page source.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pageId]);

  const isDirty = useMemo(
    () => source !== null && savedSource !== null && source !== savedSource,
    [source, savedSource],
  );

  const save = useCallback(async () => {
    const current = sourceRef.current;
    if (current === null || saving) return;
    setSaving(true);
    try {
      const res = await putSemtextSource(pageId, current);
      setSavedSource(res.source);
      notifications.show({
        message: "Page saved",
        color: "green",
      });
    } catch (err: any) {
      notifications.show({
        message: err?.response?.data?.message
          ?? err?.message
          ?? "Save failed",
        color: "red",
      });
    } finally {
      setSaving(false);
    }
  }, [pageId, saving]);

  // Ctrl/Cmd+S
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  const insertSnippet = useCallback((snippet: string) => {
    setSource((prev) => (prev ?? "") + (prev && !prev.endsWith("\n") ? "\n" : "") + snippet + "\n");
  }, []);

  const handleThemeChange = useCallback((next: string | null) => {
    setTheme(next);
    try {
      if (next) {
        localStorage.setItem(`semtext-theme:${pageId}`, next);
      } else {
        localStorage.removeItem(`semtext-theme:${pageId}`);
      }
    } catch {
      // storage unavailable — theme stays session-only
    }
  }, [pageId]);

  if (loadError) {
    return (
      <Alert color="red" icon={<IconAlertTriangle size={16} />} title="SemText editor">
        {loadError}
      </Alert>
    );
  }

  if (source === null) {
    return <Text c="dimmed">Loading SemText editor…</Text>;
  }

  return (
    <Stack gap="sm" className="semtext-editor">
      <Alert color="blue" icon={<IconInfoCircle size={16} />}>
        Solo mode — this page doesn&apos;t support collaborative editing. Saves are last-write-wins.
      </Alert>

      {!editable && (
        <Alert color="yellow" icon={<IconAlertTriangle size={16} />}>
          You have read-only access to this page.
        </Alert>
      )}

      <Group gap="sm" align="flex-end">
        <SegmentedControl
          size="xs"
          data={VIEW_MODES}
          value={viewMode}
          onChange={handleViewModeChange}
        />
        <SemtextThemePicker value={theme} onChange={handleThemeChange} />
        <SemtextSnippetPalette onInsert={insertSnippet} />
        <Group gap="xs" ml="auto">
          {isDirty && (
            <Text size="sm" c="orange">Unsaved changes</Text>
          )}
          <Button
            size="compact-sm"
            leftSection={<IconDeviceFloppy size={14} />}
            onClick={save}
            loading={saving}
            disabled={!editable || !isDirty}
          >
            Save
          </Button>
        </Group>
      </Group>

      <div
        className="semtext-split"
        style={{ display: "flex", gap: 12, height: "70vh" }}
      >
        {viewMode !== "render" && (
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
            <SemtextSourceEditor value={source} onChange={setSource} readOnly={!editable} />
          </div>
        )}
        {viewMode === "split" && <Divider orientation="vertical" />}
        {viewMode !== "code" && (
          <div style={{ flex: 1, minWidth: 0 }}>
            <SemtextPreview source={debouncedSource ?? source} theme={theme} />
          </div>
        )}
      </div>
    </Stack>
  );
}

function useDebouncedSource(value: string | null, delayMs: number): string | null {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
