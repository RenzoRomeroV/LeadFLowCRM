"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Copy, UserPlus } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface CreateAccountSheetProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

interface CreatedAccount {
  accountId: string;
  name: string;
  ownerEmail: string;
  tempPassword: string;
}

export function CreateAccountSheet({ open, onClose, onCreated }: CreateAccountSheetProps) {
  const t = useTranslations("SuperAdmin.create");
  const [name, setName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<CreatedAccount | null>(null);

  function reset() {
    setName("");
    setOwnerEmail("");
    setCreated(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/superadmin/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), ownerEmail: ownerEmail.trim() }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(body?.error ?? t("createFailed"));
        return;
      }
      setCreated(body as CreatedAccount);
      onCreated();
    } catch {
      toast.error(t("createFailed"));
    } finally {
      setSubmitting(false);
    }
  }

  function copyPassword() {
    if (!created) return;
    navigator.clipboard.writeText(created.tempPassword).then(
      () => toast.success(t("passwordCopied")),
      () => toast.error(t("copyFailed")),
    );
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          onClose();
          reset();
        }
      }}
    >
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader className="border-b border-border/50 p-4">
          <SheetTitle className="flex items-center gap-2">
            <UserPlus className="size-4" />
            {t("title")}
          </SheetTitle>
          {!created && <SheetDescription>{t("description")}</SheetDescription>}
        </SheetHeader>

        <div className="flex flex-col gap-4 px-4 pb-4">
          {created ? (
            <>
              <p className="text-sm text-muted-foreground">{t("successIntro", { name: created.name })}</p>
              <div className="flex flex-col gap-2">
                <Label className="text-muted-foreground">{t("tempPasswordLabel")}</Label>
                <div className="flex items-center gap-2">
                  <code className="flex-1 rounded-lg border border-border bg-muted px-3 py-2 font-mono text-sm text-foreground">
                    {created.tempPassword}
                  </code>
                  <Button size="icon" variant="outline" type="button" onClick={copyPassword}>
                    <Copy className="size-4" />
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">{t("passwordNote")}</p>
              </div>
              <Button
                type="button"
                onClick={() => {
                  onClose();
                  reset();
                }}
              >
                {t("done")}
              </Button>
            </>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="new-account-name" className="text-muted-foreground">
                  {t("nameLabel")}
                </Label>
                <Input
                  id="new-account-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("namePlaceholder")}
                  required
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="new-account-email" className="text-muted-foreground">
                  {t("ownerEmailLabel")}
                </Label>
                <Input
                  id="new-account-email"
                  type="email"
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  placeholder="cliente@empresa.com"
                  required
                />
              </div>
              <Button type="submit" disabled={submitting || !name.trim() || !ownerEmail.trim()}>
                {submitting ? t("creating") : t("create")}
              </Button>
            </form>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
