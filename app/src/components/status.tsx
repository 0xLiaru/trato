import type { DealStatusTag } from "@/lib/trato";
import { STATUS_LABEL } from "@/lib/trato";
import { Badge } from "./ui";

const TONE: Record<DealStatusTag, "neutral" | "accent" | "ok" | "warn" | "bad"> = {
  Proposed: "warn",
  Accepted: "accent",
  Active: "accent",
  Completed: "ok",
  Cancelled: "neutral",
};

export function StatusBadge({ status }: { status: DealStatusTag }) {
  return <Badge tone={TONE[status]}>{STATUS_LABEL[status]}</Badge>;
}
