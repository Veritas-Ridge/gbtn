import { Container, Button, Arrow, Eyebrow } from "@/components/ui";
import { positioning, primaryCta, gutCheckCta, stats, story } from "@/lib/site";
import { PILLARS } from "@/lib/gut-check";
import type { ReactNode } from "react";
import { PriceSlider } from "./price-slider";
import { SceneCanvas } from "./scene-canvas";

/**
 * On phones a chapter with long copy needs `long`, or the copy covers the blocks.
 * `control` gets its own panel there, far enough below the copy that the blocks
 * show above it while it is used.
 */
function Chapter({
  title,
  body,
  long = false,
  control,
  children,
}: {
  title: ReactNode;
  body: string;
  long?: boolean;
  control?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div data-chapter className={`flex items-end pb-[7svh] md:min-h-[125svh] md:items-center md:pb-0 ${control ? "min-h-[145svh]" : long ? "min-h-[112svh]" : "min-h-[85svh]"}`}>
      <Container>
        <div className="max-w-xl rounded-lg bg-stage/80 p-5 backdrop-blur-sm md:max-w-lg md:bg-transparent md:p-0 md:backdrop-blur-none lg:max-w-xl">
          <h2 className="text-balance text-[2.1rem] font-semibold leading-[1.05] tracking-[-0.02em] text-cream sm:text-5xl lg:text-6xl">
            {title}
          </h2>
          <p className="mt-5 max-w-lg text-lg leading-relaxed text-cream/85 sm:text-xl">{body}</p>
          {children}
        </div>
        {control && <div className="max-w-xl max-md:mt-[40svh]">{control}</div>}
      </Container>
    </div>
  );
}

/** The payoff words in the last chapter carry the profit color. */
const WIN = "growth starts to pay";
const [beforeWin, afterWin = ""] = story.growth.title.split(WIN);
const growthTitle =
  beforeWin === story.growth.title ? (
    story.growth.title
  ) : (
    <>
      {beforeWin}
      <span className="text-profit-bright">{WIN}</span>
      {afterWin}
    </>
  );

/**
 * Home hero plus the scroll story. The canvas is sticky and the copy scrolls over
 * it as ordinary page content, so the story reads top to bottom without the 3D.
 */
export function HomeStory() {
  return (
    <section data-stage className="relative -mt-[77px] bg-stage">
      <div className="sticky top-0 h-[100svh] overflow-hidden">
        <SceneCanvas
          formations={["field", "sales", "margin", "pillars", "growth"]}
          labels={PILLARS.map((p) => p.name)}
          legend
        />
        <div className="stage-scrim pointer-events-none absolute inset-0" />
      </div>

      <div className="pointer-events-none relative -mt-[100svh] [&_a]:pointer-events-auto">
        <div data-chapter className="flex min-h-[100svh] items-start pt-[calc(77px+5svh)] md:items-center md:pt-[77px]">
          <Container>
            <div className="hero-in max-w-4xl">
              {/* A size down on phones, so it stays on one line. */}
              <div className="max-sm:[&>span]:text-base">
                <Eyebrow dark>{positioning.hero.label}</Eyebrow>
              </div>
              <h1 className="mt-3 text-balance text-[2.75rem] font-semibold leading-[0.98] tracking-[-0.03em] text-cream sm:text-7xl lg:text-[5rem]">
                {positioning.hero.headline}{" "}
                <span className="text-rose-bright sm:block">{positioning.hero.accent}</span>
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-cream/85 sm:text-xl">
                {positioning.hero.subhead}
              </p>
              <p className="mt-5 text-base leading-snug text-cream/85">
                <span className="font-label mr-2 text-xl font-semibold text-cream">{stats[0].value}</span>
                {stats[0].label}
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row">
                <Button href={primaryCta.href} variant="onDark">
                  {primaryCta.label} <Arrow />
                </Button>
                <Button href={gutCheckCta.href} variant="light">
                  {gutCheckCta.label}
                </Button>
              </div>
            </div>
          </Container>
        </div>

        <Chapter {...story.sales} />
        <Chapter {...story.margin} control={<PriceSlider />} />
        <Chapter {...story.pillars} long>
          <dl className="mt-7 grid max-w-lg grid-cols-2 gap-x-8 gap-y-4 border-t border-cream/20 pt-5">
            {PILLARS.map((p) => (
              <div key={p.key}>
                <dt className="font-label text-lg font-medium text-cream">{p.name}</dt>
                <dd className="mt-0.5 text-base leading-snug text-cream/75">{p.body}</dd>
              </div>
            ))}
          </dl>
        </Chapter>
        <Chapter {...story.growth} title={growthTitle}>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button href={gutCheckCta.href} variant="onDark">
              {gutCheckCta.label} <Arrow />
            </Button>
            <Button href="/metrics" variant="light">
              Get the scorecard
            </Button>
          </div>
          <p className="mt-6 text-sm text-cream/65">{story.note}</p>
        </Chapter>
      </div>
    </section>
  );
}
