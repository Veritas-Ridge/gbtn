import Link from "next/link";

/** The Sightline Seal, Vantage's own mark. For navy only. */
function Seal() {
  return (
    <svg viewBox="0 0 260 260" className="h-14 w-14 flex-none sm:h-16 sm:w-16" aria-hidden="true">
      <circle cx="130" cy="130" r="120" fill="none" stroke="#F6F2EA" strokeWidth="2" opacity="0.45" />
      <circle cx="130" cy="130" r="114" fill="none" stroke="#9E2335" strokeWidth="6" />
      <path d="M96 162 L130 122 L164 162" fill="none" stroke="#F6F2EA" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M130 70 L137 85 L152 92 L137 99 L130 114 L123 99 L108 92 L123 85 Z" fill="#B31942" />
    </svg>
  );
}

export type HomePillar = { key: string; name: string; value: string; label: string };

/**
 * The client's Vantage page. One branded panel with the four pillars, one place
 * to start, and the way to the detail. Anything more belongs on its own page.
 */
export function VantageHome({
  clientName,
  headline,
  source,
  pillars,
  next,
  links,
}: {
  clientName: string;
  headline: string;
  source: string | null;
  pillars: HomePillar[];
  next: { title: string; body: string; href: string; action: string };
  links: { href: string; name: string; body: string }[];
}) {
  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl bg-navy text-cream ring-card">
        <div className="grid-texture absolute inset-0" aria-hidden />
        <div className="relative px-6 py-8 sm:px-10 sm:py-10">
          <div className="flex items-center gap-4">
            <Seal />
            <div>
              <h1 className="font-label text-3xl font-medium uppercase leading-none tracking-[0.12em] sm:text-4xl">Vantage</h1>
              <p className="mt-2 text-sm text-steel-bright">{clientName}, by Growth by the Numbers</p>
            </div>
          </div>
          <p className="mt-8 max-w-3xl text-xl leading-relaxed sm:text-2xl sm:leading-relaxed">{headline}</p>
          <ol className="mt-8 grid grid-cols-2 gap-x-6 gap-y-7 border-t border-cream/20 pt-7 lg:grid-cols-4">
            {pillars.map((p, i) => (
              <li key={p.key} className="min-w-0">
                <p className="font-label text-2xs font-medium uppercase tracking-[0.14em] text-steel-bright">{i + 1} {p.name}</p>
                <p className="mt-1.5 font-label text-2xl font-medium tabular-nums sm:text-3xl">{p.value}</p>
                <p className="mt-0.5 text-sm text-cream/80">{p.label}</p>
              </li>
            ))}
          </ol>
          {source ? <p className="mt-7 text-xs text-cream/70">{source}</p> : null}
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-6 ring-soft sm:flex-row sm:items-center sm:justify-between sm:px-10">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-ink">{next.title}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">{next.body}</p>
        </div>
        <Link href={next.href} className="btn btn-primary flex-none">{next.action}</Link>
      </section>

      <nav aria-label="Vantage" className="grid gap-x-10 px-1 sm:grid-cols-3 sm:px-10">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="group border-t border-stone py-4">
            <span className="font-semibold text-ink underline-offset-4 group-hover:underline">{l.name}</span>
            <span className="mt-0.5 block text-sm text-muted">{l.body}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
