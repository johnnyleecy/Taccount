"use client";

import { useSyncExternalStore, type ReactNode } from "react";

const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

/**
 * 只喺瀏覽器 mount 之後才 render children（server HTML 唔包含）。
 * 用途：避免瀏覽器 extension 喺 hydrate 前改寫表單 DOM（例如注入密碼管理器圖示）
 * 導致 React hydration mismatch / dev overlay 重載。
 */
export function ClientOnly({
  children,
  fallback = null,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const mounted = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
  return <>{mounted ? children : fallback}</>;
}
