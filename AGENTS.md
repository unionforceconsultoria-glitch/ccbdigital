# Architecture rules

- Send document and inventory files through server-issued, non-overwriting signed upload grants; validate admin sessions and inventory access keys before issuing restricted grants, so public submissions work without unrestricted storage write policies.