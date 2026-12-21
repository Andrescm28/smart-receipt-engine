# Project architecture

- Cashier IP restrictions require a verified server-controlled ingress and protection against direct data access; never treat a browser-supplied IP or unverified forwarded header as authorization, because either can be forged.