"""Builds public/downloads/gbtn-13-week-cash-flow-template.xlsx.

Offline: touches no database and reads no environment. Needs openpyxl, then
a LibreOffice or Excel recalculation so the formulas carry cached values.
The example figures are made up and must match EXAMPLE in
app/(marketing)/guides/13-week-cash-flow-forecast/page.tsx.

    python3 scripts/build-cash-flow-template.py
"""
from datetime import date
from openpyxl import Workbook
from openpyxl.chart import LineChart, Reference
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter as L
from openpyxl.worksheet.datavalidation import DataValidation

OUT = "public/downloads/gbtn-13-week-cash-flow-template.xlsx"
NAVY, CRIMSON, CREAM, INPUT, GRAY = "11294A", "9E2335", "F6F2EA", "FFF9DB", "5A606B"
K = 1000


def at(amount, *weeks):
    return [amount if w in weeks else 0 for w in range(1, 14)]


CASH_IN = [
    ("Service and repair", [52, 50, 48, 46, 45, 44, 46, 48, 50, 54, 60, 68, 76]),
    ("Installs and projects", [70, 66, 62, 60, 56, 54, 55, 58, 62, 70, 80, 92, 105]),
    ("Maintenance agreements", [9] * 13),
    ("Financing company payouts", [22, 20, 20, 18, 18, 16, 16, 18, 20, 24, 28, 32, 36]),
    ("Other cash in", [0] * 13),
]
CASH_OUT = [
    ("Payroll and payroll taxes", at(112, 2, 4, 6, 8, 10, 12)),
    ("Equipment and materials", [48, 46, 44, 42, 40, 38, 40, 42, 46, 70, 85, 80, 72]),
    ("Subcontractors", [5] * 13),
    ("Trucks and fuel", [7] * 13),
    ("Marketing", [10] * 13),
    ("Software and office", [4] * 13),
    ("Rent and utilities", at(14, 1, 5, 9)),
    ("Insurance", at(18, 2, 6, 11)),
    ("Credit card payments", at(12, 3, 7, 12)),
    ("Loan payments", at(16, 3, 7, 11)),
    ("Sales tax", at(9, 4, 8, 12)),
    ("Income tax", at(45, 7)),
    ("Owner draws", at(10, 2, 6, 10)),
    ("Other cash out", [0] * 13),
]
FIRST, LAST = 2, 14  # week columns B to N
TOTAL = 15
MONEY = "#,##0;(#,##0);0"
DAY = "mmm d"

fill = lambda c: PatternFill("solid", fgColor=c)
font = lambda **k: Font(name="Arial", size=k.pop("size", 10), **k)
thin = Side(style="thin", color="D9D2C4")


def put(ws, ref, value=None, fmt=None, bg=None, align=None, **f):
    c = ws[ref]
    c.value = value
    c.font = font(**f)
    if fmt:
        c.number_format = fmt
    if bg:
        c.fill = fill(bg)
    if align:
        c.alignment = Alignment(horizontal=align, vertical="center")
    return c


def forecast(wb, name, example):
    ws = wb.create_sheet(name)
    ws.sheet_view.showGridLines = False
    ws.column_dimensions["A"].width = 32
    for c in range(FIRST, TOTAL + 1):
        ws.column_dimensions[L(c)].width = 11.5
    put(ws, "A1", "13 week cash flow forecast" + (" · example" if example else ""), bold=True, size=16, color=NAVY)
    put(ws, "A2", "Made up numbers for an HVAC company heading into spring." if example
        else "Fill in the yellow cells. Everything else calculates.", color=GRAY)

    for r, label, val, fmt in [
        (4, "First Monday", date(2027, 3, 1) if example else None, "mmm d, yyyy"),
        (5, "Cash in the bank that morning", 185 * K if example else None, MONEY),
        (6, "Lowest balance you're OK with", 100 * K if example else None, MONEY),
    ]:
        put(ws, f"A{r}", label, bold=True)
        put(ws, f"B{r}", val, fmt, INPUT, "right", color="0000FF")

    head = 9
    r_in = head + 3
    r_in_total = r_in + len(CASH_IN)
    r_out = r_in_total + 2
    r_out_total = r_out + len(CASH_OUT)
    r_net, r_end, r_room, r_flag = (r_out_total + n for n in (2, 3, 4, 5))
    span = lambda r: f"$B${r}:$N${r}"

    for r, label, formula, fmt in [
        (4, "Lowest balance ahead", f'=IF($B$5="","",MIN({span(r_end)}))', MONEY),
        (5, "Week it happens", f'=IF($B$5="","",INDEX({span(head)},MATCH(MIN({span(r_end)}),{span(r_end)},0)))', None),
        (6, "Weeks below your minimum", f'=IF($B$5="","",COUNTIF({span(r_end)},"<"&$B$6))', "0"),
    ]:
        put(ws, f"D{r}", label, bold=True)
        put(ws, f"G{r}", formula, fmt, CREAM, "right", bold=True, color=NAVY)

    for c in range(1, TOTAL + 1):
        col = L(c)
        week = c - 1
        for r in (head, head + 1):
            ws[f"{col}{r}"].fill = fill(NAVY)
        if c == 1:
            put(ws, f"A{head}", "Week", bg=NAVY, bold=True, color="FFFFFF")
            put(ws, f"A{head+1}", "Starting", bg=NAVY, color="FFFFFF")
        elif c == TOTAL:
            put(ws, f"{col}{head}", "Total", bg=NAVY, align="right", bold=True, color="FFFFFF")
        else:
            put(ws, f"{col}{head}", f"Week {week}", bg=NAVY, align="right", bold=True, color="FFFFFF")
            put(ws, f"{col}{head+1}", f'=IF($B$4="","",$B$4+7*{week-1})' if week > 1 else '=IF($B$4="","",$B$4)',
                DAY, NAVY, "right", color="FFFFFF")

    def block(title, start, rows, total_row, total_label):
        put(ws, f"A{start-1}", title, bold=True, color=CRIMSON)
        for i, (label, vals) in enumerate(rows):
            r = start + i
            put(ws, f"A{r}", label)
            for w in range(13):
                put(ws, f"{L(FIRST+w)}{r}", (vals[w] * K or None) if example else None, MONEY, INPUT, color="0000FF")
            put(ws, f"{L(TOTAL)}{r}", f"=SUM(B{r}:N{r})", MONEY)
        put(ws, f"A{total_row}", total_label, bold=True)
        for c in range(FIRST, TOTAL + 1):
            put(ws, f"{L(c)}{total_row}", f"=SUM({L(c)}{start}:{L(c)}{total_row-1})", MONEY, bold=True)
        for c in range(1, TOTAL + 1):
            ws[f"{L(c)}{total_row}"].border = Border(top=thin)

    block("Cash in", r_in, CASH_IN, r_in_total, "Total cash in")
    block("Cash out", r_out, CASH_OUT, r_out_total, "Total cash out")

    for r, label in [(r_net, "Net cash for the week"), (r_end, "Cash at end of week"),
                     (r_room, "Room above your minimum"), (r_flag, "Status")]:
        put(ws, f"A{r}", label, bold=True, bg=CREAM)
    for c in range(FIRST, LAST + 1):
        col = L(c)
        prev = "$B$5" if c == FIRST else f"{L(c-1)}{r_end}"
        put(ws, f"{col}{r_net}", f"={col}{r_in_total}-{col}{r_out_total}", MONEY, CREAM)
        put(ws, f"{col}{r_end}", f"={prev}+{col}{r_net}", MONEY, CREAM, bold=True)
        put(ws, f"{col}{r_room}", f"={col}{r_end}-$B$6", MONEY, CREAM)
        put(ws, f"{col}{r_flag}",
            f'=IF($B$5="","",IF({col}{r_end}<0,"Out of cash",IF({col}{r_end}<$B$6,"Low","OK")))', None, CREAM, "right", bold=True)
    put(ws, f"{L(TOTAL)}{r_net}", f"={L(TOTAL)}{r_in_total}-{L(TOTAL)}{r_out_total}", MONEY, CREAM)
    for r in (r_end, r_room, r_flag):
        ws[f"{L(TOTAL)}{r}"].fill = fill(CREAM)

    ws.conditional_formatting.add(
        f"B{r_end}:N{r_flag}",
        FormulaRule(formula=[f'AND($B$5<>"",B${r_end}<$B$6)'], font=Font(color=CRIMSON, bold=True), fill=fill("F6E3E5")))

    dates = DataValidation(type="date", operator="greaterThan", formula1="36526", allow_blank=True,
                           showErrorMessage=True, errorTitle="First Monday", error="Enter a date, like 3/1/2027.")
    nums = DataValidation(type="decimal", operator="between", formula1="-1000000000", formula2="1000000000",
                          allow_blank=True, showErrorMessage=True, errorTitle="Numbers only", error="Enter a dollar amount.")
    ws.add_data_validation(dates)
    ws.add_data_validation(nums)
    dates.add("B4")
    for ref in ("B5:B6", f"B{r_in}:N{r_in_total-1}", f"B{r_out}:N{r_out_total-1}"):
        nums.add(ref)

    ch = LineChart()
    ch.title, ch.height, ch.width = "Cash at end of week", 7.5, 30
    ch.add_data(Reference(ws, min_col=1, max_col=LAST, min_row=r_end), from_rows=True, titles_from_data=True)
    ch.set_categories(Reference(ws, min_col=FIRST, max_col=LAST, min_row=head))
    ch.series[0].graphicalProperties.line.solidFill = NAVY
    ch.series[0].graphicalProperties.line.width = 28000
    ch.series[0].smooth = False
    ch.legend = None
    ch.roundedCorners = False
    ch.title.overlay = False
    ch.x_axis.delete = ch.y_axis.delete = False
    ch.x_axis.tickLblPos = "low"
    ch.y_axis.number_format = "#,##0"
    ws.add_chart(ch, f"A{r_flag+2}")

    ws.freeze_panes = f"B{head+2}"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 1
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    return ws


def start_here(wb):
    ws = wb.active
    ws.title = "Start here"
    ws.sheet_view.showGridLines = False
    ws.column_dimensions["A"].width = 5
    ws.column_dimensions["B"].width = 96
    put(ws, "A1", "13 week cash flow forecast", bold=True, size=18, color=NAVY)
    put(ws, "A2", "Free template from Growth by the Numbers · www.growthbythenumbers.com", color=GRAY)
    r = 4

    def section(title, lines, numbered):
        nonlocal r
        put(ws, f"A{r}", title, bold=True, size=12, color=CRIMSON)
        r += 1
        for i, t in enumerate(lines, 1):
            put(ws, f"A{r}", i if numbered else "•", align="center", color=NAVY, bold=True)
            put(ws, f"B{r}", t).alignment = Alignment(wrap_text=True, vertical="center")
            ws.row_dimensions[r].height = 30 if len(t) > 110 else 18
            r += 1
        r += 1

    section("Set it up", [
        "Open the Your forecast tab. Enter next Monday's date, your bank balance that morning and the lowest balance you're OK with.",
        "Fill in cash out first: payroll, rent, loans, insurance and taxes. You already know those dates and amounts.",
        "Fill in cash in by the week you expect the money to reach the bank, not the week you send the invoice.",
        "Enter every amount as a positive number. The sheet subtracts cash out for you.",
        "Look at the red weeks and decide what you'll move, collect or delay while you still have time.",
    ], True)
    section("Run it every Monday", [
        "Type last week's real numbers over the forecast, until cash at end of week matches the bank.",
        "Update the weeks ahead with what you've learned.",
        "Log the miss on the Weekly check tab, with one line on why. Your forecast gets better every time.",
        "Once a month, save a copy and start again from the coming Monday, so you can always see a full 13 weeks.",
    ], True)
    section("Good to know", [
        "Yellow cells with blue text are yours to fill in. Everything else is a formula.",
        "The Example tab uses made up numbers. It isn't a benchmark.",
        "Rename any line. To add one, insert a row in the middle of the list so the totals pick it up, then copy the Total formula down.",
        "This is a planning tool, not accounting, tax or lending advice.",
    ], False)
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True


def weekly_check(wb):
    ws = wb.create_sheet("Weekly check")
    ws.sheet_view.showGridLines = False
    for col, w in zip("ABCDE", (14, 20, 20, 16, 60)):
        ws.column_dimensions[col].width = w
    put(ws, "A1", "Weekly check", bold=True, size=16, color=NAVY)
    put(ws, "A2", "On Monday, type the ending cash you forecast. A week later, type what the bank says.", color=GRAY)
    for col, h in zip("ABCDE", ("Week starting", "Forecast ending cash", "Actual ending cash", "Difference", "What happened")):
        put(ws, f"{col}4", h, bg=NAVY, bold=True, color="FFFFFF", align="left" if col in "AE" else "right")
    for i in range(13):
        r = 5 + i
        put(ws, f"A{r}", f"='Your forecast'!{L(FIRST+i)}10", DAY, align="left", color="008000")
        put(ws, f"B{r}", None, MONEY, INPUT, color="0000FF")
        put(ws, f"C{r}", None, MONEY, INPUT, color="0000FF")
        put(ws, f"D{r}", f'=IF(OR(B{r}="",C{r}=""),"",C{r}-B{r})', MONEY, bold=True)
        put(ws, f"E{r}", None, None, INPUT, color="0000FF")
    ws.freeze_panes = "A5"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True


wb = Workbook()
start_here(wb)
forecast(wb, "Your forecast", False)
forecast(wb, "Example", True)
weekly_check(wb)
wb.properties.title = "13 week cash flow forecast template"
wb.properties.creator = "Growth by the Numbers"
wb.save(OUT)
