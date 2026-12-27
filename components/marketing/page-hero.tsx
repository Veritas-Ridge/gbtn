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
      <SceneCanvas formations={[formation]} labels={labels} low />
      <div className="stage-scrim pointer-events-none absolute inset-0" />
      {/* Until the page is wide the headline comes first and the blocks stand under it. */}
      <Container className="pointer-events-none relative flex flex-col justify-start pb-[35svh] pt-[5svh] lg:justify-center lg:py-24">
        <div className="hero-in max-w-2xl [&_a]:pointer-events-auto">
          <h1 className="text-balance text-[2.6rem] font-semibold leading-[1.02] tracking-[-0.025em] text-cream sm:text-6xl lg:text-7xl">
            {title}
          </h1>
          <p className="mt-5 max-w-xl md:mt-6 text-lg md:max-w-md xl:max-w-xl leading-relaxed text-cream/85 sm:text-xl">
            {intro}
          </p>
          {children ? <div className="mt-7 md:mt-9">{children}</div> : null}
        </div>
      </Container>
    </section>
  );
}
