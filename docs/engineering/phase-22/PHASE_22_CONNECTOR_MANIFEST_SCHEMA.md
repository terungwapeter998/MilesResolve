# Manifest

The TypeScript type `Manifest` is the schema; `manifestFaults` validates it in a unit test, not at run time. Fields: id, version, provider, apiVersion, capabilities, auth, host (fixed, or a suffix after the account label), requiredScopes, mapping, docsChecked, limitations. A registry row without a matching manifest version is not listed or called.

Absent from the manifest: rate-limit figures, data classification, deprecation dates.
