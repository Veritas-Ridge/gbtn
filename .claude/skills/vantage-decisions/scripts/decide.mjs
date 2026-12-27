#!/usr/bin/env node
// Vantage decision tests. Pure arithmetic: reads one JSON input, prints markdown.
// No network, no database, no writes. Rules: ../reference/decision-rules.md
//
//   node decide.mjs input.json
//   node decide.mjs -            (reads stdin)

import { readFileSync } from "node:fs";

const LEVELS = [
  { name: "Healthy", min: 12, action: "Carry on. Growth spending is open." },
  { name: "Watch", min: 8, action: "Review discretionary spending. Work the 31+ day receivables weekly." },
  { name: "Act", min: 4, action: "No new fixed cost. Call past-due customers. Update the 13 week forecast weekly." },
  { name: "Stop", min: -Infinity, action: "Owner and GBTN meet this week. Cut or fund to a written plan. Payroll and payroll taxes come first." },
];
const PAYBACK_LIMIT = 12;
const HORIZON = 36;

class InputError extends Error {}
const fail = (m) => {
  throw new InputError(m);
};

// ── Input checks ───────────────────────────────────────────────────────────
function num(obj, key, where, { min = -Infinity, max = Infinity, optional = false } = {}) {
  const v = obj?.[key];
  if (v == null && optional) return null;
  if (typeof v !== "number" || !Number.isFinite(v)) fail(`${where}.${key} is missing or not a number.`);
  if (v < min || v > max) fail(`${where}.${key} is ${v}; expected ${min === -Infinity ? "at most " + max : max === Infinity ? "at least " + min : `${min} to ${max}`}.`);
  return v;
}
function pctIn(obj, key, where, opts = {}) {
  const v = num(obj, key, where, { min: 0, max: 100, ...opts });
  if (v != null && v > 0 && v < 1) fail(`${where}.${key} is ${v}. Write percentages as 45, not 0.45.`);
  return v == null ? null : v / 100;
}

// ── Display ────────────────────────────────────────────────────────────────
const usd = (n) => `${Math.round(n) < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const pc = (n) => `${(n * 100).toFixed(1)}%`;
const wk = (n) => (n === Infinity ? "no fixed cost" : `${n.toFixed(1)} weeks`);
const cell = (s) => String(s).replace(/\|/g, "/").replace(/\s+/g, " ");
const table = (head, rows) =>
  [head, head.map(() => "---"), ...rows].map((r) => `| ${r.map(cell).join(" | ")} |`).join("\n");

// ── Shared math ────────────────────────────────────────────────────────────
function readBaseline(b) {
  if (!b) fail("baseline is required for the cash, hire and scenarios tests.");
  const w = "baseline";
  const revenue = num(b, "monthlyRevenue", w, { min: 1 });
  const cm = pctIn(b, "contributionMarginPct", w, { min: -100 });
  const holds = pctIn(b, "directCostThatHoldsPct", w);
  const overhead = num(b, "monthlyOverhead", w, { min: 0 });
  const debt = num(b, "monthlyDebtPayments", w, { min: 0 });
  const draws = num(b, "monthlyOwnerDraws", w, { min: 0 });
  const bank = num(b, "bankCash", w);
  const deposits = num(b, "customerDeposits", w, { min: 0 });
  const taxes = num(b, "taxesOwed", w, { min: 0 });
  const direct = revenue * (1 - cm);
  const heldDirect = direct * holds;
  return {
    revenue, cm, holds, direct, heldDirect, bank, deposits, taxes,
    fixedBelow: overhead + debt + draws,
    fixed: overhead + debt + draws + heldDirect,
    usable: bank - deposits - taxes,
  };
}
const weeks = (cash, monthlyFixed) => (monthlyFixed > 0 ? cash / ((monthlyFixed * 12) / 52) : cash >= 0 ? Infinity : -Infinity);
const levelFor = (w) => LEVELS.find((l) => w >= l.min);

// ── Tests ──────────────────────────────────────────────────────────────────
function cashTest(b) {
  const w = weeks(b.usable, b.fixed);
  const l = levelFor(w);
  return [
    "## Cash cushion",
    `**${l.name}: ${wk(w)} covered.** ${l.action}`,
    "",
    `- Usable cash: ${usd(b.usable)} (bank ${usd(b.bank)}, less deposits ${usd(b.deposits)} and taxes owed ${usd(b.taxes)})`,
    `- Fixed costs: ${usd(b.fixed)} a month, including ${usd(b.heldDirect)} of direct cost that holds`,
    ...LEVELS.slice(0, 3).map((x) => `- ${x.name} starts at ${usd((x.min * b.fixed * 12) / 52)} (${x.min} weeks)`),
  ].join("\n");
}

function hireTest(b, h) {
  const w = "hire";
  if (!["overhead", "direct"].includes(h.type)) fail('hire.type must be "overhead" or "direct".');
  const pay = num(h, "annualPay", w, { min: 1 });
  const burden = pctIn(h, "burdenPct", w);
  const tools = num(h, "annualTools", w, { min: 0 });
  const once = num(h, "oneTimeCost", w, { min: 0 });
  const ramp = num(h, "rampMonths", w, { min: 0, max: 24 });
  const expected = num(h, "expectedAnnualRevenue", w, { min: 0 });
  const loaded = pay * (1 + burden) + tools;

  // What each new revenue dollar leaves to pay for this person.
  let rate = b.cm;
  let holdLine = null;
  if (h.type === "direct") {
    const nonLabor = pctIn(h, "nonLaborDirectCostPct", w);
    rate = 1 - nonLabor;
    const left = rate - b.cm;
    holdLine =
      left > 0
        ? `- To hold today's ${pc(b.cm)} contribution margin: ${usd(loaded / left)} a year`
        : `- Today's ${pc(b.cm)} contribution margin cannot be held at that non-labor cost. Check both inputs.`;
  }
  const needed = rate > 0 ? loaded / rate : Infinity;

  let run = -once;
  let low = run;
  let lowMonth = 0;
  let payback = null;
  for (let m = 1; m <= HORIZON; m++) {
    const productive = ramp === 0 ? 1 : Math.min(m / ramp, 1);
    run += (expected / 12) * productive * rate - loaded / 12;
    if (run < low) {
      low = run;
      lowMonth = m;
    }
    if (run >= 0 && payback == null) payback = m;
    if (run < 0) payback = null;
  }
  const after = weeks(b.usable + low, b.fixed + loaded / 12);
  const checks = [
    [expected >= needed, `Expected revenue ${usd(expected)} against ${needed === Infinity ? "no level that works" : usd(needed)} needed`],
    [payback != null && payback <= PAYBACK_LIMIT, payback == null ? `Not paid back within ${HORIZON} months` : `Paid back in month ${payback} (limit ${PAYBACK_LIMIT})`],
    [after >= 8, `Cash cover at the low point: ${wk(after)} (floor 8)`],
  ];
  const passed = checks.every(([ok]) => ok);
  const evidence = typeof h.evidence === "string" && h.evidence.trim();
  return [
    `## Hire: ${cell(h.role ?? "unnamed role")}`,
    `**${passed ? (evidence ? "Passes all three checks." : "Math passes, but the expected revenue has no evidence. Not yet.") : "Does not pass yet."}**`,
    "",
    ...checks.map(([ok, t]) => `- ${ok ? "Pass" : "Fail"}: ${t}`),
    `- Loaded cost: ${usd(loaded)} a year, plus ${usd(once)} up front`,
    ...(holdLine ? [holdLine] : []),
    `- Deepest cash dip: ${usd(low)} ${lowMonth === 0 ? "at the start" : `in month ${lowMonth}`}, with the rest of the business held steady`,
    `- Evidence for the revenue: ${evidence ? cell(evidence) : "none given"}`,
  ].join("\n");
}

function scenarioTest(b, s) {
  const drops = s?.dropsPct ?? [0, 15, 20, 30, 40];
  if (!Array.isArray(drops) || drops.length === 0) fail("scenarios.dropsPct must be a list such as [0, 15, 30].");
  const rows = drops.map((_, i) => {
    const d = pctIn(drops, i, "scenarios.dropsPct");
    const flow = b.revenue * (1 - d) - (b.heldDirect + (b.direct - b.heldDirect) * (1 - d)) - b.fixedBelow;
    // First month cash cover falls below a floor; 0 means it is already there.
    const crosses = (floor) => {
      for (let m = 0; m <= HORIZON; m++) if (weeks(b.usable + flow * m, b.fixed) < floor) return m === 0 ? "Already" : `Month ${m}`;
      return `Not in ${HORIZON} months`;
    };
    return [
      d === 0 ? "As is" : `Down ${+(d * 100).toFixed(1)}%`,
      usd(flow), usd(b.usable + flow * 6), usd(b.usable + flow * 12),
      crosses(8), crosses(4), flow < 0 ? usd(-flow) : "None",
    ];
  });
  return [
    "## If revenue falls",
    "Usable cash, assuming nobody changes overhead, debt or draws.",
    "",
    table(["Revenue", "Cash flow a month", "Cash in 6 months", "Cash in 12 months", "Reaches Act", "Reaches Stop", "Monthly fix"], rows),
  ].join("\n");
}

function channelTest(input) {
  const list = input.channels;
  if (!Array.isArray(list) || list.length === 0) fail("channels must be a list with at least one channel.");
  const target = num(input, "roasTarget", "input", { min: 0, optional: true });
  const results = list.map((c, i) => {
    const w = `channels[${i}]`;
    const spend = num(c, "spend", w, { min: 0 });
    const n = num(c, "newCustomers", w, { min: 0 });
    const cm = c.contributionMarginPct != null ? pctIn(c, "contributionMarginPct", w) : pctIn(input.baseline, "contributionMarginPct", "baseline");
    if (n === 0) return { sort: -Infinity, row: [c.name ?? w, usd(spend), "0", "n/a", "n/a", "0.0x", cm > 0 ? `${(1 / cm).toFixed(1)}x` : "n/a", spend > 0 ? "No customers yet" : "Not used"] };
    const job = num(c, "averageFirstJob", w, { min: 0 });
    const repeat = num(c, "repeatRevenue12mo", w, { min: 0, optional: true }) ?? 0;
    const cac = spend / n;
    const first = job * cm;
    const year = (job + repeat) * cm;
    const roas = spend > 0 ? (job * n) / spend : null;
    let call = first >= cac ? "Pays on job one" : repeat > 0 && year >= cac ? "Pays within a year" : "Loses money";
    if (target != null && roas != null) call += roas >= target ? ", at target" : ", under target";
    return {
      sort: first - cac,
      row: [c.name ?? w, usd(spend), String(n), usd(cac), usd(first), roas == null ? "No spend" : `${roas.toFixed(1)}x`, cm > 0 ? `${(1 / cm).toFixed(1)}x` : "n/a", call],
    };
  });
  results.sort((a, b) => (a.sort === b.sort ? 0 : b.sort - a.sort));
  return [
    "## Marketing channels",
    `Best first. Returns are on sold revenue from the first job${target != null ? `, against a ${target}x target` : ""}.`,
    "",
    table(["Channel", "Spend", "New customers", "Cost to win one", "First job margin", "Return", "Break-even return", "Call"], results.map((r) => r.row)),
  ].join("\n");
}

function varianceTest(v) {
  if (!Array.isArray(v.lines) || v.lines.length === 0) fail("variance.lines must be a list with at least one line.");
  const floor = num(v, "minimumDollars", "variance", { min: 0, optional: true }) ?? 0;
  const limit = pctIn(v, "thresholdPct", "variance", { optional: true }) ?? 0.1;
  const flagged = [];
  let quiet = 0;
  v.lines.forEach((l, i) => {
    const w = `variance.lines[${i}]`;
    if (!["amount", "margin"].includes(l.kind)) fail(`${w}.kind must be "amount" or "margin".`);
    const plan = num(l, "plan", w);
    const actual = num(l, "actual", w);
    const diff = actual - plan;
    if (l.kind === "margin") {
      for (const x of [plan, actual]) if (x !== 0 && Math.abs(x) < 1) fail(`${w} has a margin of ${x}. Write percentages as 45, not 0.45.`);
      if (Math.abs(diff) <= 2) return void quiet++;
      return void flagged.push({ size: Infinity, row: [l.name ?? w, `${plan}%`, `${actual}%`, `${diff > 0 ? "+" : ""}${diff.toFixed(1)} points`, "Explain", "[owner]", "[date]"] });
    }
    // Magnitudes only decide whether a line is worth discussing; amounts stay signed.
    const share = plan === 0 ? (diff === 0 ? 0 : Infinity) : Math.abs(diff / plan);
    if (share <= limit || Math.abs(diff) < floor) return void quiet++;
    const ask = plan === 0 ? "Explain, not in the plan" : share > 0.2 ? "Explain and recheck the plan" : "Explain";
    const shown = plan === 0 ? "" : ` (${diff > 0 ? "+" : "-"}${pc(share)})`;
    flagged.push({ size: Math.abs(diff), row: [l.name ?? w, usd(plan), usd(actual), `${diff > 0 ? "+" : ""}${usd(diff)}${shown}`, ask, "[owner]", "[date]"] });
  });
  flagged.sort((a, b) => (a.size === b.size ? 0 : b.size - a.size));
  return [
    "## Plan against actual",
    flagged.length ? `**${flagged.length} to explain,** ${quiet} within limits.` : `**Nothing over the limit.** ${quiet} checked.`,
    ...(flagged.length ? ["", table(["Line", "Plan", "Actual", "Difference", "Do", "Owner", "By"], flagged.map((f) => f.row))] : []),
  ].join("\n");
}

// ── Run ────────────────────────────────────────────────────────────────────
function main() {
  const path = process.argv[2];
  if (!path) fail("Give an input file, or - to read stdin. See reference/example-input.json.");
  let input;
  try {
    input = JSON.parse(readFileSync(path === "-" ? 0 : path, "utf8").replace(/^\uFEFF/, ""));
  } catch (e) {
    fail(`Could not read the input: ${e.message}`);
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("The input must be a JSON object.");

  // Cash cover needs the full baseline. Channels need only its margin, and variance none of it.
  const full = input.hire || input.scenarios || input.baseline?.bankCash != null;
  const out = [];
  if (full) {
    const b = readBaseline(input.baseline);
    out.push(cashTest(b));
    if (input.hire) out.push(hireTest(b, input.hire));
    if (input.scenarios) out.push(scenarioTest(b, input.scenarios));
  }
  if (input.channels) out.push(channelTest(input));
  if (input.variance) out.push(varianceTest(input.variance));
  if (out.length === 0) fail("Nothing to run. Add baseline, hire, scenarios, channels or variance.");
  console.log([`# Decision tests: ${cell(input.client ?? "[client]")}`, `Period: ${cell(input.period ?? "[period]")}`, ...out].join("\n\n"));
}

try {
  main();
} catch (e) {
  if (!(e instanceof InputError)) throw e;
  console.error(`Cannot run: ${e.message}`);
  process.exitCode = 1;
}
