/**
 * Live SemText preview: renders the (debounced) source into a scoped
 * `.semtext-root` container, runs the runtime enhance pass after each change,
 * and shows a warning banner when the source contains non-whitelisted tags.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert } from "@mantine/core";
import { useMantineColorScheme } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { renderSemtext, findNonWhitelistedTags } from "./semtext-runtime";
import { SEMTEXT_SPEC_VERSION } from "./semtext-whitelist.gen";
import { ensureSemtextAssets } from "./semtext-assets";

interface SemtextPreviewProps {
  source: string;
  /** Explicit per-page theme override; null = follow the app color scheme. */
  theme: string | null;
}

export default function SemtextPreview({ source, theme }: SemtextPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [assetsReady, setAssetsReady] = useState(false);
  const [assetsError, setAssetsError] = useState<string | null>(null);
  const { colorScheme } = useMantineColorScheme();

  // No explicit theme -> follow Docmost's scheme and react to live switches.
  const effectiveTheme =
    theme ?? (colorScheme === "dark" ? "nocturne-console" : "minimal-tech-light");

  useEffect(() => {
    let cancelled = false;
    ensureSemtextAssets()
      .then(() => {
        if (!cancelled) setAssetsReady(true);
      })
      .catch((err) => {
        if (!cancelled) setAssetsError(err?.message ?? "assets failed to load");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const unknownTags = useMemo(
    () => findNonWhitelistedTags(source),
    [source],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !assetsReady) return;
    renderSemtext(container, source, effectiveTheme);
    // re-enhance on theme change too (attributes drive CSS + runtime state)
  }, [source, effectiveTheme, assetsReady]);

  if (assetsError) {
    return (
      <Alert color="red" icon={<IconAlertTriangle size={16} />} title="SemText preview unavailable">
        {assetsError}
      </Alert>
    );
  }

  return (
    <div className="semtext-preview-pane" style={{ overflow: "auto", height: "100%" }}>
      {unknownTags.length > 0 && (
        <Alert color="yellow" icon={<IconAlertTriangle size={16} />} title="Non-whitelisted elements" mb="sm">
          {unknownTags.map((t) => (
            <code key={t}>{`<${t}>`}</code>
          ))}{" "}
          are outside the SemText whitelist (v{SEMTEXT_SPEC_VERSION}); saving will be rejected.
        </Alert>
      )}
      <div ref={containerRef} className="semtext-root" />
    </div>
  );
}
