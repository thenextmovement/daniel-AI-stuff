import { createHash } from "node:crypto";
import type { DunningCaseSummary } from "./dunning";

export type Flag = {
  key: string;
  kind: "letter" | "clarify" | "memo";
  note: string;
  actor: string;
  orderId: string;
};
export type FlagRow = { created_at: string; metadata: Flag };
export const flagAction = "ops_dunning_call_review_flag";
export function callFlag(
  c: DunningCaseSummary,
  actor: string,
  kind: unknown,
  text: unknown,
) {
  if (kind !== "letter" && kind !== "clarify" && kind !== "memo") return;
  const note = typeof text === "string" ? text.trim() : "";
  if (note.length > 360 || (kind !== "letter" && note.length < 3)) return;
  const metadata: Flag = {
    key: c.key,
    kind,
    note,
    actor,
    orderId: c.shopifyOrderId || "",
  };
  const id = createHash("sha256")
    .update(
      JSON.stringify([
        flagAction,
        c.key,
        metadata.orderId,
        kind,
        kind === "letter" ? "" : note,
      ]),
    )
    .digest("hex")
    .slice(0, 32)
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  return {
    id,
    action: flagAction,
    workflow_name: "OPS Mahnwesen",
    status: "success",
    metadata,
  };
}
