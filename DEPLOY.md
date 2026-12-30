# Put Contractors CMIS online (Vercel)

1. Supabase: run RUN_1 (or your existing setup), then RUN_3, RUN_4, RUN_5_SCHEDULE.sql, RUN_6_PORTFOLIO.sql and RUN_7_FLOORS_INVOICES.sql once each.
2. js/config.js must hold your Supabase URL and the publishable key (sb_publishable_...). Never the secret key.
3. Test locally: `npx http-server -p 8000 -c-1 -o` in this folder.
4. Deploy: `npx vercel login`, then `npx vercel --prod` (framework Other, no build command, output `./`).
5. Supabase > Authentication > URL Configuration: set Site URL to the Vercel link and add it under Redirect URLs.
6. Phone: open the link in Chrome > menu > Add to Home Screen.
7. Update later: save changes, run `npx vercel --prod` again.
.vercelignore keeps sql/, seed/, RUN files and docs off the public site.
