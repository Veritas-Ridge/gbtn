import Link from "next/link";
import type { ReactNode } from "react";

export function Container({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`mx-auto w-full max-w-7xl px-5 sm:px-8 ${className}`}>
      {children}
    </div>
  );
}

export function Section({
  children,
  className = "",
  id,
}: {
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`py-16 sm:py-36 ${className}`}>
      {children}
    </section>
  );
}

/** Pass `dark` on navy sections: base steel on navy is under 4.5:1 contrast. */
export function Eyebrow({
  children,
  dark = false,
}: {
  children: ReactNode;
  dark?: boolean;
}) {
  return (
    <span
      className={`block text-lg font-medium italic ${
        dark ? "text-steel-bright" : "text-steel"
      }`}
    >
      {children}
    </span>
  );
}

export function Button({
  children,
  href,
  variant = "primary",
  className = "",
  download = false,
}: {
  children: ReactNode;
  href: string;
  /** The href is a file to save, not a page to visit. */
  download?: boolean;
  variant?: "primary" | "profit" | "onDark" | "secondary" | "ghost" | "light";
  className?: string;
}) {
  const base =
    "font-label group/btn inline-flex min-h-12 items-center justify-center gap-2 rounded-md px-6 py-3 text-base font-medium tracking-[0.01em] transition-[transform,background-color,border-color,filter] duration-200 active:translate-y-0 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-steel focus-visible:ring-offset-2";
  const variants: Record<string, string> = {
    primary:
      "bg-gradient-brand text-cream ring-soft hover:brightness-110 hover:-translate-y-0.5",
    // The Gut Check on light surfaces. One green button per view.
    profit:
      "bg-profit text-white ring-soft hover:bg-profit-hover hover:-translate-y-0.5",
    // The primary action on a navy section, where navy "primary" disappears.
    onDark:
      "bg-cream text-navy ring-soft hover:bg-white hover:-translate-y-0.5",
    secondary:
      "bg-navy text-cream hover:brightness-110 hover:-translate-y-0.5",
    ghost:
      "text-ink border border-stone hover:border-navy-2 hover:text-navy-2 bg-white",
    light:
      "bg-stage/70 text-cream border border-cream/40 backdrop-blur-md hover:border-cream hover:bg-stage/90",
  };
  const classes = `${base} ${variants[variant]} ${className}`;
  if (download) {
    return (
      <a href={href} download className={classes}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={classes}>
      {children}
    </Link>
  );
}

/** The button that sends a form. Every public form uses this one. */
export const submitCls =
  "font-label inline-flex min-h-12 items-center justify-center rounded-md bg-profit px-6 py-3 text-base font-medium text-white ring-soft transition-all duration-200 hover:-translate-y-0.5 hover:bg-profit-hover disabled:opacity-60 disabled:hover:translate-y-0";

export function Arrow({ className = "" }: { className?: string }) {
  return (
    <svg
      className={`h-4 w-4 transition-transform duration-200 group-hover/btn:translate-x-1 ${className}`}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3 8h10M9 4l4 4-4 4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Check({ className = "" }: { className?: string }) {
  return (
    <svg
      className={`h-5 w-5 shrink-0 ${className}`}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="10" fill="currentColor" opacity="0.12" />
      <path
        d="M6 10.5l2.5 2.5L14 7.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  intro,
  align = "left",
  dark = false,
}: {
  eyebrow?: string;
  title: ReactNode;
  intro?: ReactNode;
  align?: "left" | "center";
  dark?: boolean;
}) {
  return (
    <div
      className={`max-w-3xl ${align === "center" ? "mx-auto text-center" : ""}`}
    >
      {eyebrow ? <Eyebrow dark={dark}>{eyebrow}</Eyebrow> : null}
      <h2
        className={`text-balance text-[2.1rem] font-semibold leading-[1.08] tracking-[-0.02em] sm:text-5xl ${eyebrow ? "mt-3" : ""} ${
          dark ? "text-cream" : "text-navy-2"
        }`}
      >
        {title}
      </h2>
      {intro ? (
        <p
          className={`mt-5 max-w-2xl text-lg leading-relaxed ${align === "center" ? "mx-auto" : ""} ${
            dark ? "text-cream/70" : "text-muted"
          }`}
        >
          {intro}
        </p>
      ) : null}
    </div>
  );
}

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-lg border border-line bg-white p-7 ring-card ${className}`}
    >
      {children}
    </div>
  );
}
