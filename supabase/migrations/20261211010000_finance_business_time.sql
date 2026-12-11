-- Los casts de timestamptz a date deben respetar el día comercial de Argentina.
ALTER FUNCTION public.finance_record_settlement(uuid, numeric, text, timestamptz, text, uuid)
  SET timezone TO 'America/Argentina/Buenos_Aires';
ALTER FUNCTION public.finance_stage66_snapshot(date, date)
  SET timezone TO 'America/Argentina/Buenos_Aires';
ALTER FUNCTION public.finance_stage8_payments_slice(date, date)
  SET timezone TO 'America/Argentina/Buenos_Aires';
