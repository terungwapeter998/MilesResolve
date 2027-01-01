# Phase 24: fallback

A person asks for both replies and links the second to the first: "send only if that one fails". Both are approved as
usual. The sender passes over the second while the first has not **definitely** failed: state `failed`, or a signed
`failed` report, and no delivered or read report. An unknown outcome never releases it, because the first may have
arrived. Same case, different channel, one step, arranged before approval. Withdrawal is checked again at sending.
The second expires with its approval. The platform never composes or requests a message by itself, and no chat-to-other
channel fallback exists.
