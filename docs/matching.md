# How the matching works

One sum holds for every result, and the tests check it on 2,000 random months:

    balance in the books + the effect of every cause = balance at the bank

Whatever the rules cannot name is shown as "Not explained". It is never hidden and never spread over other causes.

## The rules, in order

A line that is used by one rule is out of reach for the next. "Same payee" means that half the words or a cheque or invoice number agree.

| # | Rule | Result |
| --- | --- | --- |
| 1 | A payment that repeats, entered last month: the first ones at the bank this month belong to it, as far as the opening balances leave room | Carried over |
| 2 | Same amount and payee: within 5 days, then from before the period, then up to 45 days apart | Matched. An entry that was in the books twice last month is not used when this month has the same bill typed wrong. More than 10 days apart needs a yes from the person, unless both carry the number of one cheque, which no other payment has. So does a payment that repeats when it was entered more than 2 days after the bank paid it, near the end: it may be the next one, with this one missing |
| 3 | Same amount within 5 days, other name | Matched, and listed |
| 4 | One line against 2 to 6 that add up to it within 5 days, also with up to six fees or refunds taken off first | Matched when every payee agrees and only one set fits. Otherwise it needs a yes |
| 5 | Same payee within 5 days, and the figures look like a typing slip: two digits swapped, one digit wrong, missing or extra, or the point in the wrong place | Typed wrong |
| 6 | Same figure on the wrong side | Money in entered as money out, or the reverse |
| 7 | An entry just like one that already has its partner, up to 5 days apart, or up to 10 when it does not look like a payment that repeats | Entered twice, unless the next statement is there and shows it reached the bank |
| 8 | Same amount up to 45 days apart, other name, no other candidate | Needs a yes |
| 9 | In the books up to 10 days after the period, and the bank has no later line for it | Dated in the next period |
| 10 | Same payee and within 10% of the amount | Typed wrong |
| 11 | At the bank before the period, entered inside it | Settled, no cause |
| 12 | On the statement only | Missing from the books. When the books have the same payment weeks later, the page says to correct that date instead |
| 13 | In the books only, in the last 10 days | Not at the bank yet. If another entry within 10 days has the same amount, it needs a yes. So does one with the invoice or cheque number of an entry that already has its partner, and one that is also there as its parts or as their sum. Takings that the bank pays in later in one sum, also after a fee, count as on their way |
| 14 | In the books only, earlier | In the books only |

An entry and its own reversal in the books, up to 45 days apart, are set aside together and listed: the bank never saw either.

Lines that a person matched by hand go first and are out of reach for every rule. A person can also change the 5 days, and say that two names are the same payee.

After that, an entry left over in one account and missing from another account of the same client becomes "Entered in the wrong account". This is looked for over the whole time of every account, so a single month, all months together and the board say the same.

## The dates

When the statement prints its period, the check covers that period. Otherwise the balance at the bank is only known at the last line, so the check ends there. When the books go on after it, the page asks whether the statement runs to the end of the month. The proof says so when a person chose the end date. That date is dropped when a later statement is added, and the page says so when the statements go on after a chosen date.

When three or more lines of the statement fall before the first or after the last entry of the export, those days were probably not exported. The page asks for a longer export before anything is added to the books, and what such an export lacked is never listed as a correction.

## When a result is called proven

All of these have to be true:

- Both closing balances are known, and the one of the bank comes from the file. A balance of the books that a person typed must not contradict the balances in the export.
- Every balance the bank printed adds up, and no line of the statement was unreadable.
- Statements join up. A gap where the balance changed, or a whole month without a statement, is a cause of its own. When the balance is the same on both sides and the books have nothing in those days, a person can say that nothing happened, and the proof repeats that.
- Nothing is left but entries that have not reached the bank yet.
- Every match and entry that needs a yes has one.
- The end date is at most 7 days after the last line of the statement.

## How well it does

`tests/planted.test.ts` has 24 invented months with 120 planted mistakes. All are named with the right kind and amount, with nothing extra. The rule about a bill entered twice last month was written after looking at a miss, so this guards against getting worse and is no score for unseen books.

Larger runs on 26 and 27 December 2026, on invented years of a small business, 400 to 600 for each kind of book:

- Clean books: 99 to 100% proven without a question. With cheques that take up to 25 days, 64%: a cheque older than 10 days is shown until the person says it is on its way.
- One, two or three planted mistakes: 95 to 99% named with the right kind and amount.
- One planted mistake in a month with weekly wages, about 9,800 runs: 19 were called proven. In 15, a payment was entered a second time with a date after the last day of the check, which does not touch that check. In the other 4, a waiting payment of the same round amount to another shop took the place of the missing one. The page and the proof both say that a line was matched with a name that differs.
- Clean books checked month by month, four kinds of about 2,500 months each: 19 showed a cause that was not there.
- The hardest set: 60 correct businesses with weekly card payouts that take off a fee, bills paid together, and round amounts that repeat, checked month by month. 28 of 360 checks showed a cause that was not there, so on books like these look at each cause before you change anything.

Real books will do worse. These figures only show that changes do not make it worse.

## Where a person has to look

- Two payments of the same amount, close together and with unlike names, can be paired the wrong way round. The difference is right either way.
- A match by amount alone can hide two mistakes that cancel out exactly. Pairs with other names are listed on the page, and the proof says how many there are.
- The person can take a match apart, say that an entry is real and waiting, and correct the dates and balances.

Settings are in `Settings` in `src/core/reconcile.ts`. The same files and settings always give the same answer.
