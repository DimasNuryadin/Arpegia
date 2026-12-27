"use client";

import React, {
  createContext,
  useContext,
  useCallback,
  useMemo,
  useSyncExternalStore,
} from "react";
import {
  DEFAULT_LOCALE,
  LANGUAGE_STORAGE_KEY,
  MESSAGES,
  isValidLocale,
  type Locale,
  type TranslationBundle,
} from "../lib/i18n";

const LANGUAGE_CHANGE_EVENT = "arpegia-lang-change";

function readClientLocale(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (isValidLocale(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage access restrictions
  }
  return DEFAULT_LOCALE;
}

function applyLocale(next: Locale): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
  } catch {
    // Ignore storage write errors
  }
  if (typeof document !== "undefined") {
    document.documentElement.lang = next;
  }
  window.dispatchEvent(new CustomEvent<Locale>(LANGUAGE_CHANGE_EVENT, { detail: next }));
}

function subscribeLocale(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handleStorage = (e: StorageEvent) => {
    if (e.key === LANGUAGE_STORAGE_KEY && isValidLocale(e.newValue)) {
      if (typeof document !== "undefined") {
        document.documentElement.lang = e.newValue;
      }
      onStoreChange();
    }
  };
  window.addEventListener(LANGUAGE_CHANGE_EVENT, onStoreChange);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(LANGUAGE_CHANGE_EVENT, onStoreChange);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerLocaleSnapshot(): Locale {
  return DEFAULT_LOCALE;
}

interface LanguageContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: TranslationBundle;
}

const LanguageContext = createContext<LanguageContextValue | undefined>(
  undefined
);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const locale = useSyncExternalStore(
    subscribeLocale,
    readClientLocale,
    getServerLocaleSnapshot
  );

  const setLocale = useCallback((next: Locale) => {
    applyLocale(next);
  }, []);

  const toggleLocale = useCallback(() => {
    const next: Locale = readClientLocale() === "en" ? "id" : "en";
    applyLocale(next);
  }, []);

  const value = useMemo<LanguageContextValue>(
    () => ({
      locale,
      setLocale,
      toggleLocale,
      t: MESSAGES[locale],
    }),
    [locale, setLocale, toggleLocale]
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error("useLanguage must be used within a LanguageProvider");
  }
  return ctx;
}
