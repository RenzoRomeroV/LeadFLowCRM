"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { ImagePlus, Loader2, Palette, Plus, Send, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AD_FORMATS,
  AD_LAYOUTS,
  MAX_BENEFITS,
  MAX_REFERENCES,
  REFERENCE_ROLES,
  briefReady,
  emptyBrief,
  type AdBrief,
  type AdReference,
  type ReferenceRole,
} from "@/lib/ai/ad-brief";
import type { AdImageQuality } from "@/lib/ai/pricing";
import type { DesignSession } from "@/lib/ai/design-session";
import { createClient } from "@/lib/supabase/client";
import { MEDIA_MAX_BYTES_BY_KIND, deleteAccountMedia, uploadAccountMedia } from "@/lib/storage/upload-media";
import { cn } from "@/lib/utils";
import { AiCostDialog } from "./ai-cost-dialog";

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

interface UiReference extends AdReference {
  previewUrl: string;
}

const REFERENCE_TYPES = "image/png,image/jpeg,image/webp";

/**
 * The "AI graphic designer": chats with the user to fill the ad brief
 * (texts, layout, scene, colors, reference images), asks what is
 * missing, and only lets them generate once the brief is ready. See
 * docs/superpowers/specs/2026-12-01-disenador-ia-publicidad-design.md.
 */
function referencePreviewUrl(path: string): string {
  return createClient().storage.from("ad-media").getPublicUrl(path).data.publicUrl;
}

export function AdDesignerDialog({
  open,
  idea,
  productId,
  initialSession,
  onSessionChange,
  onOpenChange,
  onGenerate,
}: {
  open: boolean;
  idea: string;
  productId: string | null;
  /** The session saved with the post (null for a new one): restores the
   *  chat, the brief and the attached images so the designer continues. */
  initialSession: DesignSession | null;
  /** Every change, so the wizard saves it with the post. */
  onSessionChange: (session: DesignSession) => void;
  onOpenChange: (open: boolean) => void;
  onGenerate: (args: { brief: AdBrief; references: AdReference[]; quality: AdImageQuality }) => void;
}) {
  const t = useTranslations("Publicidad.designer");
  const [brief, setBrief] = useState<AdBrief>(() => initialSession?.brief ?? emptyBrief());
  const [messages, setMessages] = useState<ChatTurn[]>(() => initialSession?.messages ?? []);
  const [references, setReferences] = useState<UiReference[]>(() =>
    (initialSession?.references ?? []).map((r) => ({ ...r, previewUrl: referencePreviewUrl(r.path) })),
  );
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const startedRef = useRef(false);
  // Images already saved with the post: removing one here must not delete
  // the file until the post is saved without it (or deleted).
  const savedPathsRef = useRef(new Set((initialSession?.references ?? []).map((r) => r.path)));
  const onSessionChangeRef = useRef(onSessionChange);
  useEffect(() => {
    onSessionChangeRef.current = onSessionChange;
  }, [onSessionChange]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ block: "end" });
  }, [messages, thinking]);

  useEffect(() => {
    onSessionChangeRef.current({
      brief,
      messages,
      references: references.map(({ path, role }) => ({ path, role })),
    });
  }, [brief, messages, references]);

  async function ask(history: ChatTurn[], currentBrief: AdBrief, refs: UiReference[]) {
    setThinking(true);
    try {
      const res = await fetch("/api/publicidad/designer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idea,
          product_id: productId || undefined,
          brief: currentBrief,
          messages: history,
          references: refs.map(({ path, role }) => ({ path, role })),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error((data && typeof data.error === "string" && data.error) || t("error"));
      setBrief(data.brief as AdBrief);
      setMessages([...history, { role: "assistant", content: (data.reply as string) || t("updated") }]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("error"));
    } finally {
      setThinking(false);
    }
  }

  // First proposal as soon as the designer opens — only for a brand-new
  // chat; a restored session continues where it was left.
  useEffect(() => {
    if (open && !startedRef.current && messages.length === 0 && idea.trim()) {
      startedRef.current = true;
      void ask([], brief, references);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- first open only
  }, [open]);

  function send() {
    const text = draft.trim();
    if (!text || thinking) return;
    setDraft("");
    void ask([...messages, { role: "user", content: text }], brief, references);
  }

  async function addReference(file: File) {
    if (references.length >= MAX_REFERENCES) return;
    if (!REFERENCE_TYPES.split(",").includes(file.type)) {
      toast.error(t("refType"));
      return;
    }
    if (file.size > MEDIA_MAX_BYTES_BY_KIND.image) {
      toast.error(t("refTooLarge"));
      return;
    }
    setUploading(true);
    try {
      const uploaded = await uploadAccountMedia("ad-media", file);
      const role: ReferenceRole = references.some((r) => r.role === "logo") ? "product" : "logo";
      setReferences((r) => [...r, { path: uploaded.path, role, previewUrl: uploaded.publicUrl }]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("error"));
    } finally {
      setUploading(false);
    }
  }

  function removeReference(path: string) {
    setReferences((r) => r.filter((x) => x.path !== path));
    if (!savedPathsRef.current.has(path)) void deleteAccountMedia("ad-media", path).catch(() => {});
  }

  const set = <K extends keyof AdBrief>(key: K, value: AdBrief[K]) => setBrief((b) => ({ ...b, [key]: value }));
  const ready = briefReady(brief);
  const missing = [!brief.scene.trim() && t("fields.scene"), brief.layout !== "free" && !brief.title.trim() && t("fields.title")].filter(
    Boolean,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto scrollbar-none sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Palette className="size-5 text-primary" aria-hidden />
            {t("title")}
          </DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 md:grid-cols-2">
          {/* Chat with the designer */}
          <div className="flex min-h-[420px] flex-col rounded-xl border border-border">
            <div className="relative flex-1 space-y-3 overflow-y-auto scrollbar-none p-3" style={{ maxHeight: 360 }}>
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={cn(
                    "max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm",
                    m.role === "assistant" ? "bg-muted text-foreground" : "ml-auto bg-primary text-primary-foreground",
                  )}
                >
                  {m.content}
                </div>
              ))}
              {thinking && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" /> {t("thinking")}
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Reference images */}
            <div className="border-t border-border p-3">
              <div className="flex flex-wrap items-start gap-2">
                {references.map((r) => (
                  <div key={r.path} className="relative w-24 rounded-lg border border-border p-1">
                    {/* eslint-disable-next-line @next/next/no-img-element -- user upload preview */}
                    <img src={r.previewUrl} alt="" className="h-14 w-full rounded object-contain bg-muted/40" />
                    <select
                      aria-label={t("refRole")}
                      value={r.role}
                      onChange={(e) =>
                        setReferences((all) =>
                          all.map((x) => (x.path === r.path ? { ...x, role: e.target.value as ReferenceRole } : x)),
                        )
                      }
                      className="mt-1 w-full rounded border border-border bg-background px-1 py-0.5 text-[11px]"
                    >
                      {REFERENCE_ROLES.map((role) => (
                        <option key={role} value={role}>
                          {t(`roles.${role}`)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => removeReference(r.path)}
                      aria-label={t("refRemove")}
                      className="absolute -right-2 -top-2 rounded-full border border-border bg-background p-0.5 text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ))}
                {references.length < MAX_REFERENCES && (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={uploading}
                    className="flex h-[88px] w-24 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-[11px] text-muted-foreground hover:bg-muted/50"
                  >
                    {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                    {t("refAdd")}
                  </button>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept={REFERENCE_TYPES}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void addReference(file);
                  }}
                />
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">{t("refHint", { max: MAX_REFERENCES })}</p>
            </div>

            <div className="flex gap-2 border-t border-border p-3">
              <Textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder={t("placeholder")}
                className="min-h-10 max-h-28 flex-1 resize-none overflow-y-auto"
              />
              <Button type="button" size="icon" onClick={send} disabled={thinking || !draft.trim()} aria-label={t("send")}>
                <Send className="size-4" />
              </Button>
            </div>
          </div>

          {/* The brief, editable */}
          <div className="space-y-3">
            <p className="text-xs font-medium text-muted-foreground">{t("briefTitle")}</p>
            <Field label={t("fields.title")}>
              <Input value={brief.title} onChange={(e) => set("title", e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("fields.highlight")}>
                <Input value={brief.highlight} onChange={(e) => set("highlight", e.target.value)} />
              </Field>
              <Field label={t("fields.tagline")}>
                <Input value={brief.tagline} onChange={(e) => set("tagline", e.target.value)} />
              </Field>
            </div>
            <Field label={t("fields.subtitle")}>
              <Input value={brief.subtitle} onChange={(e) => set("subtitle", e.target.value)} />
            </Field>
            <Field label={t("fields.benefits", { max: MAX_BENEFITS })}>
              <div className="space-y-2">
                {brief.benefits.map((b, i) => (
                  <div key={i} className="flex gap-1">
                    <Input
                      value={b.title}
                      placeholder={t("benefitTitle")}
                      className="w-2/5"
                      onChange={(e) =>
                        set("benefits", brief.benefits.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))
                      }
                    />
                    <Input
                      value={b.detail}
                      placeholder={t("benefitDetail")}
                      className="flex-1 text-xs"
                      onChange={(e) =>
                        set("benefits", brief.benefits.map((x, j) => (j === i ? { ...x, detail: e.target.value } : x)))
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("refRemove")}
                      onClick={() => set("benefits", brief.benefits.filter((_, j) => j !== i))}
                    >
                      <X className="size-3.5" />
                    </Button>
                  </div>
                ))}
                {brief.benefits.length < MAX_BENEFITS && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => set("benefits", [...brief.benefits, { title: "", detail: "" }])}
                  >
                    <Plus className="mr-1 size-3.5" /> {t("addBenefit")}
                  </Button>
                )}
              </div>
            </Field>
            <Field label={t("fields.cta")}>
              <Input value={brief.cta} onChange={(e) => set("cta", e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("fields.layout")}>
                <select
                  value={brief.layout}
                  onChange={(e) => set("layout", e.target.value as AdBrief["layout"])}
                  className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
                >
                  {AD_LAYOUTS.map((l) => (
                    <option key={l} value={l}>
                      {t(`layouts.${l}`)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("fields.format")}>
                <div className="flex gap-2">
                  {AD_FORMATS.map((f) => (
                    <Button
                      key={f}
                      type="button"
                      size="sm"
                      variant={brief.format === f ? "default" : "outline"}
                      onClick={() => set("format", f)}
                    >
                      {t(`formats.${f}`)}
                    </Button>
                  ))}
                </div>
              </Field>
            </div>
            <Field label={t("fields.scene")}>
              <Textarea
                value={brief.scene}
                onChange={(e) => set("scene", e.target.value)}
                className="min-h-16 max-h-32 overflow-y-auto scrollbar-none"
              />
            </Field>
            <Field label={t("fields.palette")}>
              <Input value={brief.palette} onChange={(e) => set("palette", e.target.value)} placeholder={t("palettePlaceholder")} />
            </Field>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">
            {ready ? t("readyHint") : t("missingHint", { fields: missing.join(", ") })}
          </p>
          <Button type="button" onClick={() => setConfirming(true)} disabled={thinking || uploading || !briefReady(brief)}>
            <Sparkles className="mr-2 size-4" /> {t("generate")}
          </Button>
        </div>

        <AiCostDialog
          kind={confirming ? "image" : null}
          onCancel={() => setConfirming(false)}
          onConfirm={(quality) => {
            setConfirming(false);
            onGenerate({ brief, references: references.map(({ path, role }) => ({ path, role })), quality });
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Label className="mb-1 block text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}
