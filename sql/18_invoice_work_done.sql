-- Run after 17. Safe to run more than once.
-- Lets an invoice keep its "work done" wording (written from the daily reports, then edited if needed).
alter table invoices add column if not exists work_description text;
