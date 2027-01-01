# Isolation

Every table is keyed by workspace with forced row security; reading needs `integration.read`. The intake login can see the routing columns of all installations and write receipts only within the workspace taken from that row. The runner acts with a token per workspace. Secret names are constrained to the workspace's directory. **Untested.**

Residual: an operator placing a file in the wrong workspace directory gives that workspace use of it.
