# Mapping

Targets: externalId, name, email, phone, updatedAt. Rules name up to three provider paths per target; nothing is evaluated. Proposed by one person, approved by another, versioned; records carry the version (0 = built in). Unmapped top-level field names are kept, not their values. Control characters are removed; bad email becomes empty; a record without a usable id is counted as rejected.

No AI-proposed or inferred mapping exists.
