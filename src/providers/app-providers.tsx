"use client";

import { Toaster } from "sonner";

import { FlashToastListener } from "@/common/components/FlashToastListener";
import { QueryProvider } from "@/providers/query-provider";
import { LocaleProvider } from "@/providers/locale-provider";
import { ThemeProvider, useTheme } from "@/providers/theme-provider";

// Look lives in globals.css ("Toasts"); theme keeps sonner in step with dark mode.
function ThemedToaster() {
  const { theme } = useTheme();
  return <Toaster closeButton position="top-center" theme={theme} />;
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <QueryProvider>
      <ThemeProvider>
        <LocaleProvider>
          {children}
          <FlashToastListener />
          <ThemedToaster />
        </LocaleProvider>
      </ThemeProvider>
    </QueryProvider>
  );
}
