"use client";

import { useState } from "react";
import { Coins } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AD_IMAGE_QUALITIES, type AdImageQuality } from "@/lib/ai/pricing";
import { cn } from "@/lib/utils";

/**
 * Shown before every AI image/video generation: it costs money on the
 * account's OpenAI key, so the user confirms and picks a quality. No
 * prices on screen (product decision); the real cost is logged per
 * account (superadmin → Consumo).
 */
export function AiCostDialog({
  kind,
  defaultQuality = "high",
  onCancel,
  onConfirm,
}: {
  /** null = closed. */
  kind: "image" | "video" | null;
  defaultQuality?: AdImageQuality;
  onCancel: () => void;
  onConfirm: (quality: AdImageQuality) => void;
}) {
  const t = useTranslations("Publicidad.wizard.costDialog");
  const [picked, setPicked] = useState<AdImageQuality | null>(null);
  const quality = picked ?? defaultQuality;

  return (
    <Dialog
      open={kind !== null}
      onOpenChange={(open) => {
        if (!open) {
          setPicked(null);
          onCancel();
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Coins className="size-5 text-amber-500" aria-hidden />
            {kind === "video" ? t("titleVideo") : t("titleImage")}
          </DialogTitle>
          <DialogDescription>
            {t("body")}
            {kind === "video" ? ` ${t("bodyVideo")}` : ""}
          </DialogDescription>
        </DialogHeader>

        <fieldset className="grid gap-2">
          <legend className="mb-2 text-xs font-medium text-muted-foreground">{t("qualityLabel")}</legend>
          {AD_IMAGE_QUALITIES.map((q) => (
            <label
              key={q}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm transition-colors",
                quality === q ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
              )}
            >
              <input
                type="radio"
                name="ai-image-quality"
                value={q}
                checked={quality === q}
                onChange={() => setPicked(q)}
                className="mt-0.5 accent-[var(--primary)]"
              />
              <span className="flex-1">
                <span className="block font-medium text-foreground">{t(`quality.${q}.name`)}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{t(`quality.${q}.hint`)}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setPicked(null);
              onCancel();
            }}
          >
            {t("cancel")}
          </Button>
          <Button
            type="button"
            onClick={() => {
              setPicked(null);
              onConfirm(quality);
            }}
          >
            {t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
