# Decision rules

The math and limits behind each test in `scripts/decide.mjs`. If you change one, change the other.

**Where the numbers come from**
- GBTN standard: margin and liquidity targets, and the ±10% or 2 margin point variance rule. These
  live in `fpa-review/reference/fpa-framework.md`.
- GBTN standard, set by Tyler on 2026-12-27: the 12, 8 and 4 week cash levels. A client's close
  profile can override them.
- Starting points, not yet proven on clients: the 12 month payback limit, the downside sizes and the
  20% "recheck the plan" line. Adjust per client and say when you do.

## Shared terms
- **Contribution margin %** = (revenue − direct job costs) ÷ revenue. This matches gross margin in the
  Vantage readout, where sales commissions and merchant fees sit in overhead.
- **Usable cash** = bank balance − customer deposits on work not yet done − accrued payroll, payroll
  taxes and sales tax owed. An unused credit line is not cash.
- **Fixed monthly costs** = overhead + debt payments + owner draws + the direct cost that would not
  go away in a slow month. Keep each item in one place: an owner salary already in overhead is not
  also a draw.
- **Direct cost that holds %** = the share of direct job cost that stays when work slows. Crews on
  salary or guaranteed hours hold. Materials and subcontractors mostly do not.
- Use a normal month, such as a trailing twelve month average, not the latest one. For a seasonal
  business also run the slowest quarter.

## cash
Weeks covered = usable cash ÷ (fixed monthly costs × 12 ÷ 52). It asks how long the business could
pay its fixed costs with nothing coming in. A profitable company has no "runway", so this is the
useful version.

| Level | Weeks | Agreed action |
|---|---|---|
| Healthy | 12 or more | Carry on. Growth spending is open. |
| Watch | 8 to under 12 | Review discretionary spending. Work the 31+ day receivables weekly. |
| Act | 4 to under 8 | No new fixed cost. Call past-due customers. Update the 13 week forecast weekly. |
| Stop | Under 4 | Owner and GBTN meet this week. Cut or fund to a written plan. Payroll and payroll taxes come first. |

Agree the actions at kickoff, before anyone is under pressure. This is a cushion check. It does not
replace the 13 week forecast, which shows the week cash actually runs short.

The portal's Vantage readout runs the same check from the books (`lib/vantage/cash.ts`; change the
levels in both places). It counts all direct labor as fixed because the books cannot say how much would
stop, and it estimates draws and loan principal from balance changes. Expect the skill's answer to
differ when the owner gives you better inputs, and say which one you are quoting.

## hire
Loaded cost = pay × (1 + burden %) + yearly tools, vehicle and software.

- **Overhead role** (office, sales, manager): revenue needed = loaded cost ÷ contribution margin %.
- **Direct role** (billable or field): their pay is itself a direct cost, so dividing by contribution
  margin would count labor twice. Revenue needed to break even = loaded cost ÷ (1 − non-labor direct
  cost %). To hold today's margin = loaded cost ÷ (1 − non-labor direct cost % − contribution margin %).

Cash effect: revenue ramps in a straight line to the expected level over the ramp months, while cost
starts on day one with the one-time cost. The low point is the deepest dip. The test passes only when
all three hold:
1. Expected revenue meets the revenue needed.
2. The hire has paid back its full dip within 12 months.
3. At the low point, cash still covers 8 weeks or more, counting the new cost.

Expected revenue needs evidence, such as signed backlog, turned-away work or a named account list. "They
will sell more" is not evidence. An overhead role that saves time and not revenue should be judged on
what the freed hours will do, and labeled a judgment call.

## scenarios
For each drop, revenue falls and direct cost falls with it, except the share that holds. Overhead,
debt and draws stay put, because that is what happens until someone acts. Defaults are 0%, 15%, 20%,
30% and 40%.

Reported for each: monthly cash flow, cash after 6 and 12 months, and the month cash cover crosses
into Act and Stop. "Monthly fix" is the cost cut or margin gain that gets cash flow back to zero.

Limits: no seasonality, no taxes on profit, no change in collection timing. Receivables from before
the drop usually soften the first weeks, and slower payers make later weeks worse.

## channels
- Acquisition cost = everything spent to win the customer (ads, agency, commissions) ÷ new customers.
- First job margin = average first job × contribution margin %.
- **Pays on job one** when first job margin covers acquisition cost.
- **Pays within a year** when it does so only after adding repeat margin already observed in the first
  12 months. Leave repeat revenue out if it has not been measured.
- Return on spend is shown on **sold revenue**, next to the break-even return (1 ÷ contribution
  margin %). At a 40% margin, 2.5x is break-even, not a win. If the client has a target return, pass
  `roasTarget`.

Match the period: customers who closed from the spend, not leads. A "Google" lead source often mixes
paid clicks, organic search and the business profile, which makes paid look better than it is. Say so
when sources are not split. Breaking even on the first job covers no overhead, so it is a floor.

## variance
- Over 10% off plan, or more than 2 points on a margin line: one sentence on what happened, one
  owner, one date.
- Over 20%: also ask whether the plan's assumption was wrong, and reforecast if so.
- Good surprises count too. An unexplained win is still a number nobody understands.
- `minimumDollars` keeps small lines from crowding out big ones. It never hides a margin line.
- The client's own threshold in the close profile replaces the 10%.
- Enter amounts signed, as the books hold them. Credits stay negative.
