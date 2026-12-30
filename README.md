# Contractors CMIS

## Setup
**Easiest:** open ONE of these files, copy everything, paste into Supabase > SQL Editor > New query, click Run:
- `RUN_1_NEW_SUPABASE_PROJECT.sql` if nothing has been run yet.
- `RUN_2_ALREADY_RAN_00-11.sql` if 00 to 11 are already done.
The numbered files below are the same code, split up.

1. Supabase SQL editor: run the files in `sql/` one at a time, in order: 00 ... 11. (If you already ran 00 to 10, run only `11_upgrade.sql`.) Optional: `12_test_building.sql` adds a test project with a BOQ, measurements, payments and reports.
2. Put your project URL and publishable key in `js/config.js`.
3. Supabase > Authentication > Sign In / Providers > Email: switch OFF "Confirm email" while testing.
4. Serve the folder (VS Code Live Server, or `python -m http.server 8000` in this folder) and open `index.html`.
5. Offline mode and the phone app need https (for example Netlify) or localhost.

## Roles
| Role | What they do |
|---|---|
| Contractor | Owner. The first account ever created. Sees every project (All projects overview), creates projects of any kind, sets roles, keeps the team chart, assigns people to projects, switches features on and off. |
| Site manager | Links contractor, foreman, QS and client on the sites they are assigned to. Manages materials in and out, site bills, cash requests, labour and attendance. |
| QS | BOQ, invoices, client payments, valuations. Reads progress and bills. |
| Foreman | Daily report (photos are optional), quick ledger, attendance, bills and cash requests. |
| Client | Sees progress, weekly report, invoices, payments, and the bills they are asked to pay. |

## First-time flow
1. Sign up the first account: it becomes the contractor.
2. Everyone else signs up (they start as client). Contractor: More > Users & roles to set the role.
3. Contractor: More > Sites to create a site. More > Site team to tick who works on it and pick the client.
4. Everyone except the contractor chooses their site when they log in and only sees that site.

## Quick ledger (Materials > Quick ledger)
Log many items in one list. Each row has date, item, quantity and unit price (or total). Totals update as you type.
Paste lines such as `4 ballast @ 30000`, `600 cement @ 850`, `Steel bar D12, 200, 1100, 2026-11-18`.
Choose "Delivered / bought" or "Used on site", then Save all.

## Optional features (More > Features, contractor only)
Dashboard, loss alerts, cash approval, M-Pesa records, notifications, exports, offline mode, audit log, timeline.

## New in this version

### Projects of any kind, with a contract amount
More > Projects: a project can be a building, road / tarmac, civil works, drainage and water, electrical, plumbing, landscaping, renovation or other. Each has a contract amount, contract ref, signed date, start / end dates, scope and client. The foreman's daily-report stages change to fit the project type (for a road: clearing, earthworks, sub-base, base course, priming, tarmac laying, kerbing, road marking...).

### Paste M-Pesa (Money > Paste M-Pesa)
1. Paste one or many M-Pesa or bank messages, for example `Dear Josphat ... You have deposited KES2500.0 MPESA ref: TBP0ELKDRU to account XX6225 for CAROLYNE MUGURE WANYOIKE through Absa Bank Kenya PLC`.
2. Say what it is for: add `=> formwork` after the message (or on the next line), or type a word in the box. The system finds the matching BOQ item. You can change it in the list.
3. Check the code, amount, date and name, then Save. Each payment is charged to the BOQ item, the balance left is worked out (budget minus everything paid so far), and a dated line goes in the Payment ledger. A code can only be saved once.
4. Choose "Client payment received" for money coming in, or "Plain payment line" (no BOQ item) for payments that do not belong to a BOQ line.

### BOQ tracker and Payment ledger (Money)
BOQ tracker: budget, paid, balance and % used for every line, by section, with payment history and a + Pay button. The Payment ledger lists every line by date with the balance left on its BOQ item after it, filters, exports, and an "Add a payment line" form for cash or bank payments.

### BOQ measurements (Money > Measurements)
Pick a BOQ item, then add measurement lines: date, location, Nos x length x width x height. Leave a dimension empty if it does not apply; with no dimensions, Nos is the quantity itself. Choose Deduction for openings and voids. The screen tallies the quantity measured, the % done and the value of work done for every BOQ line, and warns when a line is measured above its planned quantity.
You can also paste lines for the chosen item, one per line, for example `Column C1, 4 x 0.3 x 0.3 x 3` or `- Door D1, 2 x 0.9 x 2.1` (a leading `-` is a deduction). Numbers are read in the order Nos, length, width, height. Check the preview, then Save.
Site manager, QS and contractor can add and delete lines; everyone else has no access.

### Live board (Progress > Live board)
Builds itself from what is on file: key numbers, a "what needs attention" list written from the data, charts (progress vs plan, BOQ by section, BOQ payments over time, where the money went, workers per day, stages, contract vs received), the project team, open issues, equipment, cash requests and recent activity. Refreshes every two minutes.

### Reports (Reports > Report centre)
Progress, Financial, BOQ statement, Materials, Labour, Contract and client statement, and (contractor) All projects summary. Choose a period (this week, last week, this month, last month, last 30 days, project to date, custom). Print / PDF or Excel (CSV).

### Team chart (Team chart, contractor only)
People: add foremen, engineers, architects, quantity surveyors, site managers and anyone else, with who they report to. Team chart: the chart for all projects or one project. Assign projects: tick a person against a project. If the person has a login linked as site manager, QS or foreman, ticking also gives them access to that project. Engineers and architects who need to log in: set them to Site manager under Users and roles.

Note: payments recorded against BOQ lines are tracked on their own (BOQ tracker, ledger). They are not added to "Spent so far", because that figure already counts materials, labour and bills recorded elsewhere, and adding both would count some money twice.

## Layout and payment confirmations (file 16_payment_proof.sql, run after 15)
**Left menu:** every module is now a line in a menu down the left side (on a phone, tap the ☰ button). The first line, **Dashboard**, shows shortcut tiles for every module you may open and, under them, the contractor dashboard (or the project overview for other roles).

**Payment confirmations (Money > Payment ledger > Add a payment line):** choose how it was paid and fill in the proof:
- M-Pesa: paste the message in the Confirmation box. The code, amount, date and name fill in by themselves.
- Cheque: cheque no., bank, status (issued / cleared / bounced) and the message or note.
- Bank: bank reference and the bank message.
- Cash: receipt no. and who received it and when.
You can also attach a photo of the cheque or receipt. Each ledger line then has a **Proof** button showing it all. Paste M-Pesa (Money) and Client payments keep the original message too.

## Photos under 50 KB, invoice PDFs, payment statements
- **Photos:** every photo is shrunk on the phone until it is under 50 KB (smaller size and lower quality are tried step by step) before it is uploaded. PDFs are not shrunk, so keep uploaded PDFs small.
- **Invoice PDF:** Money > Invoices has a PDF button. The client sees **Receipt PDF** only once the invoice is paid (status paid, or payments linked to it cover the amount). It shows the invoice, the payments received and the balance.
- **Payment statements (QS, site manager, contractor):** Money > Payment statements. Pick main or labour BOQ, a section (formwork, casting...) or one item, and optional dates. Download a PDF or Excel with the budget, every payment (method, code or cheque number), the balance after each one, and the balance due.

## Change orders and payment certificates (file 17_change_orders_certificates.sql, run after 16)
- **Money > Change orders:** record extra work (positive) or omitted work (negative). Flow: Draft, Submit, then the QS or contractor Approves or Rejects. Approved ones change the **revised contract sum**. Each has a PDF with signature lines. Clients can read submitted and decided ones.
- **Money > Payment certificates (QS, contractor):** enter the gross value of work done to date (pre-filled from BOQ measurements) and the retention %. It works out retention, net value, less earlier certificates, and the amount due now. Mark it Issued or Paid. The PDF has signature lines. Clients see only issued or paid ones.

## Work done on the invoice (file 18_invoice_work_done.sql, run after 17)
Money > Invoices > **Work done** (QS, contractor): the system reads the daily reports filed since the previous invoice and rewrites what the foreman wrote in formal wording (for example "Fixed formwork for column C1" becomes "Formwork was erected for column C1."). You can edit the text and save it. The invoice PDF then shows it under **Work done**; if nothing was saved, the PDF writes it from the reports automatically. The rewriting is done by built-in rules on the phone (no internet), so it covers common site phrases; always read it before sending.

## Profit and formal work log (no new SQL)
- **Money > Profit (contractor only):** for the selected project it shows the value of work done (from measurements on the main BOQ), what has been spent (materials, daily labour, labour payments, subcontractors, bills paid by the contractor), profit and margin to date, invoiced, received, cash position, and a projected cost and profit at completion. Short warnings appear when spending is ahead of the work done, the client owes money, or work is not yet invoiced. There is a PDF. A tick box adds payment ledger lines, off by default so nothing is counted twice.
- **Report centre > Progress report:** the Work log column now uses the same formal wording as the invoice.

## Material ledger: categories, subcategories and a full register (file 19_material_categories.sql, run after 18)
- **Paste 100+ items:** Money/Materials > Ledger sheet (paste from Excel, import a file, or type). Each row has its own date, supplier, quantity and price. A new **Category** column shows where each item will go.
- **New items:** the system sorts every new item into a category, subcategory and unit using a built-in rulebook (cement, aggregates, steel, blocks, timber, roofing, plumbing, electrical, finishes, doors and windows, other). A box lists them for you to **check and correct before saving**. Guesses are marked "check".
- **Accuracy checks:** the sheet flags rows where price × quantity does not equal the pasted total, possible duplicates, incomplete rows and items not in the catalogue.
- **Tally > By category:** the whole material ledger, then a section for every category and subcategory, with each item's total quantity, unit price, cost, and every purchase with its date and supplier. It has totals for each subcategory, category and the whole ledger, a date filter, PDF and Excel. If older items have no saved category, one button saves them to the catalogue.

## Report flow (file 20_report_flow.sql, run after 19). All under the Reports menu
- **Daily review (contractor, site manager; QS and foreman read):** each daily report shows the work done, the number of workers and their pay, and the cash asked for. The contractor writes a comment or correction and the next work. The foreman sees it.
- **Client weekly report (contractor releases):** built from the week's daily reports in formal wording. It lists the trades on site without head counts, the value of work done by BOQ section (from measurements), first-in and last-out times, the guard shifts, a note, and next week's work. Everything can be edited. The client sees it only after **Release to client**, and never sees worker numbers or what was paid. The client's old raw weekly page is removed from the client menu.
- **Rectifications:** the client (or contractor) raises a notice with the place, the problem and a photo. The contractor gives it to the foreman or a subcontractor with an instruction and a date. The foreman marks it fixed with a note and photo. The client confirms or reopens it. Each notice has a printable letter.
- **Upcoming needs:** the foreman lists the work that is coming and what it needs. The contractor approves it (with additions) or returns it. The client sees only approved ones.
- **Security log:** log guard shifts (who, started, ended) and see when people first came in and last left, from the roll call.

## Site access (file 15_access.sql, run after 14)
The first page now shows a short brief and the sites running. Everyone signs in, then enters a site. "Main Site" is created open to everyone. Other sites are private: the person taps "Request access", and the contractor approves under the **Access** button (`access.html`), which also lets the contractor tick people into sites and mark a QS/accountant as "All sites". Create the contractor account yourself first, then turn off public signups.

## Photos and storage (free tier)
Photos are shrunk on the phone before upload (max 1280 px, JPEG), so a 4 MB photo becomes about 150 KB. Supabase free gives 1 GB of files, about 6,000 photos. Tips: ask foremen for 2 to 3 photos a day, and delete old photos of finished projects.

## Hosting on Vercel (free)
1. Put this folder in a GitHub repository.
2. vercel.com > Add New > Project > import the repository. Framework: Other. No build command. Deploy.
3. Supabase > Authentication > URL Configuration: set Site URL to your Vercel address, and add it to Redirect URLs (needed for password reset).
4. Open the Vercel address on a phone and choose Add to Home Screen to install it.

## Version 2 upgrade (run sql/23_messaging_extras.sql once, optional)
- **Colours (🎨 button, top bar):** 7 app colours (amber, ocean, forest, royal, crimson, teal, graphite) and 5 document colour schemes (classic, navy, forest, burgundy, black and white) or "match the app". Remembered per device.
- **Documents:** every PDF now has a coloured header with project and reference number, a written Summary (yours plus one worked out from the tables), tables with repeating headings and right-aligned figures, Notes, signature boxes and page numbers.
- **Messages:** unread counts that stay, last-message preview, search, group chats, reply, edit, delete, read ticks (✓✓), pin, emoji reactions, urgent/delivery/approval/issue tags, quick replies, browser notifications. Pins and reactions need file 23.
- **Materials > Quick fill:** the whole catalogue is already listed, so you only type quantities. Modes: Delivered (supplier, driver, delivery note typed once), Issued to work (pick the BOQ item once), Stock count (count what is left; the system posts what was used). Paste a list to fill quantities automatically. Saves as one batch you can undo.
- **Materials > Delivery to work:** per material who delivered it, what came in, what it was used for and what is left; per work the materials issued against the BOQ quantity measured, cost per unit, and checks. Written summary, charts, PDF/Excel.
- **Money > Smart measure:** paste measurements for many BOQ items at once ("Slab 6m by 4m by 150mm", "Wall 12 m", "Plaster 45.5 sqm"). Each line is matched to its BOQ item and the new tally is shown before saving. Measurements now also show section charts and a written summary.
- **Approvals:** waiting-time, weekly sent/decided, funnel and approval-rate charts, sticky bulk bar showing ticked total, sort and urgent filters.
- **Contractor dashboard:** approve/reject from the dashboard, rings, trends, money in/out, cost split, profit, upcoming deadlines, cards or table view, PDF/Excel.

## Version 3: easier to use, plus project health, risks and backup (file 24_risk_register.sql, run once)
Run `sql/24_risk_register.sql` (or `RUN_3_NEW_FEATURES.sql`, same code) in Supabase > SQL Editor. Everything else is already wired in (`js/extras.js`).
- **Search (🔍 or Ctrl+K or /):** type a word such as "invoice" or "daily report" and jump straight to that screen. Only screens your role may open are listed.
- **Quick add (+ button, bottom right):** one tap to the daily jobs: daily report, materials, M-Pesa, cash request, issue, risk, message. Each role sees only its own actions.
- **Get started checklist (Dashboard):** a short list per role that ticks itself off as data is entered (contract amount, BOQ, team, first report, measurements, invoice). Can be hidden.
- **Progress > Project health (contractor, site manager, QS):** earned value analysis. Shows PV, EV, AC, schedule index (SPI), cost index (CPI), forecast cost at completion (EAC), forecast finish date and days late, a red / amber / green status written in plain words, a planned-vs-actual progress chart, top open risks and a PDF.
- **More > Risk register:** risk, type, likelihood (1-5), impact (1-5), score (colour coded), what we will do, owner, date, status.
- **More > Backup & export (contractor):** one-click full JSON backup of a project, and CSV export of any table.
- **More > Help:** guide for your role, searchable FAQ, glossary and shortcuts.


## Reminders & Activities (SQL file 25)
Run `sql/25_reminders_activities.sql` in Supabase SQL Editor after the existing site roles (`09_roles_sites.sql`) and notifications (`08_features.sql`) have been installed.

- **Foreman > Reminders & Activities:** schedule a named activity for a specific project and date, with a description. The contractor and site manager receive an in-app notification automatically.
- **Contractor > Reminders & Activities:** view upcoming, due-today, overdue and completed activities for the selected project. Mark work complete, add a completion note and upload a photo as evidence.
- **Assign / transfer to foreman:** choose a foreman already assigned to the project and add instructions. The foreman receives an in-app notification; the assignment remains in the activity history.
- Activities are project-scoped and retain their status, dates, assignment and completion evidence.

The existing `site-photos` Supabase Storage bucket is used for completion photos. This feature requires the SQL migration to be run before the new screens can load data.


## Schedule & Gantt (SQL file 26)
Run `sql/26_schedule.sql` once. Progress menu gets three screens:
- **Schedule & Gantt:** bars with % done, red outline on the critical path, today line, baseline under each bar, milestones, late tasks in red, Day / Week / Month zoom, PDF.
- **Programme:** add tasks (with the task they follow), edit dates and % inline, create a starter programme from the project type, save a baseline, shift all unfinished tasks after a delay.
- **3-week lookahead:** tasks and foreman activities for the next three weeks, week by week.
Contractor and site manager edit; foreman updates %; QS and client read.


## Extension of Time and S-curve (SQL file 27)
Run `sql/27_eot.sql` once. Progress menu gets **Extension of time** (raise a claim with cause and days, contractor or site manager approves or rejects and can shift the unfinished tasks and planned finish) and **S-curve** (planned vs actual progress with SPI).

## GTech Structures add-on (run sql/28_gtech.sql, or RUN_4_GTECH.sql, once)
- **Sites front page** (contractor lands here): company name at the top (Edit company), every site as a card with floors, units and progress. Add site, Edit (rename, location, client, floors, units per floor, bedrooms), Mark completed / Reopen, Archive / Restore, Open.
- **Seeded sites:** Rothiroine Construction Site (client Josephat Mbogwaka Njeri, 6 floors, 4 two-bedroom units a floor), Riafai Town (6), Dumberi Town (6), Kirigiti Stadium (5), Spring Valley Renovation. Rename or correct any of them on the Sites page.
- **Live updates in the staff feed:** every photo a foreman adds to a daily report, and every site check-in, posts to that site's General chat (Messages).
- **Foremen:** My day (check in at each site: people on site, supervision, progress), Today (who is where), Allocate (plan sites per foreman per day, several allowed), Profiles (photos), Daily report (printable, per site per day).
- **Receipts:** Money > Receipts prints a payment receipt with a QR code.

- **Ruthiruini site photos:** 37 photos are in `seed/ruthiruini/`. Open the Ruthiruini site, then Progress > Site photos, set a date for each group and press Load photos. They are grouped by stage in the order taken. Re-run `sql/28_gtech.sql` first so the loaded photos do not flood the staff feed.


## Going online
See DEPLOY.md. RUN_5_SCHEDULE.sql creates the schedule and extension-of-time tables in one go.

## Portfolio, quote requests and report-to-task link (SQL file 29)
Run `sql/29_portfolio.sql` (or `RUN_6_PORTFOLIO.sql`) once. **More > Portfolio** (contractor) edits the projects on the public page `/portfolio`, shows or hides each one, and uploads photos (shrunk to about 200 KB). **More > Quote requests** lists enquiries from the page form. Foremen see a **Task progress today** box in the daily report; the percentages are saved with the report. Backup & export is under More.
