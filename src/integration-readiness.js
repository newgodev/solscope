// Developer Integration Readiness Checklist for SPL Token & Token-2022 mints.
// Emits canonical Token-2022 security & integration patterns (T22-*) triggered by on-chain mint state.

import { TOKEN_2022_PROGRAM_ID } from "./presets.js";

/**
 * Build a structured developer integration readiness checklist from a SolScope report.
 *
 * @param {object} report
 * @returns {{
 *   status: "standard-spl" | "token-2022-caution" | "token-2022-complex",
 *   itemCount: number,
 *   items: Array<{
 *     patternId: string,
 *     severity: "critical" | "high" | "medium" | "low" | "info",
 *     category: "identity" | "amount" | "hook" | "authority" | "lifecycle" | "metadata" | "confidential",
 *     requirement: string,
 *     guidance: string
 *   }>
 * }}
 */
export function buildIntegrationReadiness(report) {
  const mint = report?.mint && typeof report.mint === "object" ? report.mint : {};
  if (!mint.isToken2022) {
    return { status: "standard-spl", itemCount: 0, items: [] };
  }

  const summary = mint.extensionSummary && typeof mint.extensionSummary === "object" ? mint.extensionSummary : {};
  const extensions = Array.isArray(mint.extensions) ? mint.extensions : [];
  const findExt = (name) => extensions.find((e) => e?.name === name)?.data || null;
  const items = [];

  const add = (patternId, severity, category, requirement, guidance) => {
    items.push({ patternId, severity, category, requirement, guidance });
  };

  // T22-ID-003: Token-2022 program ID for ATA derivation and CPI
  add(
    "T22-ID-003",
    "info",
    "identity",
    "Derive ATAs and invoke CPIs with Token-2022 program ID",
    `Pass ${TOKEN_2022_PROGRAM_ID} (not classic SPL Token) when deriving Associated Token Accounts and invoking transfer_checked.`
  );

  // T22-AMT-001: Active transfer fee
  const transferFeeBps = typeof summary.transferFeeBps === "number" ? summary.transferFeeBps : 0;
  if (transferFeeBps > 0) {
    add(
      "T22-AMT-001",
      "high",
      "amount",
      `Use transfer_checked_with_fee and reconcile net balance delta (${transferFeeBps} bps fee)`,
      `Protocol withholds ${transferFeeBps} bps with ceiling rounding on every transfer; compute expected fee with calculateTransferFeeRaw and credit only post-minus-pre vault balance.`
    );
  }

  // T22-AMT-002: Mutable transfer fee config authority
  const feeExt = findExt("TransferFeeConfig");
  const feeConfigAuth =
    summary.transferFeeConfigAuthority !== undefined
      ? summary.transferFeeConfigAuthority
      : (feeExt?.transferFeeConfigAuthority ?? null);
  if (feeConfigAuth != null) {
    add(
      "T22-AMT-002",
      "medium",
      "amount",
      "Re-query on-chain TransferFeeConfig before quoting",
      `Fee config authority ${feeConfigAuth} can schedule fee rate changes; never hardcode transfer fee bps.`
    );
  }

  // T22-AMT-003: Non-zero withheld fees on mint
  const withheldRaw = summary.transferFeeSchedule?.withheldAmountRaw ?? feeExt?.withheldAmountRaw ?? "0";
  if (/^\d+$/.test(String(withheldRaw)) && BigInt(withheldRaw) > 0n) {
    add(
      "T22-AMT-003",
      "low",
      "amount",
      "Handle withheld transfer fees before account closure",
      `Mint holds ${withheldRaw} base units of unwithdrawn withheld fees (withdraw_withheld_tokens_from_mint); account-level withheld fees require harvest_withheld_tokens_to_mint before closing token accounts.`
    );
  }

  // T22-AMT-004: Pending transfer fee increase
  if (summary.transferFeeSchedule?.pendingIncrease === true) {
    add(
      "T22-AMT-004",
      "high",
      "amount",
      "Query live epoch transfer fee schedule before execution",
      `A higher fee (${summary.transferFeeSchedule.newerBasisPoints} bps) activates at epoch ${summary.transferFeeSchedule.newerEpoch}; guard slippage and fee caps across the epoch boundary.`
    );
  }

  // T22-AMT-005: Interest-bearing mint
  const interest =
    summary.interestBearing !== undefined
      ? summary.interestBearing
      : (findExt("InterestBearingConfig") && "currentRateBps" in findExt("InterestBearingConfig")
          ? findExt("InterestBearingConfig")
          : null);
  if (interest != null) {
    add(
      "T22-AMT-005",
      "low",
      "amount",
      "Keep raw base-unit ledger accounting; isolate UI interest display",
      `InterestBearingConfig (${interest.currentRateBps} bps APR) only changes UI display amounts, not raw on-chain base-unit balances.`
    );
  }

  // T22-AMT-006: Scaled UI amount
  const scaled =
    summary.scaledUiAmount !== undefined
      ? summary.scaledUiAmount
      : (findExt("ScaledUiAmount") && "multiplier" in findExt("ScaledUiAmount") ? findExt("ScaledUiAmount") : null);
  if (scaled != null) {
    add(
      "T22-AMT-006",
      "medium",
      "amount",
      "Store and authorize raw base units only, never scaled UI balances",
      `ScaledUiAmount (${scaled.multiplier}x) rescales UI display balances without transferring tokens; price oracles and vault shares must track raw base units.`
    );
  }

  // T22-HOOK-001: Active TransferHook program (ONLY when transferHookProgram != null; safe for PYUSD where programId is null)
  const hookProgramId = summary.transferHookProgram ?? findExt("TransferHook")?.programId ?? null;
  if (hookProgramId != null) {
    const meta = report?.transferHookProgram?.extraAccountMetaList ?? null;
    const hookAuthority = summary.transferHookAuthority ?? findExt("TransferHook")?.authority ?? null;
    const highSev =
      (meta?.signerCount ?? 0) > 0 || meta?.exists === false || meta?.ownerMatchesHook === false;
    const targetRef = meta?.pda ? `ExtraAccountMetaList PDA ${meta.pda}` : `hook program ${hookProgramId}`;
    const metaDetail =
      meta && typeof meta.extraAccountCount === "number"
        ? ` (${meta.extraAccountCount} extra accounts, ${meta.writableCount ?? 0} writable, ${meta.signerCount ?? 0} signer)`
        : "";
    const warnings = [];
    if ((meta?.signerCount ?? 0) > 0) {
      warnings.push("extra signer requirement blocks standard permissionless CPI transfers");
    }
    if (meta?.exists === false) {
      warnings.push("ExtraAccountMetaList PDA is uninitialized on-chain");
    } else if (meta?.ownerMatchesHook === false) {
      warnings.push("ExtraAccountMetaList PDA owner does not match hook program");
    }
    if (hookAuthority != null) {
      warnings.push(`hook authority ${hookAuthority} can swap the hook program ID`);
    }
    add(
      "T22-HOOK-001",
      highSev ? "high" : "medium",
      "hook",
      "Resolve ExtraAccountMetaList accounts before invoking transfer_checked",
      `Include extra accounts from ${targetRef}${metaDetail}${warnings.length ? `; warning: ${warnings.join("; ")}` : ""}.`
    );
  }

  // T22-AUTH-001: Permanent Delegate
  if (summary.permanentDelegate != null) {
    add(
      "T22-AUTH-001",
      "high",
      "authority",
      "Account for external PermanentDelegate transfers or burns",
      `Permanent delegate ${summary.permanentDelegate} can move or burn balances from any vault or escrow without owner signature; isolate mint or reconcile actual token balances.`
    );
  }

  // T22-AUTH-002: DefaultAccountState = Frozen
  if (summary.defaultAccountState === "Frozen") {
    add(
      "T22-AUTH-002",
      "high",
      "authority",
      "Thaw newly created token accounts before deposit or payout",
      "DefaultAccountState is Frozen; freshly initialized ATAs reject transfers until thawed by the freeze authority."
    );
  }

  // T22-AUTH-004: PermissionedBurn
  const permBurnAuth =
    summary.permissionedBurnAuthority !== undefined
      ? summary.permissionedBurnAuthority
      : (findExt("PermissionedBurn")?.authority ?? null);
  if (permBurnAuth != null) {
    add(
      "T22-AUTH-004",
      "medium",
      "authority",
      "Include PermissionedBurn authority signer on burn/redeem flows",
      `PermissionedBurn authority ${permBurnAuth} must co-sign burn instructions; standard permissionless burn calls will fail.`
    );
  }

  // T22-AUTH-006: NonTransferable
  if (summary.isNonTransferable === true) {
    add(
      "T22-AUTH-006",
      "critical",
      "authority",
      "Reject NonTransferable mint in secondary-market and liquidation flows",
      "Mint is soulbound (NonTransferable); transfers, swaps, and collateral liquidations revert on-chain."
    );
  }

  // T22-LIFE-006: MintCloseAuthority
  if (summary.mintCloseAuthority != null) {
    add(
      "T22-LIFE-006",
      "low",
      "lifecycle",
      "Pin mint provenance against zero-supply close and reinitialization",
      `MintCloseAuthority ${summary.mintCloseAuthority} can close the mint once supply hits zero and reinitialize it with different parameters.`
    );
  }

  // T22-META-001: External or mismatched MetadataPointer
  const metaPtr = summary.metadataPointer ?? null;
  if (metaPtr && (metaPtr.isExternal === true || metaPtr.mintMatchesPointer === false)) {
    add(
      "T22-META-001",
      "medium",
      "metadata",
      "Verify mutual mint-to-metadata pointer binding",
      metaPtr.mintMatchesPointer === false
        ? "TokenMetadata.mint does not match the mint address; reject untrusted metadata."
        : `MetadataPointer targets external account ${metaPtr.metadataAddress}; verify the external metadata account points back to this mint.`
    );
  }

  // T22-CONF-005 & T22-CONF-006: Confidential Transfers / Confidential Transfer Fees
  const conf = summary.confidentialTransfer ?? null;
  if (conf != null) {
    if (conf.hasConfidentialTransferFee === true) {
      add(
        "T22-CONF-005",
        "low",
        "confidential",
        "Settle encrypted withheld fees before closing token accounts",
        "ConfidentialTransferFeeConfig is enabled; harvest and withdraw encrypted withheld fees before account closure."
      );
    }
    add(
      "T22-CONF-006",
      "medium",
      "confidential",
      "Enforce confidential account readiness and ElGamal proof handling",
      `Confidential transfer extensions are enabled (autoApproveNewAccounts=${String(conf.autoApproveNewAccounts)}); ensure integrations handle confidential balance states and proofs safely.`
    );
  }

  const hasSevere = items.some((i) => i.severity === "critical" || i.severity === "high");
  const status = hasSevere || items.length >= 4 ? "token-2022-complex" : "token-2022-caution";

  return { status, itemCount: items.length, items };
}
