// Every consumer this worker runs. A consumer also needs its rows in events.subscription (added by a migration).
// Empty on purpose: the approved consumers (customer, case, resolution) belong to later phases.
import type { Consumer } from "../../libs/events/src/relay.ts";

export const consumers: Consumer[] = [];
