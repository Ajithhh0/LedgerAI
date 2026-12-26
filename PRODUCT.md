# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

First, the person who hosts it: someone on a monthly salary in India with rent, EMIs and credit
cards, who checks the app and adds spending on an iPhone several times a day, often one-handed and
in a hurry. They review the month, import statements and split bills on a phone or a laptop.

Second, others who host it themselves, on iPhone, Android, tablet or desktop.

## Product Purpose

LedgerAI is a strict budget planner you host yourself. It counts bills, EMIs and card dues first, then tells
you what is safe to spend today. Your data stays on your own computer or server.

It succeeds when the user knows what they can spend before they spend it, and reaches payday with
every bill paid.

## Positioning

Safe to spend is worked out from what is really held, less everything already owed, and overspending
today lowers every day left. Budgets are strict: raising one needs a written reason and a 24-hour
wait.

## Operating Context

- Installed on the phone's home screen as a web app. The server is often a personal computer that
  may be asleep, so entries are made offline and sync later.
- Entries come from typing, bank and card statement PDFs, and photos of bills.
- Real use includes being short of money: ₹0 safe to spend, overdue bills and budgets that are over.

## Capabilities and Constraints

- Pages: Today, Activity, Accounts, Spending, Budget, Split, Savings, Settings, statement import,
  login and registration. Phone tabs: Today, Activity, Budget, Split, Savings, Settings.
- Next.js, React, Tailwind, shadcn/ui and Motion, in light and dark. Phone, tablet and desktop.
- Amounts are Indian rupees by default, grouped as ₹1,41,885. The currency can be changed.
- Terms: safe to spend, budget (a category's monthly limit), EMI, piggy bank, streak (days without
  takeout), settle up. Entry types are Spent, Received and Moved.
- "Add entry" sits beside a page's heading on wide screens and within thumb's reach on phones. It is
  not in the sidebar.
- Undecided: hosting on a rented server, a savings forecast, AI suggestions and price predictions.

## Brand Commitments

- Safe to spend stays the first and main thing on Today.
- The pages and phone tabs stay where they are.
- The current colours are not a commitment. The owner wants them replaced.

## Evidence on Hand

- Made-up statements and a made-up bill in `apps/web/e2e/`, and test data in `apps/web/e2e/*.spec.ts`.
- There is no logo, and there are no testimonials, user numbers or public demo. Don't invent any.
- Never use real statements or names. `private/` is off limits.

## Product Principles

1. What is already owed comes before what can be spent.
2. Say the hard number plainly, then what to do about it.
3. Adding an entry takes seconds, even offline.
4. Every total can be explained from its entries.
5. Private by default. Nothing leaves the user's own server.

## Accessibility & Inclusion

Existing practice to keep: levels are shown in words as well as colour, charts have a table, controls
work from the keyboard, touch targets are at least 44px, and reduced motion is respected.
