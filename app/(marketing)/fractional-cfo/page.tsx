import { SeatPage } from "@/components/marketing/seat-page";
import { cfoPage, cooPage, hvacPage, cashGuide } from "@/lib/site";
import { pageMetadata } from "@/lib/seo";

const DESCRIPTION =
  "What a fractional CFO does, when you need one, and how it differs from a bookkeeper or controller. For founder-led service businesses doing $5M to $50M.";

export const metadata = pageMetadata({
  title: "Fractional CFO Services for Service Businesses · GBTN",
  description: DESCRIPTION,
  path: cfoPage.href,
});

// Illustrative only. The break-even is computed so the page can't show math
// that doesn't add up.
const HIRE = 90_000;
const MARGIN = 0.4;
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export default function FractionalCfoPage() {
  return (
    <SeatPage
      c={{
        path: cfoPage.href,
        seat: "Fractional CFO",
        description: DESCRIPTION,
        title: "Fractional CFO for service businesses doing $5M to $50M.",
        answer:
          "a fractional CFO is a senior finance lead who works in your business part time. They turn your books into decisions about pricing, hiring, cash and growth, without the cost of a full-time executive.",
        intro:
          "We take that seat in founder-led service businesses. You see margin by service, job and team, and you stop finding out about problems a month after they happen.",
        work: {
          title: "What your fractional CFO does.",
          intro: "The books tell you what happened. This is the work that decides what happens next.",
          items: [
            { title: "Margin by service, job and team", body: "One blended margin hides the work that loses money. We split it until you can see which jobs to chase and which to stop selling." },
            { title: "Cash, 13 weeks out", body: "A week by week forecast of what's coming in and going out, so a tight week is a phone call today instead of a scramble later." },
            { title: "Pricing you can defend", body: "What each job really costs you, what it has to sell for, and where discounting is eating the difference." },
            { title: "A budget people use", body: "A plan with best, base and downside cases, checked against actual results every month, with an owner for each miss." },
            { title: "Banks, lenders and vendors", body: "The reporting a lender asks for, ready before they ask, and someone at the table when terms get negotiated." },
            { title: "Ready for a buyer", body: "Clean books, margins that hold up to questions and a clear story, whether you sell in two years or never do." },
          ],
        },
        roles: {
          title: "Bookkeeper, controller or CFO?",
          intro: "Growing companies need all three jobs done. They're often asking one person to do all of them.",
          items: [
            { title: "Bookkeeper", body: "Records what happened. Invoices, bills, payroll and bank accounts, entered and matched." },
            { title: "Controller", body: "Makes sure it's right. Closes the month on time, owns the process and catches mistakes." },
            { title: "Fractional CFO", body: "Decides what to do about it. What to charge, when to hire, how to fund growth and what the business is worth.", ours: true },
          ],
        },
        example: {
          title: "Can we afford the next manager?",
          body: "Your bookkeeper can tell you there's enough in the bank to make the hire. A CFO tells you how much more work you have to sell before that hire pays for itself, then checks that you're on pace.",
          rows: [
            { label: "Full yearly cost of the manager", value: usd(HIRE) },
            { label: "Gross margin on new work", value: `${MARGIN * 100}%` },
            { label: "The math", value: `${usd(HIRE)} ÷ ${MARGIN * 100}%` },
          ],
          result: { label: "New sales needed to break even", value: usd(HIRE / MARGIN) },
        },
        fit: {
          title: "Do you need a fractional CFO?",
          yes: [
            "Sales are up, but the bank account doesn't show it",
            "You price jobs from experience and hope the margin is there",
            "You learn how the month went weeks after it ended",
            "You're deciding on a hire, a location or a loan without a forecast",
            "The founder is still the finance department",
          ],
          no: [
            "Your books are months behind. Start with a bookkeeper, and the rest gets easier.",
            "You need someone in finance every day. That's a full-time hire, and we'll tell you so.",
            "You only need a tax return. That's your CPA.",
          ],
        },
        why: {
          title: "We've sat in the chair full time.",
          body: [
            "Our founder, Tyler Briggs, was President and CFO of a private equity backed HVAC company. In three years it grew from about $30M to more than $100M in revenue, with EBITDA growing 18% a year.",
            "He built the finance team, rolled out the reporting and negotiated more than $2M in annual savings from banks, insurers and vendors. We also build the software your numbers run on, so the plan doesn't stop at a spreadsheet.",
          ],
        },
        faqs: [
          { q: "What's the difference between a fractional CFO and a CPA?", a: "A CPA looks back, mostly at taxes and compliance. A fractional CFO looks forward: cash, pricing, margin and the decisions in front of you. We work alongside your CPA." },
          { q: "How big should a company be?", a: "Our best fit is $5M to $50M in revenue. By then there are usually several teams, managers making daily money decisions, and an owner who can no longer see every job." },
          { q: "What does a fractional CFO cost?", a: "It depends on your locations, your systems and how clean the data is. We size it with you on the first call and quote it in writing before any work starts." },
          { q: "Do you replace my bookkeeper?", a: "No. Your bookkeeper keeps the records. We use them to help you decide, and we'll point out what needs cleaning up along the way." },
          { q: "Which industries do you work with?", a: "Any business that sells a service. Our founder's background is in HVAC, and our clients include flooring, landscaping and engineering companies." },
          { q: "Do you work outside Arizona?", a: "Yes. We're based in Arizona, work remotely and take clients nationwide." },
        ],
        links: [
          { label: "See the fractional COO seat", href: cooPage.href },
          { label: "Fractional CFO for HVAC companies", href: hvacPage.href },
          { label: "Get the 13 week cash flow template", href: cashGuide.href },
        ],
      }}
    />
  );
}
