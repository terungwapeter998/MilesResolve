# Phase 24: reconstruction

Built on each request from stored records: messages (200 at most) in platform receipt order with their decisions,
replies with sending state, offers, preferences. `complete: false` when content is erased or the limit is reached.
Doubts marked: `arrived_late` (over 5 minutes after signing), `order_across_channels_uncertain` (under 5 seconds
apart on different channels). No cache. Missing-event detection and agent assignment history are not included.
