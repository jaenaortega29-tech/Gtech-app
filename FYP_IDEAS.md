# Ideas to take CMIS further as a BBIT final year project

## Already in the system (mention these in your report)
Role based access (RLS), offline-first PWA, BOQ and measurements, valuations and certificates, M-Pesa message parsing, material classification rules, earned value analysis, risk register, backup.

## Best additions (pick 2 or 3 and do them well)
1. **Forecasting with machine learning.** Predict completion date and final cost from past daily reports (start with linear regression, compare with the EVM forecast in Project health). Evaluate with error measures (MAE, RMSE) on test projects.
2. **M-Pesa Daraja API integration.** Pay suppliers / casuals from the app (B2C) and receive client payments (C2B / STK push) with automatic matching to invoices. Needs a small Supabase Edge Function.
3. **GPS + photo geofenced attendance.** Already has site coordinates and radius; add selfie check-in and anomaly detection (same device clocking in for many workers).
4. **Weather-aware scheduling.** Pull a forecast API, flag rain days against concrete or tarmac work, and log weather delays for extension-of-time claims.
5. **SMS / WhatsApp / email alerts.** Overdue invoice, low stock, high risk, report not filed by 6 pm.
6. **Swahili and English interface.** Matters for foremen and casual workers.
7. **Material price intelligence.** Compare supplier prices over time, flag purchases above the average, suggest the cheapest supplier.
8. **Drawing and document markup.** Attach pins and comments to drawings or photos (snagging).
9. **Reporting dashboard for banks / donors.** Public read-only progress link with an expiry.

## What your documentation must contain
- Problem statement, objectives, justification, scope and limitations
- Literature review of existing tools (Procore, Buildertrend, Excel and WhatsApp practice on Kenyan sites)
- Methodology (Agile / Scrum sprints are easy to justify)
- Requirements: functional and non-functional, user stories per role
- Design: use case diagram, ERD (tables are in `sql/`), data flow diagrams, architecture (browser PWA + Supabase + Postgres RLS), screen mockups
- Implementation notes: security (RLS, roles), offline queue, photo compression
- Testing: test plan, test cases per module, user acceptance testing with a real contractor, results table
- Conclusion, recommendations, references (APA), user manual (the Help page is a start)
