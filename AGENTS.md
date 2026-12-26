# Project architecture

- Cashier IP restrictions require a verified server-controlled ingress and protection against direct data access; never treat a browser-supplied IP or unverified forwarded header as authorization, because either can be forged.
- Sales are created only through the `pos_create_sale` database function (atomic, idempotent by `client_request_id`, totals computed server-side); the browser never writes invoices, items or payments directly, because client totals cannot be trusted.
- Role checks in policies and functions use `public.auth_has_role(role)`; `has_role(uuid, role)` is not executable by signed-in users.
- All GTI calls go through edge functions using `supabase/functions/_shared/gti/`; the base URL is a fixed sandbox allowlist and the password comes only from a backend secret, because credentials must never reach the browser or logs.
- Fiscal documents change state only through the claim/guard path (`fiscal_claim`, `comprobantes_guard`); an indeterminate GTI result becomes UNKNOWN and is never resent automatically, because GTI duplicates a repeated NumeroFactura.
- The GTI payload builder is pure TypeScript with no Deno APIs so Vitest can test it from `src`; do not add fields GTI has not validated.
- Integration-test documents (`is_integration_test`) are created only by `gti_test_create` from the `gti-test` function after its preflight and typed confirmation; they have no invoice and never move stock, because a test must not look like a sale.
- A sale's register and branch come from the caller's profile inside `pos_create_sale`; the browser does not send them, because a client-chosen register cannot be trusted.
- Test-only products (`products.is_test`) are hidden from `pos_products` and rejected by a trigger on `invoice_items`; only admins change the flag, because integration-test fixtures must never be sold.
- A product's `tax_rate`, `tax_code` and `tax_rate_code` are derived from its CABYS code by the `products_fiscal_stamp` trigger and re-synced by `cabys_codes_sync_products`; no client, form or function writes them, because the official catalogue is the only source of VAT.
