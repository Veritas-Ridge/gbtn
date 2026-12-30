"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { reviewCalendar, site } from "@/lib/site";
import { AttributionField } from "./attribution";
import { Check } from "./ui";
import {
  submitGutCheckAction,
  type GutCheckState,
} from "@/app/(marketing)/gut-check/actions";
import {
  GUT_CHECK,
  INDUSTRIES,
  REVENUE_BANDS,
  DELIVERY_HEADACHES,
  OWNER_GOALS,
  BOOKKEEPERS,
  ACCOUNTING_SYSTEMS,
  FEATURE_PREFERENCES,
} from "@/lib/gut-check";
import { submitCls } from "@/components/ui";
import { countOnce, hasCounted } from "@/lib/count";

const initial: GutCheckState = {};

const field =
  "field min-h-12 w-full px-4 text-base";
const labelCls = "mb-1.5 block text-sm font-medium text-ink";
const hintCls = "font-normal text-caption";

function Label({ htmlFor, children, optional }: { htmlFor: string; children: ReactNode; optional?: boolean }) {
  return (
    <label htmlFor={htmlFor} className={labelCls}>
      {children}
      {optional ? <span className={hintCls}> (optional)</span> : null}
    </label>
  );
}

function Group({ title, intro, first, children }: { title: string; intro: string; first?: boolean; children: ReactNode }) {
  return (
    <fieldset className={first ? "grid gap-4" : "grid gap-4 border-t border-line pt-8"}>
      <legend className="contents">
        <span className="block text-lg font-bold tracking-tight text-ink">{title}</span>
      </legend>
      <p className="-mt-2 text-sm text-muted">{intro}</p>
      {children}
    </fieldset>
  );
}

function Select({ id, options, required }: { id: string; options: readonly { value: string; label: string }[]; required?: boolean }) {
  return (
    <select id={id} name={id} className={field} defaultValue="" required={required}>
      <option value="" disabled={required}>
        Select one
      </option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function GutCheckForm() {
  const [state, action, pending] = useActionState(submitGutCheckAction, initial);
  const [system, setSystem] = useState("");
  const extraRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (!state.ok) return;
    countOnce("Gut Check sent");
    if (hasCounted("Own numbers entered")) countOnce("Gut Check sent after own numbers");
  }, [state.ok]);

  // A browser can't focus an invalid field inside a closed <details>, so the
  // submit button would silently do nothing. Open the section first.
  const revealInvalid = (e: FormEvent<HTMLFormElement>) => {
    const extra = extraRef.current;
    if (extra && extra.contains(e.target as Node)) extra.open = true;
  };

  if (state.ok) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-brand-200 bg-brand-50/60 p-10 text-center">
        <div className="grid h-12 w-12 place-items-center rounded-full bg-gradient-brand text-white">
          <Check className="text-white" />
        </div>
        <h3 className="mt-4 text-lg font-bold text-ink">Your {GUT_CHECK.name} is in. Now pick a time.</h3>
        <p className="mt-2 max-w-md text-sm text-muted">
          Book your free 30 minute review. We&apos;ll email you a private login right after, where you can connect your
          books and systems or upload files, so your {GUT_CHECK.name} is ready when we talk.
        </p>
        <a
          href={state.booking ? reviewCalendar(state.booking.name, state.booking.email) : site.founder.calendly}
          onClick={() => countOnce("Gut Check review calendar opened")}
          className={`mt-6 ${submitCls}`}
        >
          Book my review
        </a>
        <p className="mt-4 max-w-md text-sm text-muted">
          Keep the same email when you book. Questions? Reach us at{" "}
          <a
            href={`mailto:${site.founder.email}`}
            className="font-medium text-brand-700 underline-offset-4 hover:underline"
          >
            {site.founder.email}
          </a>
          .
        </p>
      </div>
    );
  }

  return (
    <form action={action} onInvalidCapture={revealInvalid} className="grid gap-8">
      <AttributionField />
      <div className="hidden" aria-hidden="true">
        <label htmlFor="website">Website</label>
        <input id="website" name="website" tabIndex={-1} autoComplete="off" />
      </div>

      <Group first title="The basics" intro="About two minutes. Your books fill in the real numbers later.">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="name">Your name</Label>
            <input id="name" name="name" required autoComplete="name" className={field} placeholder="Jane Owner" />
          </div>
          <div>
            <Label htmlFor="businessName">Business name</Label>
            <input id="businessName" name="businessName" required autoComplete="organization" className={field} placeholder="Your Company, Inc." />
          </div>
          <div>
            <Label htmlFor="email">Email</Label>
            <input id="email" name="email" type="email" required autoComplete="email" className={field} placeholder="jane@company.com" />
          </div>
          <div>
            <Label htmlFor="phone" optional>Phone</Label>
            <input id="phone" name="phone" type="tel" autoComplete="tel" className={field} placeholder="(555) 555 0123" />
          </div>
          <div>
            <Label htmlFor="industry">Your industry</Label>
            <Select id="industry" options={INDUSTRIES} required />
          </div>
          <div>
            <Label htmlFor="revenueBand">Annual revenue</Label>
            <Select id="revenueBand" options={REVENUE_BANDS} required />
          </div>
        </div>
        <div>
          <Label htmlFor="sleeplessNumber" optional>The one number that keeps you up at night</Label>
          <input id="sleeplessNumber" name="sleeplessNumber" className={field} placeholder="Cash in the bank on payroll Friday" />
        </div>
        <div>
          <Label htmlFor="heardFrom" optional>How did you hear about us?</Label>
          <input id="heardFrom" name="heardFrom" maxLength={200} className={field} placeholder="A friend, LinkedIn, Google, a podcast…" />
        </div>
        <div>
          <p className={labelCls}>How would you like to be featured?</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {FEATURE_PREFERENCES.map((o, i) => (
              <label
                key={o.value}
                className="flex cursor-pointer flex-col gap-1 rounded-xl border border-line bg-white p-4 text-sm has-[:checked]:border-brand-400 has-[:checked]:ring-2 has-[:checked]:ring-brand-100"
              >
                <span className="flex items-center gap-2 font-medium text-ink">
                  <input type="radio" name="featurePreference" value={o.value} required={i === 0} className="accent-brand-700" />
                  {o.label}
                </span>
                <span className="text-muted">{o.detail}</span>
              </label>
            ))}
          </div>
        </div>
      </Group>

      <details ref={extraRef} className="group rounded-2xl border border-line bg-paper-soft/60 p-5 sm:p-6">
        <summary className="cursor-pointer text-sm font-semibold text-ink">
          Want a sharper score? Add more detail
          <span className="mt-1 block font-normal text-muted">
            Every question in here is optional. We can also cover it when we talk.
          </span>
        </summary>
        <div className="mt-6 grid gap-8">
          <Group first title="The business" intro="A little more on size and services.">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="teamSize" optional>Team size</Label>
                <input id="teamSize" name="teamSize" type="number" min={0} step={1} inputMode="numeric" className={field} placeholder="12" />
              </div>
              <div>
                <Label htmlFor="yearsInBusiness" optional>Years in business</Label>
                <input id="yearsInBusiness" name="yearsInBusiness" type="number" min={0} step={1} inputMode="numeric" className={field} placeholder="8" />
              </div>
            </div>
            <div>
              <Label htmlFor="servicesSold" optional>Services you sell</Label>
              <textarea id="servicesSold" name="servicesSold" rows={2} className={field} placeholder="Projects, retainers, service agreements…" />
            </div>
          </Group>

          <Group title="The four pillars" intro="Rough answers are fine.">
            <div>
              <Label htmlFor="leadSources" optional>Attract: where do most of your leads come from?</Label>
              <textarea id="leadSources" name="leadSources" rows={2} className={field} placeholder="Google, referrals, Angi, repeat customers…" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="marketingSpend" optional>Attract: monthly marketing spend ($)</Label>
                <input id="marketingSpend" name="marketingSpend" inputMode="decimal" className={field} placeholder="5,000" />
              </div>
              <div>
                <Label htmlFor="closeRate" optional>Convert: percent of quotes that close</Label>
                <input id="closeRate" name="closeRate" inputMode="decimal" className={field} placeholder="35" />
              </div>
            </div>
            <div>
              <Label htmlFor="bookProcess" optional>Book: what happens when a lead comes in, and who handles it?</Label>
              <textarea id="bookProcess" name="bookProcess" rows={2} className={field} placeholder="Calls go to our office manager, who books an estimate…" />
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_1.4fr]">
              <div>
                <Label htmlFor="deliveryHeadache" optional>Deliver: biggest headache</Label>
                <Select id="deliveryHeadache" options={DELIVERY_HEADACHES} />
              </div>
              <div>
                <Label htmlFor="deliveryNotes" optional>Tell us more</Label>
                <input id="deliveryNotes" name="deliveryNotes" className={field} placeholder="We can't hire good people fast enough…" />
              </div>
            </div>
          </Group>

          <Group title="The owner" intro="What the numbers can't tell us.">
            <div>
              <Label htmlFor="dialedInVision" optional>What does &ldquo;{GUT_CHECK.fixName.toLowerCase()}&rdquo; look like 12 months from now?</Label>
              <textarea id="dialedInVision" name="dialedInVision" rows={3} className={field} placeholder="15% net margin, a GM running the day to day, and Fridays off." />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <Label htmlFor="ownerGoal" optional>Your goal</Label>
                <Select id="ownerGoal" options={OWNER_GOALS} />
              </div>
              <div>
                <Label htmlFor="bookkeeper" optional>Who does the books?</Label>
                <Select id="bookkeeper" options={BOOKKEEPERS} />
              </div>
              <div>
                <Label htmlFor="accountingSystem" optional>Accounting system</Label>
                <select
                  id="accountingSystem"
                  name="accountingSystem"
                  className={field}
                  value={system}
                  onChange={(e) => setSystem(e.target.value)}
                >
                  <option value="">Select one</option>
                  {ACCOUNTING_SYSTEMS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {system === "other" ? (
              <div>
                <Label htmlFor="accountingSystemOther" optional>Which system?</Label>
                <input id="accountingSystemOther" name="accountingSystemOther" className={field} placeholder="Xero, Acumatica…" />
              </div>
            ) : null}
          </Group>
        </div>
      </details>

      <div className="grid gap-4 border-t border-line pt-8">
        <label className="flex items-start gap-3 text-sm text-muted">
          <input type="checkbox" name="consent" value="yes" required className="mt-0.5 accent-brand-700" />
          <span>
            I&apos;m OK with Growth by the Numbers using these answers to prepare
            my snapshot and contact me about it. Nothing about my business goes
            on the show without a separate{" "}
            <Link href={`${GUT_CHECK.path}/release`} target="_blank" className="font-medium text-brand-700 underline-offset-4 hover:underline">
              guest release
            </Link>{" "}
            I sign. See the{" "}
            <Link href="/privacy" className="font-medium text-brand-700 underline-offset-4 hover:underline">
              privacy policy
            </Link>
            .
          </span>
        </label>

        {state.error ? <p className="text-sm text-loss">{state.error}</p> : null}

        <button
          type="submit"
          disabled={pending}
          className={submitCls}
        >
          {pending ? "Sending…" : `Get my ${GUT_CHECK.name}`}
        </button>
      </div>
    </form>
  );
}
