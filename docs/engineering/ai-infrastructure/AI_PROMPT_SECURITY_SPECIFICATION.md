# Prompts and context

Written 2026-12-22 by the implementing agent. Not independently reviewed.

System text is stored as immutable versions written by an operator. Customer text is fenced, in the user turn only; a fence inside it is replaced. No retrieval, memory, tenant instructions or tool descriptions are added, so there is nothing else to poison. The fence and the instruction to ignore embedded commands are aids to the model, not controls. A prompt change needs a new version, a passed evaluation and a new route.
