# CLAUDE.md — Simtec System

Static HTML on GitHub Pages at `app.simtectp.com` (repo `nkeats/simtec-system`).
Database, edge functions and storage: Supabase `jvqjoenaungubpoegyvf`.
Australia is a **different** project, `ftzxndwjghteklcrpfus`.

These are the standing rules for working on this system — the ones that cost
money when broken. This file is not a summary of the system and does not depend
on any other document: every rule below carries its own reason and its own
instruction.

The fuller picture is in the current handover, kept out of the repo because it
names customers — **ask Nigel for it.**

---

## THE RULE ABOVE ALL OTHERS

> ⚠ **NEVER ASSUME — ASK.** Do not build, change, deploy or "improve" anything
> without asking Nigel first, even when the next step looks obvious or is a
> small extra alongside what was asked for.

> ⚠ **ROBUST · SIMPLE · SECURE. Double check everything before changing
> anything.** Every time Nigel has had to repeat this, it was because something
> was changed — or asserted — on a first impression.

**Claude does not push.** Claude produces the file, Nigel pushes it via GitHub
Desktop. Verify what is live by fetching the raw file — never assume a push
happened, and never assume it didn't. Migrations and edge functions Claude does
apply directly.

---

## THE RULES THAT COST MONEY WHEN BROKEN

These are not style preferences. Each came from a real fault.

### ⚠⚠ One definition of what has been paid

`order_paid_total()` is the single definition of what an order has paid, and
`rebase_paid_totals()` writes the cached `amount_paid_to_date` from it.

**Never write `amount_paid_to_date = amount_paid_to_date + x`.** To change a
paid total, call `rebase_paid_totals()` and let it recompute — never do
arithmetic on the cached column, anywhere, for any reason.

That addition existed in the reconciler (v19) and in the reward-card redemption,
and both silently undid the office's corrections. **Two sources of truth for one
payment is the recurring money bug in this system.**

### ⚠⚠ One authority for points

The trigger `award_points_on_payment` is the only thing that writes to
`points_ledger`. A caller that can measure something the trigger cannot — like
whether a customer was behind **before** a payment landed — records its
judgement on the row, in `sim_payments.points_eligible`, and lets the trigger
act on it.

**Never write points from two places.** On 4 September the trigger and
`record_stripe_payment` both did, and a genuine extra payment would have earned
2,000 points instead of 1,000.

### ⚠⚠ Rewards fail closed, money fails open

If a customer's position cannot be computed, **record the payment and award
nothing.** The money must land either way; the points can be added by hand
afterwards. Giving points we did not mean to give is harder to undo than adding
them late.

### ⚠⚠ A query in the SQL editor is not what the page sees

It runs as the owner, read-write, with no row security. This has cost days:

- a view joining `auth.users` worked perfectly and returned "permission denied"
  for every real user;
- a policy that queried another RLS-protected table saw nothing and refused
  every insert;
- `home_alerts_v2` was marked `STABLE`, so the browser ran it **read-only** and
  the self-test — which writes a probe row — failed continuously for three days
  while passing every time it was run in the editor. **Volatility changes
  behaviour between the editor and the page.**

**Test with `set local role authenticated` and real JWT claims.**

### ⚠⚠ A backup of customer data is customer data

Any backup or copy of a table holding customer data gets row security enabled
and grants revoked from `anon` and `authenticated` **at the moment it is
created — in the same migration, not later.** RLS with no policies is the
correct state for a backup: it denies everyone, and the service key still
restores from it.

`bak_au_clients_20260824` held the entire Australian client book — 625 rows of
names, balances, addresses and phone numbers — readable by `anon` for eleven
days. Supabase's advisor found it, not us. Two sibling tables created the same
day were locked down; **the backup was missed because backups were not on the
checklist.**

### ⚠ A silent failure is a bug, even when the code "works"

A greyed-out button that will not say why, a blank panel that looks identical to
an empty one, a "sent" that means "accepted by the API". **Say what happened.**

### ⚠⚠ The database returns at most 1000 rows per request — and says nothing

A page (or edge function) that reads a table or view in one request gets the
first 1000 rows and no warning. `sim_orders` passed 1000 on 9 Dec 2026: the
sales report lost that day's newest sale plus 39 older orders, and the
delivery board lost 40 orders' clearance and fell back to old rules for them.

**Any read that could ever return 1000 rows must be paged** — `.order()` on a
unique column, then `.range()` in steps of 1000 until a page comes back short.
Unordered pages can overlap or skip. Narrow reads (one customer, one pay run)
are fine. Better still, do the sum in a database function and return the answer.

### ⚠ `exception when others` will disguise your own bug as a real fault

A migration referenced a column that does not exist; the handler reported it as
"the health check cannot record a finding" — 40 failures out of 40.

### ⚠ When a policy on a parent table changes, check the children

Parent and child policies move as a pair — change both together, then test a
real insert end to end as the role that will run it. Loosening `sim_orders`
without `sim_order_items` would have saved orders with no products on them —
worse than no order, and far harder to spot.

### ⚠ Bonus descriptions print on the consultant's invoice, verbatim

Seven people nearly received a tax document reading `__ACCREDITATION__`.

### ⚠ Look at the rendered thing

Open the page, or the PDF, and look at it before calling it done. A missing font
glyph, a ghost price drawn by a second text layer, the word "bullet" printed
over every line — none of these appear in any automated check.

### ⚠ There is a test suite — add to it

`run_tests()`, `test_ezidebit()` and `test_delivery_gate()` exercise 25 rules
against a throwaway customer and delete it when they finish.
`run_tests_and_report()` runs nightly at 19:20 and logs failures as system
errors. **Add a test when you add a rule.**

**A test run must never be dated today.** Driver test runs use `2099-01-01` — a
run dated today can have a real crew member signing on attached to it, and the
harness then deletes it.

---

## HOW THIS HAS GONE WRONG BEFORE

Everything below passed a check and was still wrong.

- **A stale check is worse than no check.** Re-run the check at the moment you
  report it, and say when you ran it. Files were twice reported as unpushed on
  the strength of a check run earlier and never repeated.
- **When Nigel says it is still there, it is still there.** A direct observation
  of the live system outranks your test result: assume the test is wrong and go
  and find out why. He was right three times running on the self-test banner
  while every test said otherwise.
- **Grep can match your own comment.** Compare fingerprints, not text.
- **Parsing clean is not working.** Load the page and watch it run. One whose
  JavaScript parsed perfectly could not run at all — no library loaded, no
  client created.
- **A test harness can lie.** Confirm the harness reproduces the real
  conditions before trusting what it tells you. Node silently kept its own
  user-agent and made every device look like an Android.
- **Extraction is not rendering.** Look at the page image, not the text you
  pulled out of it. The PDF that printed "bullet" over every line extracted
  perfectly.
- **Deploy the file, not a placeholder.** Check what actually landed after
  every deploy. A stub was once deployed over the live reconciler.
- **Check the whole match set.** When a rule matches on a string, look at
  everything it does and does not catch. "Delivery" instead of "Delivery fee"
  produced a wrong sales figure within hours — a typo, and the report's rule was
  fragile enough to trip on it.
