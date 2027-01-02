# Voice calling: legal review pack

**Status: DRAFT for review by qualified lawyers. Prepared by an AI assistant from public, mostly secondary sources read on
2027-01-02. It is not legal advice and no country is cleared.**

## Contents
1. `01-call-scripts.md`: what is said on a call (English, French, Portuguese, Arabic).
2. `02-consent-wording.md`: consent to be telephoned, and how it is recorded.
3. `03-customer-terms.md`: clauses for the agreement with each workspace.
4. `04-country-register.md`: 54 countries, what was found and what is open.

## What the software enforces today (written, never run)
- Outbound only: a recorded consent for the purpose, a number already known for the customer, a country prefix the
  workspace listed, limits per customer per day and per workspace per day.
- Monday to Friday, 10:00 to 16:00 in the called country's time (Sunday to Thursday in DZ, DJ, EG, LY, SD, SO), and also
  inside the workspace's own calling hours.
- No call to a country until its clearance is recorded.
- Recording is off and cannot be switched on.

It does **not**: play any disclosure, check a national do-not-call registry, hold a licence register, know public holidays
until they are entered, or tell a marketing call from a service call.

## Questions to settle first, for every country
1. Is a service call about the customer's own case "direct marketing"? What lawful basis does it need?
2. Is consent needed, in what form, and does an existing relationship suffice?
3. Permitted days, hours and public holidays.
4. Is there a do-not-call registry, and must the caller register or cleanse against it?
5. Is a licence, permit or data controller registration needed (the platform, the workspace, or both)?
6. What must be said at the start of a call, and in which languages?
7. Automated or AI voice: permitted, and with what notice?
8. Recording and transcripts (before any recording is built).
9. Cross-border transfer: the carrier and the platform may process numbers outside the country.
10. Debt collection, financial and health calls: extra rules.

## Recording a clearance
After written advice for a country, an operator runs:
`voice-country <code> <open> <close> <weekdays> <holidays|-> cleared "<who, date, file reference>"`
The window can be at most six hours. `blocked` withdraws it.

## Working through it
Review in this order, one sitting each: scripts, consent, terms, then countries in groups, starting with those you will call
first. Mark changes in the files; each approved script or consent text gets a new `wording_version`.
