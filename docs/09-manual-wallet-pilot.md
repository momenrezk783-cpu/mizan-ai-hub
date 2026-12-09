
# Temporary Egyptian mobile wallet pilot

No merchant API is required for manual payment reporting. Keep PAYMENT_SALES_ENABLED=false and PREORDER_MERCHANT_VERIFIED=false. Use a wallet permitted by its issuer for business collections; confirm applicable limits, fees, tax and receipt obligations. Never publish the wallet PIN, OTP or account credentials.

Set MANUAL_WALLET_NUMBER as a Worker secret (11 digits, Egyptian local format), not in git. When the owner verifies wallet eligibility, actual receipt/refund ability and offer funding economics, enable MANUAL_WALLET_ENABLED=true with COMMERCIAL_MODE=live in an authorized deployment. INFERENCE_ENABLED remains false until capacity is funded. Existing verified account/login, offer and API key workflow remains required; configure model catalog and upstream URL to quote a valid offer.

1. Create exact customer offer using launch admin API. Verified customer accepts terms. Only that account sees the wallet number and exact EGP amount.
2. Customer transfers once and submits reference in the dashboard. This is an untrusted claim, not payment proof. It creates a pending top-up in the existing ledger workflow, without credit.
3. Owner independently checks the actual incoming wallet transaction and exact EGP amount. GET /v1/admin/commercial/launch shows reported reference and piastres. POST /v1/admin/commercial/wallet/confirm with id, revision, transaction_id, amount_piastres, confirm_received:true. No screenshot-only approval. Wrong amount/reference is rejected. Repeated matching confirmation does not duplicate credit. Late/unmatched transfers need manual support/reconciliation; do not ask customers to transfer again.
4. Use existing settlement action with actual net available funds, matching transaction_id and settlement_ref, then funded capacity and readiness probe. Receipt does not activate inference. The previous offer cap, refund reserve and provider hard cap still apply.
5. If activation fails, cancel or request refund; suspend work. Verify the recipient and issue the refund manually through the wallet only after authorization; do not send to a different number supplied by an unverified party. POST /v1/admin/commercial/wallet/refund with id, revision, refund_reference, amount_piastres and confirm_refunded:true only after the actual full refund is confirmed. This records the refund, never transfers money. Partial, post-use or ambiguous refunds need operator reconciliation.
6. The existing invoice and receipt jobs are triggered on verified receipt; Zoho delivery remains independently configurable. Do not represent manual verification as a signed processor callback. Hosted checkout stays disabled when manual wallet mode is enabled.

The wallet number and flag are not configured or deployed by this PR. No funds were transferred. Test on isolated fixture data first.
