"use client";

import Link from "next/link";
import { useState } from "react";
import { nav, primaryCta } from "@/lib/site";
import { Button } from "./ui";

function Logo() {
  return (
    <Link href="/" className="group flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/logo/mark-cream-navy.svg"
        alt=""
        width={40}
        height={40}
        className="h-10 w-10"
      />
      <span className="flex flex-col leading-none">
        <span className="font-label text-base font-medium text-cream">
          Growth by the Numbers
        </span>
      </span>
    </Link>
  );
}

export function SiteNav() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-50 border-b border-cream/10 bg-stage/95 backdrop-blur-md">
      <nav className="mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-3.5 sm:px-8">
        <Logo />
        <div className="hidden items-center gap-8 lg:flex">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="whitespace-nowrap text-base font-medium text-cream/75 transition-colors hover:text-cream"
            >
              {item.label}
            </Link>
          ))}
        </div>
        <div className="hidden items-center gap-5 lg:flex">
          <Link
            href="/login"
            className="whitespace-nowrap text-base font-medium text-cream/75 transition-colors hover:text-cream"
          >
            Client Login
          </Link>
          <Button href={primaryCta.href} variant="onDark" className="min-h-11 py-2">
            {primaryCta.label}
          </Button>
        </div>
        <button
          type="button"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="site-menu"
          onClick={() => setOpen((v) => !v)}
          className="grid h-11 w-11 place-items-center rounded-md border border-cream/25 text-cream lg:hidden"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none">
            <path
              d={open ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"}
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </nav>
      {open ? (
        <div id="site-menu" className="border-t border-cream/10 bg-stage lg:hidden">
          <div className="space-y-1 px-5 py-4">
            {nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="block rounded-lg px-3 py-3 text-lg font-medium text-cream hover:bg-white/5"
              >
                {item.label}
              </Link>
            ))}
            <Link
              href="/login"
              onClick={() => setOpen(false)}
              className="block rounded-lg px-3 py-3 text-lg font-medium text-cream hover:bg-white/5"
            >
              Client Login
            </Link>
            <Button href={primaryCta.href} variant="onDark" className="mt-2 w-full">
              {primaryCta.label}
            </Button>
          </div>
        </div>
      ) : null}
    </header>
  );
}
