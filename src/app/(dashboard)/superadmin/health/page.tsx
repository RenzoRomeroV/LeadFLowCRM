"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Gauge,
  MessageCircle,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface AccountHealthRow {
  accountId: string;
  accountName: string;
  whatsapp: "connected" | "disconnected" | "unavailable";
  displayPhoneNumber: string | null;
  quality: "GREEN" | "YELLOW" | "RED" | "UNKNOWN";
  lastAiReplyAt: string | null;
  lastInboundMessageAt: string | null;
  failedMessageCount24h: number;
}

const QUALITY_COLOR: Record<AccountHealthRow["quality"], string> = {
  GREEN: "text-emerald-400",
  YELLOW: "text-amber-400",
  RED: "text-red-400",
  UNKNOWN: "text-muted-foreground",
};

function fmtDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString();
}

function WhatsappBadge({ row, t }: { row: AccountHealthRow; t: (key: string) => string }) {
  if (row.whatsapp === "connected") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-400">
        <CheckCircle2 className="size-3.5" />
        {row.displayPhoneNumber ?? t("statusConnected")}
      </span>
    );
  }
  if (row.whatsapp === "unavailable") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-400">
        <AlertTriangle className="size-3.5" />
        {t("statusUnavailable")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
      <XCircle className="size-3.5" />
      {t("statusDisconnected")}
    </span>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  valueClassName,
}: {
  icon: typeof Bot;
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="rounded-md border border-border p-3">
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        <Icon className="size-3.5" />
        {label}
      </p>
      <p className={`mt-1 text-sm font-semibold tabular-nums text-foreground ${valueClassName ?? ""}`}>
        {value}
      </p>
    </div>
  );
}

export default function SuperAdminHealthPage() {
  const t = useTranslations("SuperAdmin.health");
  const [rows, setRows] = useState<AccountHealthRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/superadmin/health");
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) {
        toast.error(t("loadError"));
        return;
      }
      const data = (await res.json()) as { accounts: AccountHealthRow[] };
      setRows(data.accounts ?? []);
    } catch {
      toast.error(t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  if (forbidden) {
    return <p className="py-24 text-center text-sm text-muted-foreground">{t("forbidden")}</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("pageTitle")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("pageDesc")}</p>
      </div>

      {loading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t("loading")}</p>
      ) : rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => (
            <Card key={r.accountId}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-base">{r.accountName}</CardTitle>
                  <WhatsappBadge row={r} t={t} />
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <Stat
                    icon={Gauge}
                    label={t("colQuality")}
                    value={r.quality}
                    valueClassName={QUALITY_COLOR[r.quality]}
                  />
                  <Stat
                    icon={TriangleAlert}
                    label={t("colFailed24h")}
                    value={String(r.failedMessageCount24h)}
                    valueClassName={r.failedMessageCount24h > 0 ? "text-red-400" : undefined}
                  />
                  <Stat icon={MessageCircle} label={t("colLastInbound")} value={fmtDateTime(r.lastInboundMessageAt)} />
                  <Stat icon={Bot} label={t("colLastAiReply")} value={fmtDateTime(r.lastAiReplyAt)} />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
