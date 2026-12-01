/**
 * Readonly SemText viewer: scoped rendering of the page source with no editor
 * chrome. Fetches the source via the REST API (requires view permission).
 */
import { useEffect, useState } from "react";
import { Alert, Loader, Stack } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { getSemtextSource } from "./semtext-api";
import SemtextPreview from "./semtext-preview";

interface SemtextReadonlyViewerProps {
  pageId: string;
  theme?: string | null;
}

export default function SemtextReadonlyViewer({
  pageId,
  theme = null,
}: SemtextReadonlyViewerProps) {
  const [source, setSource] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getSemtextSource(pageId)
      .then((res) => {
        if (!cancelled) setSource(res.source);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.response?.status === 403 ? "You do not have access to this page source." : err?.message ?? "Failed to load");
      });
    return () => {
      cancelled = true;
    };
  }, [pageId]);

  if (error) {
    return (
      <Alert color="red" icon={<IconAlertTriangle size={16} />} title="SemText page">
        {error}
      </Alert>
    );
  }

  if (source === null) {
    return <Loader size="sm" />;
  }

  return (
    <Stack gap="sm">
      <SemtextPreview source={source} theme={theme} />
    </Stack>
  );
}
