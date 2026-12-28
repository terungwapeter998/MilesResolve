# Adapter contracts

Written 2026-12-22 by the implementing agent. Not independently reviewed.

| | OpenAI | Anthropic | Gemini |
|---|---|---|---|
| Endpoint | Responses | Messages, version 2026-10-21 | generateContent v1beta |
| Key | Authorization header | x-api-key | x-goog-api-key |
| Schema | `text.format` strict | `output_config.format` | `responseJsonSchema` |
| Storage | `store: false` sent | no switch; follows the contract | `store: false` sent |
| Reasoning | counts toward output limit | `effort: low` | thought tokens counted as output |

All: fixed HTTPS host, redirects refused, response size capped, key checked at start.

Each passes the same tests for answer, refusal, cut-off, status mapping, retry-after, malformed body and timeout **against recorded response shapes**. None has made a live call, so none is production-ready. Unverified in particular: Gemini's request-id header and error body, the meaning of its `store` field, and `effort` on every Claude model.
