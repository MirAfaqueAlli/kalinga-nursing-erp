import { Paperclip, Pin } from "lucide-react";

import { sky } from "@/components/sky/kit";
import type { NoticeStatus } from "@/lib/notice-rules";

export function PriorityBadge({ priority }: { priority: string }) {
  if (priority === "urgent") {
    return <span className={`${sky.pill} ${sky.pillRed}`}>Urgent</span>;
  }
  if (priority === "important") {
    return <span className={`${sky.pill} ${sky.pillAmber}`}>Important</span>;
  }
  return null;
}

export function KindBadge({ label }: { label: string }) {
  return <span className={`${sky.pill} ${sky.pillSky}`}>{label}</span>;
}

export function PinnedBadge() {
  return (
    <span className={`${sky.pill} ${sky.pillGrey}`}>
      <Pin size={12} aria-hidden /> Pinned
    </span>
  );
}

export function AttachmentBadge() {
  return (
    <span className={`${sky.pill} ${sky.pillGrey}`}>
      <Paperclip size={12} aria-hidden /> Attachment
    </span>
  );
}

const STATUS_STYLE: Record<NoticeStatus, { label: string; tone: string }> = {
  draft: { label: "Draft", tone: sky.pillGrey },
  scheduled: { label: "Scheduled", tone: sky.pillAmber },
  live: { label: "Live", tone: sky.pillGreen },
  ended: { label: "Ended", tone: sky.pillGrey },
};

export function StatusBadge({ status }: { status: NoticeStatus }) {
  const st = STATUS_STYLE[status];
  return <span className={`${sky.pill} ${sky.pillDot} ${st.tone}`}>{st.label}</span>;
}
