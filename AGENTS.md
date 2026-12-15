# Architecture rules

- Send document and inventory files through server-issued, non-overwriting signed upload grants; validate admin sessions and inventory access keys before issuing restricted grants, so public submissions work without unrestricted storage write policies.
- Serve Conselho Fiscal submissions through `secure-api` without form-type or reference-month cutoffs; page submission reads and batch signature lookups so the complete history remains available beyond API row and URL limits.