"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ExternalLink, Loader2, MessageCircle } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useCan } from "@/hooks/use-can";
import { AD_CENTER_URL, facebookPostUrl, postAdKey } from "@/lib/publicidad/boost";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface PromotablePost {
  id: string;
  ref_code: string | null;
  body: string;
  product_name: string | null;
  facebook_post_id: string | null;
}

/**
 * "Promocionar": until the app has Meta's ads permissions, the boost
 * (audience, budget, days) is done on Facebook. This opens the post there,
 * explains the steps and records what was spent, under the same key the
 * post's WhatsApp leads use, so Rendimiento shows cost per lead and sale.
 */
export function PromotePostDialog({ post, onClose }: { post: PromotablePost | null; onClose: () => void }) {
  const t = useTranslations("Publicidad.promote");
  const canEditSpend = useCan("edit-settings");
  const [amount, setAmount] = useState("");
  const [saved, setSaved] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const key = post ? postAdKey(post) : null;

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const supabase = createClient();
    void supabase
      .from("ad_spend")
      .select("amount")
      .eq("ad_id", key)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        const current = data ? Number((data as { amount: number }).amount) : null;
        setSaved(current);
        setAmount(current != null ? String(current) : "");
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (!post || !key) return null;

  const fbUrl = facebookPostUrl(post.facebook_post_id);
  const label = post.product_name ? `Publicación: ${post.product_name}` : post.body.slice(0, 60);

  async function saveSpend() {
    const value = Number(amount);
    if (amount.trim() === "" || !(value >= 0)) {
      toast.error(t("spendInvalid"));
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/publicidad/ad-spend", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ad_id: key, amount: value, label }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error((data && typeof data.error === "string" && data.error) || t("saveFailed"));
        return;
      }
      setSaved(value);
      toast.success(t("saved"));
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("intro")}</DialogDescription>
        </DialogHeader>

        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
          <li>{fbUrl ? t("s1") : t("s1AdCenter")}</li>
          <li>{t("s2")}</li>
          <li>{t("s3")}</li>
          <li>{t("s4")}</li>
        </ol>

        <p className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-foreground">
          <MessageCircle className="mt-0.5 size-4 shrink-0 text-emerald-500" />
          {t("whatsappTip")}
        </p>

        <div className="flex flex-wrap gap-2">
          {fbUrl ? (
            <a href={fbUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "sm" })}>
              <ExternalLink className="size-4" />
              {t("openFacebook")}
            </a>
          ) : null}
          <a
            href={AD_CENTER_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ size: "sm", variant: fbUrl ? "outline" : "default" })}
          >
            <ExternalLink className="size-4" />
            {t("openAdCenter")}
          </a>
        </div>

        <div className="space-y-1.5 border-t border-border pt-3">
          <p className="text-sm font-medium text-foreground">{t("spendLabel")}</p>
          {canEditSpend ? (
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">S/</span>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-32"
                aria-label={t("spendLabel")}
              />
              <Button size="sm" variant="outline" onClick={() => void saveSpend()} disabled={saving || Number(amount) === saved}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : t("save")}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{t("adminOnly")}</p>
          )}
          <p className="text-xs text-muted-foreground">{t("spendHint")}</p>
          <p className="text-xs text-muted-foreground">{t("resultsHint")}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
