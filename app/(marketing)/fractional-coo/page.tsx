import { SeatPage } from "@/components/marketing/seat-page";
import { cfoPage, cooPage } from "@/lib/site";
import { pageMetadata } from "@/lib/seo";

const DESCRIPTION =
  "What a fractional COO does and when to bring one in. We run the weekly plan, fix the handoffs and build the system for service businesses doing $5M to $50M.";

export const metadata = pageMetadata({
  title: "Fractional COO Services for Service Businesses · GBTN",
  description: DESCRIPTION,
  path: cooPage.href,
});

// Illustrative only: finished work that waits to be billed is cash you've
// earned and can't use.
const MONTHLY = 600_000;
const DAYS_LATE = 10;
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export default function FractionalCooPage() {
  return (
    <SeatPage
      c={{
        path: cooPage.href,
        seat: "Fractional COO",
        description: DESCRIPTION,
        title: "Fractional COO for businesses that still run through the founder.",
        answer:
          "a fractional COO is a senior operator who runs the day to day part time. They fix the handoffs between sales, scheduling and delivery, and hold the team to the plan, so the work stops waiting on you.",
        intro:
          "We take that seat in founder-led service businesses doing $5M to $50M, and we build the system your team works in.",
        work: {
          title: "What your fractional COO does.",
          intro: "Most operations problems are handoff problems. Each team does its part, and the job gets lost in between.",
          items: [
            { title: "Runs the weekly meeting", body: "Same day, same scorecard, same questions. What moved, what's stuck, and who has it by when." },
            { title: "Gives every number an owner", body: "Booking rate, close rate, jobs started on time, work billed. One name beside each, not a department." },
            { title: "Fixes the handoffs", body: "Lead to quote, quote to schedule, schedule to crew, finished job to invoice. We find where work waits and close the gap." },
            { title: "Writes it down", body: "The way your best people do it becomes the way it's done, in processes short enough that someone will read them." },
            { title: "Builds the system", body: "Leads, quotes, jobs and payments in one place, connected to the tools you already pay for." },
            { title: "Takes work off your desk", body: "We list the decisions only you can make, then move the rest to someone who's ready to own them." },
          ],
        },
        roles: {
          title: "Operations manager, COO or CFO?",
          intro: "They solve different problems. Hiring the wrong one is an expensive way to find that out.",
          items: [
            { title: "Operations manager", body: "Keeps today moving. Schedules, crews, customers and whatever broke this morning." },
            { title: "Fractional COO", body: "Fixes why it keeps breaking. Builds the rhythm, the roles and the system that managers run.", ours: true },
            { title: "Fractional CFO", body: "Follows the money. Margin, pricing, cash and whether the plan is worth funding." },
          ],
        },
        example: {
          title: "What does slow billing cost us?",
          body: `The job is finished, the customer is happy, and the invoice goes out ${DAYS_LATE} days later. Nobody did anything wrong. The handoff from the field to the office just doesn't have an owner. Fix it once and that cash moves back into your bank account.`,
          rows: [
            { label: "Work finished each month", value: usd(MONTHLY) },
            { label: "Average wait to send the invoice", value: `${DAYS_LATE} days` },
            { label: "The math", value: `${usd(MONTHLY)} ÷ 30 × ${DAYS_LATE}` },
          ],
          result: { label: "Cash stuck in the handoff", value: usd((MONTHLY / 30) * DAYS_LATE) },
        },
        fit: {
          title: "Do you need a fractional COO?",
          yes: [
            "Nothing gets decided when you're out for a week",
            "Sales promises things that delivery finds out about later",
            "The same problem gets solved every month",
            "You have good managers and no shared scoreboard",
            "You've added people, and it feels harder instead of easier",
          ],
          no: [
            "You need someone running crews every day. Hire an operations manager first.",
            "The founder isn't ready to hand over decisions. A COO without authority is an expensive note taker.",
            "The work runs well and the profit isn't there. That's a pricing and margin problem, and the CFO seat comes first.",
          ],
        },
        why: {
          title: "We've run the operation, not just the spreadsheet.",
          body: [
            "Our founder, Tyler Briggs, was President as well as CFO of a private equity backed HVAC company that grew from about $30M to more than $100M in three years. He owned the numbers behind sales, scheduling and the teams doing the work.",
            "He has also worked on more than 20 acquisitions, from first look to integration, where the hard part is getting separate teams to run one way. We bring that to your weekly meeting, and we build the software that keeps it going after we leave the room.",
          ],
        },
        faqs: [
          { q: "What's the difference between a fractional COO and a consultant?", a: "A consultant recommends. A fractional COO owns the result with your team. We run the meeting, assign the work and come back next week to see if it got done." },
          { q: "Should we start with a COO or a CFO?", a: "If the work is chaotic, start with the COO seat. If the work runs fine and the profit is missing, start with the CFO seat. Our diagnostic looks at both, and you can take both." },
          { q: "How long does it take?", a: "The diagnostic takes 2 to 4 weeks. Putting the system in place usually takes 6 to 12 weeks, and then we stay on to run the rhythm for as long as it earns its keep." },
          { q: "Will my managers accept it?", a: "Usually, once it makes their week easier. We work through your managers, not around them, and the scorecard is theirs to run." },
          { q: "Do we have to change our software?", a: "Not to start. We work from what you have, such as QuickBooks, your CRM and your job tools, and build only what's missing." },
          { q: "What does it cost?", a: "It depends on the number of teams and locations and the state of your systems. We size it on the first call and quote it in writing before any work starts." },
        ],
        links: [
          { label: "See the fractional CFO seat", href: cfoPage.href },
          { label: "Get the free weekly scorecard", href: "/metrics" },
          { label: "See how we build software and use AI", href: "/services#ai" },
        ],
      }}
    />
  );
}
