import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { ThemeContext, useTheme, type Theme } from "@/hooks/use-theme";
import { useAppStore } from "@/store";

interface ThemeProviderProps {
  children: ReactNode;
  darkModeClass?: string;
}

export const ThemeProvider = ({
  children,
  darkModeClass = "dark-mode",
}: ThemeProviderProps) => {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    window.document.documentElement.classList.toggle(
      darkModeClass,
      theme === "dark",
    );
  }, [theme, darkModeClass]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function AccountThemeSync() {
  const authStatus = useAppStore((state) => state.authStatus);
  const darkMode = useAppStore((state) => state.settings.darkMode);
  const { setTheme } = useTheme();

  useEffect(() => {
    setTheme(authStatus === "authenticated" && darkMode ? "dark" : "light");
  }, [authStatus, darkMode, setTheme]);

  return null;
}
