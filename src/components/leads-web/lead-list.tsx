"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { LandingLeadRow } from "./types";

interface LeadListProps {
  leads: LandingLeadRow[];
  selectedId: string | null;
  onSelect: (lead: LandingLeadRow) => void;
}

function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString();
}

export function LeadList({ leads, selectedId, onSelect }: LeadListProps) {
  const t = useTranslations("LeadsWeb");

  if (leads.length === 0) {
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">
        {t("empty")}
      </p>
    );
  }

  return (
    <ul className="divide-y divide-border overflow-y-auto">
      {leads.map((lead) => {
        const isActive = lead.id === selectedId;
        return (
          <li key={lead.id}>
            <button
              type="button"
              onClick={() => onSelect(lead)}
              className={cn(
                "flex w-full flex-col gap-1 px-3 py-3 text-left transition-colors",
                isActive ? "bg-primary-soft" : "hover:bg-muted",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium text-foreground">
                  {lead.name}
                </span>
                <span className="shrink-0 text-[10px] text-muted-foreground">
                  {fmtDateTime(lead.created_at)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {lead.project}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {t("dataLeftBadge")}
                </span>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
