"use client";

import { useSyncExternalStore } from "react";

const STORAGE_KEY = "taccounts_onboarding_v1";

export type OnboardingState = {
  reportViewed: boolean;
  verifyRan: boolean;
};

const DEFAULT_STATE: OnboardingState = {
  reportViewed: false,
  verifyRan: false,
};

const listeners = new Set<() => void>();

function parse(raw: string): OnboardingState {
  if (!raw) return DEFAULT_STATE;
  try {
    const data = JSON.parse(raw) as Partial<OnboardingState>;
    return {
      reportViewed: data.reportViewed === true,
      verifyRan: data.verifyRan === true,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function readRaw(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function markOnboardingStep(step: "reportViewed" | "verifyRan") {
  try {
    const next = { ...parse(readRaw()), [step]: true };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    notify();
  } catch {
    // 私密視窗或停用 storage 時忽略，唔影響主流程
  }
}

export function useOnboardingState(): OnboardingState {
  const raw = useSyncExternalStore(
    subscribe,
    readRaw,
    () => "",
  );
  return parse(raw);
}
