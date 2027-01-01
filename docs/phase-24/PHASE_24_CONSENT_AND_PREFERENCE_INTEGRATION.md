# Phase 24: contact preference

No upstream consent authority existed. `app.contact_preference` records, per customer and channel (`email`,
`webhook`, `any`), `allowed` or `withdrawn` with how it is known. Latest per channel; a withdrawal on the channel or
on `any` holds. A reply is refused at request and stopped at sending. It is also refused when the message it answers
cannot be found, and not sent when no target was recorded for it (any reply requested before this migration).
Not covered: purpose, legal basis, preferred channel or language, and replies to a message whose customer is unknown.
Nothing infers consent. Recording `allowed` needs only `support.work`.
