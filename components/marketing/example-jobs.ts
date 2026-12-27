// Made up jobs behind the blocks in the 3D scene. Never real client work.

export type JobStatus = "profit" | "watch" | "loss";

export const JOB_STATUS: { key: JobStatus; label: string; dot: string }[] = [
  { key: "profit", label: "Profitable", dot: "bg-profit-bright" },
  { key: "watch", label: "Just OK", dot: "bg-watch-bright" },
  { key: "loss", label: "Losing", dot: "bg-loss-bright" },
];

const VERDICT: Record<JobStatus, string> = {
  profit: "Profitable",
  watch: "Just OK",
  loss: "Losing money",
};

const NAMES = [
  "AC changeout",
  "Water heater swap",
  "Furnace install",
  "Drain repair",
  "Panel upgrade",
  "Duct replacement",
  "Heat pump install",
  "Service call",
  "Flooring install",
  "Roof repair",
  "Repipe",
  "Tune up",
];

export type ExampleJob = { status: JobStatus; name: string; sold: string; kept: string; verdict: string };

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

/**
 * One job from three stable numbers between 0 and 1. `size` and `luck` are the
 * same ones that set a block's height and drop in the margin formation, so the
 * card always agrees with the picture. `fixed` is the growth formation, where
 * most of the leaks are gone.
 */
export function exampleJob(size: number, luck: number, pick: number, fixed: boolean): ExampleJob {
  const status: JobStatus =
    luck < (fixed ? 0.02 : 0.17) ? "loss" : size < (fixed ? 0.1 : 0.3) ? "watch" : "profit";
  const share =
    status === "loss" ? -(0.03 + size * 0.14) : status === "watch" ? 0.01 + size * 0.2 : 0.12 + size * 0.22;
  const sold = Math.round((2000 + size * 14000) / 50) * 50;
  const kept = Math.round((sold * share) / 10) * 10;
  return {
    status,
    name: NAMES[Math.floor(pick * NAMES.length)],
    sold: `Sold for ${usd(sold)}`,
    kept: kept < 0 ? `Lost ${usd(-kept)}` : `Kept ${usd(kept)}`,
    verdict: VERDICT[status],
  };
}
