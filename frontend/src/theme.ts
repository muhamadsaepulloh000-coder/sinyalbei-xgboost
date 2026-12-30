export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "sinyalbei-theme";
export const THEME_CHANGE_EVENT = "sinyalbei-theme-change";
export const THEME_PREF_EVENT = "sinyalbei-theme-pref";

export function getThemePreference(): ThemePreference {
  if (typeof window === "undefined") return "dark";
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch {
    // storage may be unavailable
  }
  return "dark";
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (typeof window === "undefined") return "dark";
  if (preference === "system") {
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }
  return preference;
}

export function applyResolvedTheme(theme: ResolvedTheme): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.colorScheme = theme;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: theme }));
  }
}

export function applyThemePreference(preference: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference);
  applyResolvedTheme(resolved);
  return resolved;
}

export function setThemePreference(preference: ThemePreference): ResolvedTheme {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, preference);
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new CustomEvent(THEME_PREF_EVENT, { detail: preference }));
  }
  return applyThemePreference(preference);
}

export function cycleThemePreference(current: ThemePreference): ThemePreference {
  return current === "dark" ? "light" : "dark";
}

export function nextResolvedForPreference(preference: ThemePreference): ResolvedTheme {
  return resolveTheme(preference);
}
