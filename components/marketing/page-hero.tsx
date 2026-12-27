import type { ReactNode } from "react";
import { Container } from "@/components/ui";
import type { Formation } from "./block-scene";
import { SceneCanvas } from "./scene-canvas";

/** The opening of every inner page: copy on the left, one formation behind it. */
export function PageHero({
  title,
  intro,
  formation,
  labels,
  children,
}: {
  title: ReactNode;
  intro: ReactNode;
  formation: Formation;
  labels?: readonly string[];
  children?: ReactNode;
}) {
  return (
    <section
      data-stage
      className="relative -mt-[77px] flex min-h-[min(52rem,100svh)] overflow-hidden bg-stage pt-[77px]"
    >
      <SceneCanvas formations={[formation]} labels={labels} />
      <div className="stage-scrim pointer-events-none absolute inset-0" />
      {/* On phones the field sits low in the frame, so its copy goes above it.
          Every other formation sits high, with the copy below. */}
      <Container
        className={`pointer-events-none relative flex flex-col md:justify-center md:py-24 ${
          formation === "field" ? "justify-start pb-[30svh] pt-[5svh]" : "justify-end pb-14 pt-[46svh]"
        }`}
      >
        <div className="hero-in max-w-2xl [&_a]:pointer-events-auto">
          <h1 className="text-balance text-[2.6rem] font-semibold leading-[1.02] tracking-[-0.025em] text-cream sm:text-6xl lg:text-7xl">
            {title}
          </h1>
          <p className="mt-6 max-w-xl text-lg md:max-w-md xl:max-w-xl leading-relaxed text-cream/85 sm:text-xl">
            {intro}
          </p>
          {children ? <div className="mt-9">{children}</div> : null}
        </div>
      </Container>
    </section>
  );
}
