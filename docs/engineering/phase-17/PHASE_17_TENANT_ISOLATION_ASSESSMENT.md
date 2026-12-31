# Tenant isolation

All workflow tables force row-level security; child rows reference runs by workspace and id. The maintenance login reads states and times only. Assessed by reading; **not tested**.
