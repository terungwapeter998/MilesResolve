# Ground truth and annotation

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Order of preference: authoritative record, verified outcome, approved policy or knowledge, deterministic rule, human
annotation, synthetic author. All but the last two need `truth.reference`. A model answer is never a source.

Annotator rules:
1. Label only from the case input and the named evidence.
2. Where two readings are legitimate, use `expect.acceptable` or `abstain`, not a forced single answer.
3. Say in the note what was ambiguous.
4. Label independently; do not read other labels first (procedure only: the system does not hide them in the database).

Agreement (`eval-admin agreement`): raw agreement, Cohen's kappa for two annotators, Fleiss' for more, per field, over cases all
annotators rated; the number of incomplete ratings is reported. Required expertise, per-language reviewer qualification and
review sampling rates are for the owner to set; none are set here.
