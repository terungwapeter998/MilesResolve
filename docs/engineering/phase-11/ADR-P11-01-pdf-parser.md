# ADR-P11-01: `pdfjs-dist` for reading PDF uploads

Status: approved by the project owner, 2026-12-29, together with the licence policy below. Written by the implementing agent;
not independently reviewed.

## Decision
Add `pdfjs-dist` 6.5.438 as a runtime dependency, used only by `modules/knowledge/infrastructure/pdf-worker.ts` to read text.

**Licence policy (owner, 2026-12-29):** runtime dependencies may be under MIT, Apache-2.0, BSD or ISC. Anything else needs a
new decision.

| Required by P4-D19 | |
|---|---|
| Purpose | Read the text of uploaded PDF documents |
| Why not the standard library | Node has no PDF reader, and writing a parser for hostile PDF files is not a reasonable undertaking |
| Source and name | `https://registry.npmjs.org/`, `pdfjs-dist` (Mozilla PDF.js, `github.com/mozilla/pdf.js`) |
| Version | 6.5.438, exact |
| Licence | Apache-2.0 |
| Maintenance | Maintained by Mozilla; registry entry last modified 2026-11-01 |
| Install scripts | None; install scripts stay disabled |
| Ships in an artifact | Yes, the console |
| `npm audit` | 0 vulnerabilities on 2026-12-29 |
| Owner | Project owner |

## Optional native package
`pdfjs-dist` lists `@napi-rs/canvas`, a prebuilt native binary for drawing pages. Reading text does not need it and it was not
approved, so `.npmrc` and the container build set `omit=optional`. This also leaves out `pg-cloudflare`, an optional part of
`pg` used only on Cloudflare Workers.

## Containment
PDF files are untrusted. Parsing runs in a separate thread with a 20 second limit, a 256 MB heap limit, 300 pages and
200,000 characters, two files at a time in a process, its output discarded, and only after the database has confirmed that
the person may add a document. A thread is not a sandbox: a flaw that runs code in the parser would run it in the console
process. A separate process with no database access or secrets would contain that, and has not been built.

## Not covered
Scanned pages (no text recognition), encrypted files, and layout. Text drawn invisibly is extracted like any other, so a
reviewer must read the extracted text before publishing.
