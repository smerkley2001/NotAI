-- Change the default only after the application can render v3. Existing jobs keep their version.
alter table public.order_print_jobs alter column renderer_version set default 'notai-print-v3';
