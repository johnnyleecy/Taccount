/**
 * 統一 Button 元件（對應 Figma「Components · Button」）
 * Variant：primary（每頁唯一主要動作）/ secondary / ghost（表格低風險）/ danger（破壞性，配確認 modal）/ dangerSolid（modal 最終確認）
 * 永遠保留文字 label；loading 時 disable 並喺同一位置顯示 spinner + 文字。
 */
import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "dangerSolid";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "inline-flex items-center justify-center gap-2 rounded-lg font-medium text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed";

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-blue-600 text-white hover:bg-blue-700 disabled:bg-blue-300 disabled:text-white",
  secondary:
    "bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 hover:border-slate-400 disabled:bg-slate-100 disabled:text-slate-400 disabled:border-slate-200",
  ghost:
    "text-blue-600 hover:bg-blue-50 hover:text-blue-700 disabled:text-slate-400 disabled:hover:bg-transparent",
  danger:
    "bg-white text-red-600 border border-red-300 hover:bg-red-50 hover:text-red-700 hover:border-red-400 disabled:bg-slate-50 disabled:text-slate-400 disabled:border-slate-200",
  dangerSolid:
    "bg-red-600 text-white hover:bg-red-700 disabled:bg-red-200 disabled:text-white",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "px-2.5 py-1.5 text-sm min-h-8",
  md: "px-4 py-2 text-sm min-h-10 max-sm:min-h-11",
  lg: "px-6 py-2.5 text-sm min-h-11",
};

export function buttonClasses(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  className = "",
): string {
  return `${BASE} ${VARIANTS[variant]} ${SIZES[size]} ${className}`.trim();
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  icon,
  disabled,
  className = "",
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={buttonClasses(variant, size, className)}
      {...rest}
    >
      {loading ? <Spinner /> : icon}
      {children}
    </button>
  );
}

type ButtonLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
};

/** 同 Button 一樣外觀嘅 Link（導航用，例如「前往分錄列表」） */
export function ButtonLink({
  href,
  variant = "secondary",
  size = "md",
  icon,
  className = "",
  children,
  ...rest
}: ButtonLinkProps) {
  return (
    <Link
      href={href}
      className={buttonClasses(variant, size, className)}
      {...rest}
    >
      {icon}
      {children}
    </Link>
  );
}
