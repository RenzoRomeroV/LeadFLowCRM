"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Ban, CheckCircle2, KeyRound, LogIn, ShieldCheck, Trash2, Undo2 } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface AccountDetail {
  id: string;
  name: string;
  createdAt: string;
  suspendedAt: string | null;
  deletedAt: string | null;
  mfaRequired: boolean;
}

interface Member {
  userId: string;
  fullName: string | null;
  email: string;
  role: string;
}

interface AccountDetailSheetProps {
  /** `null` closes the sheet. */
  accountId: string | null;
  onClose: () => void;
  /** Called after any action that changes list-visible fields (name,
   *  suspended/deleted status) so the parent table can refresh. */
  onChanged: () => void;
}

export function AccountDetailSheet({ accountId, onClose, onChanged }: AccountDetailSheetProps) {
  const t = useTranslations("SuperAdmin.detail");
  const [account, setAccount] = useState<AccountDetail | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (id: string) => {
    setLoading(true);
    setNotFound(false);
    try {
      const res = await fetch(`/api/superadmin/accounts/${id}`);
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      if (!res.ok) {
        toast.error(t("loadError"));
        return;
      }
      const data = (await res.json()) as { account: AccountDetail; members: Member[] };
      setAccount(data.account);
      setName(data.account.name);
      setMembers(data.members ?? []);
    } catch {
      toast.error(t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (accountId) void load(accountId);
  }, [accountId, load]);

  async function patch(body: Record<string, unknown>, successMessage: string) {
    if (!accountId) return;
    setBusy(true);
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
      setAccount((prev) => (prev ? { ...prev, ...data.account } : data.account));
      toast.success(successMessage);
      onChanged();
    } catch {
      toast.error(t("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function sendResetPassword() {
    if (!accountId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/superadmin/accounts/${accountId}/reset-password`, { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || t("actionFailed"));
        return;
      }
      toast.success(t("resetPasswordSent"));
    } catch {
      toast.error(t("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  // Opens a session as the account's owner in this browser (replaces the
  // SuperAdmin session). The server audits it as `login_as`.
  async function loginAs() {
    if (!accountId || !account) return;
    if (!window.confirm(t("loginAsConfirm", { name: account.name }))) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/superadmin/accounts/${accountId}/login-as`, { method: "POST" });
      const data = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!res.ok || !data?.url) {
        toast.error(data?.error || t("actionFailed"));
        setBusy(false);
        return;
      }
      window.location.assign(data.url);
    } catch {
      toast.error(t("actionFailed"));
      setBusy(false);
    }
  }

  return (
    <Sheet open={accountId != null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader className="border-b border-border/50 p-4">
          <SheetTitle>{t("sheetTitle")}</SheetTitle>
        </SheetHeader>

        <div className="flex flex-col gap-6 px-4 pb-4">
          {notFound ? (
            <p className="py-10 text-center text-sm text-muted-foreground">{t("notFound")}</p>
          ) : loading || !account ? (
            <p className="py-10 text-center text-sm text-muted-foreground">{t("loading")}</p>
          ) : (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor="account-name" className="text-muted-foreground">
                  {t("nameLabel")}
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="account-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <Button
                    size="sm"
                    disabled={busy || name.trim() === account.name || !name.trim()}
                    onClick={() => patch({ name: name.trim() }, t("nameUpdated"))}
                  >
                    {t("saveName")}
                  </Button>
                </div>
              </div>

              <Button
                size="sm"
                disabled={busy || !!account.deletedAt || !!account.suspendedAt}
                onClick={loginAs}
                className="w-full"
              >
                <LogIn className="mr-1 size-3.5" />
                {t("loginAs")}
              </Button>

              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={busy} onClick={sendResetPassword}>
                  <KeyRound className="mr-1 size-3.5" />
                  {t("resetPassword")}
                </Button>
                {account.suspendedAt ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => patch({ suspended: false }, t("restored"))}
                  >
                    <Undo2 className="mr-1 size-3.5" />
                    {t("restore")}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || !!account.deletedAt}
                    onClick={() => patch({ suspended: true }, t("suspended"))}
                    className="border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                  >
                    <Ban className="mr-1 size-3.5" />
                    {t("suspend")}
                  </Button>
                )}
                {account.deletedAt ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => patch({ deleted: false }, t("restored"))}
                  >
                    <CheckCircle2 className="mr-1 size-3.5" />
                    {t("undelete")}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => patch({ deleted: true }, t("deleted"))}
                    className="border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                  >
                    <Trash2 className="mr-1 size-3.5" />
                    {t("delete")}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    patch(
                      { require_mfa: !account.mfaRequired },
                      account.mfaRequired ? t("mfaDisabled") : t("mfaEnabled"),
                    )
                  }
                  className={
                    account.mfaRequired
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                      : undefined
                  }
                >
                  <ShieldCheck className="mr-1 size-3.5" />
                  {account.mfaRequired ? t("mfaOn") : t("mfaOff")}
                </Button>
              </div>

              <div>
                <h2 className="mb-2 text-sm font-semibold text-foreground">{t("membersTitle")}</h2>
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {members.map((m) => (
                    <li key={m.userId} className="flex items-center justify-between px-4 py-2 text-sm">
                      <span className="text-foreground">{m.fullName || m.email}</span>
                      <span className="text-xs text-muted-foreground">{m.role}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
