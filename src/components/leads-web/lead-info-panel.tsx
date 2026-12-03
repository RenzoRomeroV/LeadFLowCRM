"use client";

import { useTranslations } from "next-intl";
import { CheckCircle2, Mail, Phone, User } from "lucide-react";
import type { LandingLeadRow } from "./types";

interface LeadInfoPanelProps {
  lead: LandingLeadRow;
}

function Field({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof User;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="truncate text-sm font-medium text-foreground">{value}</p>
      </div>
    </div>
  );
}

export function LeadInfoPanel({ lead }: LeadInfoPanelProps) {
  const t = useTranslations("LeadsWeb.detail");

  return (
    <div className="space-y-5 overflow-y-auto p-4">
      <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {t("capturedTitle")}
      </h2>

      <div className="space-y-4">
        <Field icon={User} label={t("nameLabel")} value={lead.name} />
        <Field icon={Phone} label={t("phoneLabel")} value={lead.phone} />
        {lead.email ? (
          <Field icon={Mail} label={t("emailLabel")} value={lead.email} />
        ) : null}
      </div>

      <div className="border-t border-border pt-4">
        <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {t("originTitle")}
        </h3>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">{t("projectLabel")}</p>
            <p className="font-medium text-foreground">{lead.project}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t("sourcePageLabel")}</p>
            <p className="truncate font-medium text-foreground">
              {lead.source_page || t("notAvailable")}
            </p>
          </div>
        </div>
      </div>

      {lead.wants_meeting || lead.ai_problem || lead.ai_proposed_idea ? (
        <div className="border-t border-border pt-4 space-y-2 text-sm">
          {lead.wants_meeting ? (
            <p className="flex items-center gap-2 text-foreground">
              <CheckCircle2 className="size-4 text-emerald-500" />
              {t("wantsMeeting")}
            </p>
          ) : null}
          {lead.ai_problem ? (
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">{t("aiProblemLabel")}: </span>
              {lead.ai_problem}
            </p>
          ) : null}
          {lead.ai_proposed_idea ? (
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">{t("aiIdeaLabel")}: </span>
              {lead.ai_proposed_idea}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
