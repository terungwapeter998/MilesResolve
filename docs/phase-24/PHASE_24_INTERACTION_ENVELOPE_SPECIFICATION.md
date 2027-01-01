# Phase 24: interaction envelope

**No new envelope.** The stored receipt already carries tenant, connection, provider message id, content digest,
provider signing time, platform receipt time, correlation id and normalisation version; sender assertion, identity
link, language and placement are separate rows owned by their modules. Copying them into a second record would
create a second source of truth. Missing from the directive's list: provider conversation id, trace context, data
classification and consent reference.
