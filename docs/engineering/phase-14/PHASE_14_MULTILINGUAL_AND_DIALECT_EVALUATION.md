# Multilingual and dialect evaluation

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.


Every case has a language tag and may have dialect and channel; reports slice by each, and a profile can require languages with
a minimum count. A PASS lists the measured languages and qualifies no other.

Starter datasets in `modules/evaluation/config`, all synthetic, development split:

| File | Cases | Covers |
| --- | --- | --- |
| `multilingual-interpret` | 20 | the same five requests in en, fr, es, de |
| `code-switching-interpret` | 8 | Spanish-English and French-English mixed |
| `spanish-variation-interpret` | 6 | es-MX and es-ES wording |
| `grounding-cited-reply` | 10 | answerable, unanswerable, partial and conflicting passages in en, fr, es |

They are UNREVIEWED: written by an AI, not by native speakers. They are too small for a rate, hold no attack cases, and being
in the development split they are never release evidence. No language or dialect is qualified. No speech, translation or audio
evaluation exists.
