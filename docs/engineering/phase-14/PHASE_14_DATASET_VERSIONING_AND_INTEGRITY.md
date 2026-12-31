# Dataset versioning and integrity

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

- Version numbers are assigned by the database under a lock.
- Each case stores a SHA-256 of its stored JSON. Approval sets the version fingerprint over (case id, digest) in id order.
- Creating a run recomputes the fingerprint and refuses a mismatch.
- Cases, labels and adjudications cannot be updated or deleted; a correction is a new version.
- Exact duplicate inputs are refused within a version. Near-duplicates and leakage between datasets are not detected.
- Ground-truth sources exclude model output. Cases marked `human_annotation` need a label before approval, disagreements need
  adjudication, and `expect.fields` must contain the settled label (JSON types must match).
- A superseded version stays readable; runs on it remain linked. Runs affected by a correction are those on the earlier version;
  there is no automatic list or re-run.
