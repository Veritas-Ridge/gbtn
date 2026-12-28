// Made up jobs behind the blocks in the 3D scene. Never real client work.
// No three.js in here: the price slider reads the same jobs as the scene.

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

/** Under this margin a job is Just OK. Under zero it loses money. */
const OK_MARGIN = 0.1;

/** `margin` is the share of the price that was kept, before any price change. */
export type ExampleJob = { name: string; sold: number; margin: number };

/** Stable pseudo-random number for a block, so every visit shows the same scene. */
export function hash(i: number, salt: number) {
  const s = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * The job behind block `i`. Its first two random numbers also set the block's
 * height and drop in the margin formation, so the card always agrees with the
 * picture. `fixed` is the growth formation, where most of the leaks are gone.
 */
export function exampleJob(i: number, fixed = false): ExampleJob {
  const size = hash(i, 1);
  const luck = hash(i, 2);
  const margin =
    luck < (fixed ? 0.02 : 0.17)
      ? -(0.03 + size * 0.14)
      : size < (fixed ? 0.1 : 0.3)
        ? 0.01 + size * 0.2
        : 0.12 + size * 0.22;
  return {
    name: NAMES[Math.floor(hash(i, 7) * NAMES.length)],
    sold: Math.round((2000 + size * 14000) / 50) * 50,
    margin,
  };
}

/** The set the panel counts: the same jobs as the wide version of the scene. */
export const EXAMPLE_JOBS = Array.from({ length: 44 * 34 }, (_, i) => exampleJob(i));

/** What that set keeps of every dollar sold. */
export const EXAMPLE_MARGIN =
  EXAMPLE_JOBS.reduce((sum, j) => sum + j.sold * j.margin, 0) / EXAMPLE_JOBS.reduce((sum, j) => sum + j.sold, 0);

/** The same job in a company that keeps `shift` more or less of every dollar. */
export const shiftJob = (job: ExampleJob, shift: number): ExampleJob =>
  shift === 0 ? job : { ...job, margin: job.margin + shift };

/** Margin after raising the price by `raise` (0.08 is 8%) while the job costs the same. */
export const marginAt = (margin: number, raise: number) => (margin + raise) / (1 + raise);

export const statusOf = (margin: number): JobStatus =>
  margin < 0 ? "loss" : margin < OK_MARGIN ? "watch" : "profit";

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

/** The four lines on a job's card. */
export function jobCard(job: ExampleJob, raise: number) {
  const sold = Math.round((job.sold * (1 + raise)) / 10) * 10;
  const kept = Math.round((job.sold * (job.margin + raise)) / 10) * 10;
  const status = statusOf(marginAt(job.margin, raise));
  return {
    status,
    lines: [
      job.name,
      `Sold for ${usd(sold)}`,
      kept < 0 ? `Lost ${usd(-kept)}` : `Kept ${usd(kept)}`,
      VERDICT[status],
    ],
  };
}

/**
 * How a set does at a price: jobs per 100 by result, dollars kept per $100
 * sold, and the share of sales eaten by the jobs that lose money.
 */
export function scoreAt(jobs: ExampleJob[], raise: number) {
  let loss = 0;
  let profit = 0;
  let sold = 0;
  let kept = 0;
  let lost = 0;
  for (const j of jobs) {
    const s = statusOf(marginAt(j.margin, raise));
    if (s === "loss") loss++;
    if (s === "profit") profit++;
    sold += j.sold * (1 + raise);
    kept += j.sold * (j.margin + raise);
    lost += Math.max(0, -j.sold * (j.margin + raise));
  }
  const per100 = (n: number) => Math.round((n / jobs.length) * 100);
  const by: Record<JobStatus, number> = { profit: per100(profit), loss: per100(loss), watch: 0 };
  by.watch = 100 - by.profit - by.loss;
  return { by, kept: Math.round((kept / sold) * 100), lost: lost / sold };
}
