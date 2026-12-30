import { useCallback, useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import {
  THEME_CHANGE_EVENT,
  THEME_PREF_EVENT,
  applyThemePreference,
  cycleThemePreference,
  getThemePreference,
  resolveTheme,
  setThemePreference,
  type ThemePreference,
} from "../theme";

interface ThemeToggleProps {
  compact?: boolean;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ compact = false }) => {
  const [preference, setPreference] = useState<ThemePreference>(getThemePreference);
  const [resolved, setResolved] = useState<"light" | "dark">(() => resolveTheme(preference));

  useEffect(() => {
    setResolved(applyThemePreference(preference));
  }, [preference]);

  useEffect(() => {
    if (preference !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => setResolved(applyThemePreference("system"));
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [preference]);

  useEffect(() => {
    const onPref = (event: Event) => {
      const detail = (event as CustomEvent<ThemePreference>).detail;
      if (detail === "light" || detail === "dark" || detail === "system") {
        setPreference(detail);
      }
    };
    const onTheme = (event: Event) => {
      const detail = (event as CustomEvent<"light" | "dark">).detail;
      if (detail === "light" || detail === "dark") setResolved(detail);
    };
    window.addEventListener(THEME_PREF_EVENT, onPref);
    window.addEventListener(THEME_CHANGE_EVENT, onTheme);
    return () => {
      window.removeEventListener(THEME_PREF_EVENT, onPref);
      window.removeEventListener(THEME_CHANGE_EVENT, onTheme);
    };
  }, []);

  const toggle = useCallback(() => {
    const next = cycleThemePreference(preference);
    setThemePreference(next);
  }, [preference]);

  const isDark = resolved === "dark";
  const label = isDark ? "Mode Gelap" : "Mode Terang";

  if (compact) {
    return (
      <button
        type="button"
        className="theme-pill-toggle"
        aria-label={`Ubah tema (saat ini: ${label})`}
        title={`Ubah ke ${isDark ? "mode terang" : "mode gelap"}`}
        onClick={toggle}
      >
        <span className={`theme-pill-thumb ${isDark ? "is-dark" : "is-light"}`} aria-hidden="true">
          {isDark ? <Moon size={13} /> : <Sun size={13} />}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={`Ubah tema (saat ini: ${label})`}
      title={`Ubah ke ${isDark ? "mode terang" : "mode gelap"}`}
      onClick={toggle}
    >
      {isDark ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
      <span>{isDark ? "Mode Terang" : "Mode Gelap"}</span>
    </button>
  );
};

export { setThemePreference };
