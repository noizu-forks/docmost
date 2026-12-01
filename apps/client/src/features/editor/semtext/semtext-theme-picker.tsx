/**
 * Theme picker fed by /semtext-assets/themes.json (served by the fork's
 * static mount). Falls back to the default theme when the list is
 * unavailable (e.g. dev server without the proxy).
 */
import { useEffect, useState } from "react";
import { Select } from "@mantine/core";

interface SemtextThemePickerProps {
  value: string | null;
  onChange: (theme: string | null) => void;
}

export default function SemtextThemePicker({
  value,
  onChange,
}: SemtextThemePickerProps) {
  const [themes, setThemes] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch("/semtext-assets/themes.json")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.themes)) {
          setThemes(data.themes.filter((t: unknown) => typeof t === "string" && t !== "_default"));
        }
      })
      .catch(() => {
        // picker degrades to default-only; no chrome breakage
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Select
      size="xs"
      w={200}
      placeholder="Follow app scheme"
      label="Theme"
      clearable
      data={themes}
      value={value}
      onChange={(v) => onChange(v || null)}
    />
  );
}
