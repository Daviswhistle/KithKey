# Security & Trust Boundaries

KithKey is built around minimal, non-custodial, immutable smart contracts with zero yield-strategy dependencies.

## Core Invariants

1. **Zero Asset Custody (`contracts/allowance`):** Tokens stay in the owner's wallet. The contract can only transfer up to `min(balanceOf(owner), allowance(owner, contract))` strictly to `plan.recipient` after both the heartbeat interval and the 7-day challenge window have elapsed.
2. **No Upgradeability:** Neither `KithKeyAllowanceContinuity` nor `KithKeySafeContinuity` uses proxies or admin keys. No developer can pause withdrawals, change recipients, or move user assets.
3. **7-Day Mandatory Challenge Period:** Even after expiry and a recipient's `fileClaim`, `CHALLENGE_PERIOD = 7 days` must elapse before `executeHandover` succeeds. Any owner `checkIn()` (or Safe tx / `ping()`) immediately cancels the pending claim.
4. **Authenticated Off-Chain Notifications:** `worker/` uses one-use hashed nonces (10-minute TTL) and wallet-bound HMAC-SHA256 sessions (1-hour TTL) so only the verified wallet owner can configure or delete alert contacts.
5. **Bounded Loops:** `KithKeyAllowanceContinuity` caps covered tokens at `MAX_TOKENS = 10` per owner to prevent out-of-gas failures.

## Audit Status

No independent third-party audit has been completed yet. Treat mainnet deployments with appropriate caution until an external security review is published.
