"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { LandingLeadRow } from "./types";

interface LeadChatThreadProps {
  lead: LandingLeadRow;
}

/** The on-site landing bot's own chat — read-only, no outbound reply
 *  path exists here (RQ2026-1004 non-goal: this is a record of what
 *  the visitor already saw, not a live conversation). */
export function LeadChatThread({ lead }: LeadChatThreadProps) {
  const t = useTranslations("LeadsWeb.detail");
  const messages = lead.transcript ?? [];

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">
          {t("chatTitle")}
        </h2>
        <span className="text-xs text-muted-foreground">
          {t("readOnly", { count: messages.length })}
        </span>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground">
            {t("noTranscript")}
          </p>
        ) : (
          messages.map((m, i) => (
            <div
              key={i}
              className={cn(
                "max-w-[80%] rounded-2xl px-4 py-2 text-sm",
                m?.from === "visitor" || m?.from === "user"
                  ? "ml-auto bg-primary text-primary-foreground"
                  : "bg-muted text-foreground",
              )}
            >
              {typeof m?.text === "string" ? m.text : ""}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
