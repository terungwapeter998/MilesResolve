# Phase 25: experiments

**Register** (analytics.manage): name, hypothesis, primary case rate, up to five guardrail rates, eligibility by category
or channel, control and treatment instructions, today's rate and smallest effect. Sample per arm follows (5% two-sided,
80% power). **Approve**: another person. **Start**, then **stop** with a reason. The definition cannot be edited.

**Assignment**: by the worker, for cases created after the start; half of the first byte of SHA-256 of experiment and
customer (case if unknown), so a customer stays in one arm. Never changed.

**Delivery**: people see the instruction for each open case on "Experiment instructions" and follow it. The system does
not enforce or record that they did, and a case may be handled before it is assigned.

**Analysis**: hidden until both arms have the planned settled cases, or stopped. Difference with 95% interval,
Holm-adjusted p across the measures, warnings for an uneven split (p < 0.001) or early stop. Analysis is by assignment.

Risks: staff know the arms and may treat them differently; the baseline is typed by hand; experiments must not be used to
give some customers a service that policy or law forbids; approval is the only check on that.
