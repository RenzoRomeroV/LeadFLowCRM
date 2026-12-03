"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  Ban,
  CheckCircle2,
  Eye,
  Pencil,
  Plus,
  Trash2,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AccountDetailSheet } from "@/components/superadmin/account-detail-sheet";
import { CreateAccountSheet } from "@/components/superadmin/create-account-sheet";

interface AccountRow {
  id: string;
  name: string;
  ownerEmail: string | null;
  memberCount: number;
  createdAt: string;
  suspendedAt: string | null;
  deletedAt: string | null;
}

function dateOnly(iso: string): string {
  return new Date(iso).toLocaleDateString();
}

export default function SuperAdminPage() {
  return (
    <Suspense fallback={null}>
      <SuperAdminPageInner />
    </Suspense>
  );
}

function SuperAdminPageInner() {
  const t = useTranslations("SuperAdmin");
  const router = useRouter();
  const searchParams = useSearchParams();

  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [openAccountId, setOpenAccountId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/superadmin/accounts");
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) {
        toast.error(t("loadError"));
        return;
      }
      const data = (await res.json()) as { accounts: AccountRow[] };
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

  // Back-compat for the old /superadmin/[id] deep link (now redirected
  // here with ?open=<id>) and for sharing a direct link to one account.
  useEffect(() => {
    const open = searchParams.get("open");
    if (open) setOpenAccountId(open);
  }, [searchParams]);

  function closeDetail() {
    setOpenAccountId(null);
    if (searchParams.get("open")) router.replace("/superadmin");
  }

  async function quickPatch(accountId: string, body: Record<string, unknown>, successMessage: string) {
    try {
      const res = await fetch(`/api/superadmin/accounts/${accountId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || t("actionFailed"));
        return;
      }
      toast.success(successMessage);
      void load();
    } catch {
      toast.error(t("actionFailed"));
    }
  }

  if (forbidden) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-24 text-center">
        <p className="text-sm text-muted-foreground">{t("forbidden")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {t("pageTitle")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("pageDesc")}</p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1 size-4" />
          {t("newAccount")}
        </Button>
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
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">{t("colNro")}</th>
                <th className="px-4 py-2 font-medium">{t("colName")}</th>
                <th className="px-4 py-2 font-medium">{t("colOwner")}</th>
                <th className="px-4 py-2 font-medium">{t("colMembers")}</th>
                <th className="px-4 py-2 font-medium">{t("colRole")}</th>
                <th className="px-4 py-2 font-medium">{t("colCreatedAt")}</th>
                <th className="px-4 py-2 font-medium">{t("colStatus")}</th>
                <th className="px-4 py-2 font-medium">{t("colActions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {accounts.map((a, i) => (
                <tr key={a.id} className="hover:bg-muted/30">
                  <td className="px-4 py-3 text-muted-foreground">{i + 1}</td>
                  <td className="px-4 py-3 font-medium text-foreground">{a.name}</td>
                  <td className="px-4 py-3 text-muted-foreground">{a.ownerEmail ?? "—"}</td>
                  <td className="px-4 py-3 text-muted-foreground">{a.memberCount}</td>
                  <td className="px-4 py-3 text-muted-foreground">{t("roleOwner")}</td>
                  <td className="px-4 py-3 text-muted-foreground">{dateOnly(a.createdAt)}</td>
                  <td className="px-4 py-3">
                    {a.deletedAt ? (
                      <span className="inline-flex items-center gap-1 text-red-400">
                        <Trash2 className="size-3.5" />
                        {t("statusDeleted")}
                      </span>
                    ) : a.suspendedAt ? (
                      <span className="inline-flex items-center gap-1 text-amber-400">
                        <Ban className="size-3.5" />
                        {t("statusSuspended")}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="size-3.5" />
                        {t("statusActive")}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title={t("actionView")}
                        onClick={() => setOpenAccountId(a.id)}
                      >
                        <Eye className="size-4" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title={t("actionEdit")}
                        onClick={() => setOpenAccountId(a.id)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      {a.suspendedAt ? (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          title={t("actionReactivate")}
                          onClick={() => quickPatch(a.id, { suspended: false }, t("restored"))}
                        >
                          <Undo2 className="size-4" />
                        </Button>
                      ) : (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          title={t("actionDeactivate")}
                          disabled={!!a.deletedAt}
                          onClick={() => quickPatch(a.id, { suspended: true }, t("suspended"))}
                          className="text-amber-400 hover:text-amber-300"
                        >
                          <Ban className="size-4" />
                        </Button>
                      )}
                      {a.deletedAt ? (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          title={t("actionUndelete")}
                          onClick={() => quickPatch(a.id, { deleted: false }, t("restored"))}
                        >
                          <CheckCircle2 className="size-4" />
                        </Button>
                      ) : (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          title={t("actionDelete")}
                          onClick={() => quickPatch(a.id, { deleted: true }, t("deleted"))}
                          className="text-red-400 hover:text-red-300"
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AccountDetailSheet
        accountId={openAccountId}
        onClose={closeDetail}
        onChanged={() => void load()}
      />
      <CreateAccountSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => void load()}
      />
    </div>
  );
}
