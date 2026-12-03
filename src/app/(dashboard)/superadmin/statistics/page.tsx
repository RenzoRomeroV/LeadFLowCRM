"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Handshake, MessageCircle, Trophy, UsersRound } from "lucide-react";
import { BarChart } from "@/components/tremor/bar-chart";
import { formatCompactNumber } from "@/lib/currency";

interface AccountActivity {
  accountId: string;
  accountName: string;
  messageCount: number;
  contactCount: number;
  wonDealsCount: number;
}

export default function SuperAdminStatisticsPage() {
  const t = useTranslations("SuperAdmin.statistics");
  const [accounts, setAccounts] = useState<AccountActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/superadmin/statistics");
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) {
        toast.error(t("loadError"));
        return;
      }
      const data = (await res.json()) as { accounts: AccountActivity[] };
      setAccounts(data.accounts ?? []);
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
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-24 text-center">
        <p className="text-sm text-muted-foreground">{t("forbidden")}</p>
      </div>
    );
  }

  const messagesLabel = t("colMessages");
  const chartData = accounts.map((a) => ({
    account: a.accountName,
    [messagesLabel]: a.messageCount,
  }));
  // Account names vary a lot in length — a fixed width either clips long
  // ones or wastes space on short ones (the bug this replaces: a bare
  // 56px default wrapped "Administrador LeadFlow" into an unreadable
  // two-line label that overlapped the tooltip).
  const longestName = Math.max(0, ...accounts.map((a) => a.accountName.length));
  const categoryAxisWidth = Math.min(220, Math.max(90, longestName * 7 + 16));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t("pageTitle")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("pageDesc")}</p>
      </div>

      {loading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t("loading")}
        </p>
      ) : accounts.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <>
          <div>
            <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <MessageCircle className="size-4" />
              {t("chartTitle")}
            </h2>
            <BarChart
              data={chartData}
              index="account"
              categories={[messagesLabel]}
              colors={["blue"]}
              layout="vertical"
              valueFormatter={(v) => formatCompactNumber(v)}
              showLegend={false}
              yAxisWidth={categoryAxisWidth}
              style={{ height: Math.max(accounts.length * 44, 120) }}
            />
          </div>

          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("colAccount")}</th>
                  <th className="px-4 py-2 font-medium">
                    <span className="inline-flex items-center gap-1">
                      <MessageCircle className="size-3.5" />
                      {t("colMessages")}
                    </span>
                  </th>
                  <th className="px-4 py-2 font-medium">
                    <span className="inline-flex items-center gap-1">
                      <UsersRound className="size-3.5" />
                      {t("colContacts")}
                    </span>
                  </th>
                  <th className="px-4 py-2 font-medium">
                    <span className="inline-flex items-center gap-1">
                      <Handshake className="size-3.5" />
                      {t("colWonDeals")}
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {accounts.map((a, i) => (
                  <tr key={a.accountId} className="hover:bg-muted/30">
                    <td className="px-4 py-3 font-medium text-foreground">
                      <span className="inline-flex items-center gap-2">
                        {i === 0 && a.messageCount > 0 && (
                          <Trophy className="size-3.5 text-amber-400" />
                        )}
                        {a.accountName}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{a.messageCount}</td>
                    <td className="px-4 py-3 text-muted-foreground">{a.contactCount}</td>
                    <td className="px-4 py-3 text-muted-foreground">{a.wonDealsCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
