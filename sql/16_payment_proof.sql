-- Run after 15. Safe to run more than once.
-- Keeps the confirmation for every payment: the M-Pesa / bank message, cheque details, cash receipt, and a photo of the proof.
alter table boq_payments
  add column if not exists confirmation_text text,   -- pasted M-Pesa or bank message, or typed cheque / cash details
  add column if not exists cheque_no text,
  add column if not exists bank_name text,
  add column if not exists cheque_status text,       -- issued | cleared | bounced
  add column if not exists receipt_no text,
  add column if not exists proof_path text;          -- file in the site-docs bucket

alter table client_payments
  add column if not exists confirmation_text text,
  add column if not exists bank_name text,
  add column if not exists proof_path text;
