"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import {
  Loader2,
  ImageOff,
  Image as ImageIcon,
  Video,
  Sparkles,
  Wand2,
  Check,
  ThumbsUp,
  MessageCircle,
  Share2,
  MoreHorizontal,
} from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import {
  MEDIA_MAX_BYTES_BY_KIND,
  deleteAccountMedia,
  uploadAccountMedia,
} from "@/lib/storage/upload-media";
import {
  isKenBurnsRenderingSupported,
  renderKenBurnsVideo,
} from "@/lib/video/ken-burns-renderer";
import type { VideoStoryboard } from "@/lib/ai/ad-video-storyboard";
import {
  combineLocalDateTime,
  toLocalDateInputValue,
  toLocalTimeInputValue,
} from "@/lib/datetime/local-datetime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Product } from "./products-section";
import { AiCostDialog } from "./ai-cost-dialog";
import { AdDesignerDialog } from "./ad-designer-dialog";
import type { AdImageQuality } from "@/lib/ai/pricing";
import type { AdBrief, AdReference } from "@/lib/ai/ad-brief";
import { designSessionIsEmpty, type DesignSession } from "@/lib/ai/design-session";
import { composePostCaption, generateRefCode, normalizeWhatsappNumber } from "@/lib/publicidad/whatsapp-link";

export interface PostDraftState {
  id?: string;
  product_id: string;
  prompt: string;
  body: string;
  media_path: string | null;
  media_kind: "image" | "video";
  publish_to_facebook: boolean;
  publish_to_instagram: boolean;
  scheduled_at: string | null; // ISO, null = "now"
  imageFile: File | null;
  imagePreviewUrl: string | null;
  /** The AI designer's chat, brief and reference images for this post. */
  design_session: DesignSession | null;
  /** "Escríbenos por WhatsApp" number (null = no link) and its post code. */
  whatsapp_number: string | null;
  ref_code: string | null;
}

export function emptyPostDraft(): PostDraftState {
  return {
    product_id: "",
    prompt: "",
    body: "",
    media_path: null,
    media_kind: "image",
    publish_to_facebook: false,
    publish_to_instagram: false,
    scheduled_at: null,
    imageFile: null,
    imagePreviewUrl: null,
    design_session: null,
    whatsapp_number: null,
    ref_code: null,
  };
}

const IDEA_SUGGESTIONS = [
  { key: "discount", icon: "%" },
  { key: "delivery", icon: "🚚" },
  { key: "newItem", icon: "✨" },
] as const;

function Pill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        active
          ? "rounded-full border border-primary bg-primary/10 px-3 py-1.5 text-sm font-medium text-primary"
          : "rounded-full border border-border bg-muted px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      }
    >
      {children}
    </button>
  );
}

interface CreatePostWizardProps {
  open: boolean;
  editing: PostDraftState | null;
  onClose: () => void;
  onSaved: () => void;
}

export function CreatePostWizard({ open, editing, onClose, onSaved }: CreatePostWizardProps) {
  const t = useTranslations("Publicidad.wizard");
  const supabase = createClient();
  const { accountId } = useAuth();

  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<PostDraftState>(editing ?? emptyPostDraft());
  const [saving, setSaving] = useState(false);
  const [generatingCaption, setGeneratingCaption] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  const [costPrompt, setCostPrompt] = useState<"image" | "video" | null>(null);
  const [designerOpen, setDesignerOpen] = useState(false);
  // A fresh designer (restored from the opened post's saved session) on
  // every wizard opening — never another post's leftovers.
  const [designerKey, setDesignerKey] = useState(0);
  const [connectedNumber, setConnectedNumber] = useState<string | null>(null);
  const [generatingVideo, setGeneratingVideo] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [accountName, setAccountName] = useState<string | null>(null);
  const [previewPlatform, setPreviewPlatform] = useState<"facebook" | "instagram">("facebook");
  const [scheduleMode, setScheduleMode] = useState<"now" | "later">(
    editing?.scheduled_at ? "later" : "now",
  );
  const [scheduleDate, setScheduleDate] = useState("");
  const [scheduleTime, setScheduleTime] = useState("18:00");

  // The media_path the draft had when the wizard opened (null for a
  // brand-new post) — the only path save()/discard logic treats as
  // "already committed"; anything the wizard creates after that (a
  // regenerated image/video, an abandoned generation) gets cleaned up
  // instead of left orphaned in storage.
  const originalMediaPathRef = useRef<string | null>(null);
  // Same idea for the designer's reference images.
  const originalRefPathsRef = useRef<Set<string>>(new Set());
  // Bumped on every open/close and every switch to a different draft —
  // an in-flight generate call checks this when it resolves and drops
  // its result (deleting any file it already created) if the wizard has
  // since moved on, instead of writing into whatever draft is now open.
  const generationTokenRef = useRef(0);

  const loadProducts = useCallback(async () => {
    if (!accountId) return;
    const { data } = await supabase
      .from("products")
      .select("id, name, sku, description, price, currency, active, image_path")
      .eq("account_id", accountId)
      .eq("active", true)
      .order("created_at", { ascending: false });
    setProducts((data as Product[]) ?? []);
  }, [supabase, accountId]);

  const loadAccountName = useCallback(async () => {
    if (!accountId) return;
    const { data } = await supabase
      .from("social_accounts")
      .select("name")
      .eq("account_id", accountId)
      .limit(1)
      .maybeSingle();
    setAccountName((data as { name: string } | null)?.name ?? null);
  }, [supabase, accountId]);

  // The account's connected WhatsApp number: a new post offers it for the
  // "Escríbenos por WhatsApp" link by default.
  const loadWhatsappNumber = useCallback(async () => {
    if (!accountId) return;
    const { data } = await supabase
      .from("whatsapp_config")
      .select("display_phone_number, status")
      .eq("account_id", accountId)
      .maybeSingle();
    const row = data as { display_phone_number: string | null; status: string } | null;
    const number = row?.status === "connected" ? normalizeWhatsappNumber(row.display_phone_number) : null;
    setConnectedNumber(number);
    if (number && !editing?.id) {
      setDraft((d) =>
        d.id || d.whatsapp_number !== null ? d : { ...d, whatsapp_number: number, ref_code: d.ref_code ?? generateRefCode() },
      );
    }
  }, [supabase, accountId, editing]);

  useEffect(() => {
    if (!open) return;
    void loadProducts();
    void loadAccountName();
    void loadWhatsappNumber();
  }, [open, loadProducts, loadAccountName, loadWhatsappNumber]);

  useEffect(() => {
    if (!open) return;
    const next = editing ?? emptyPostDraft();
    setDraft(next);
    setStep(1);
    setDesignerKey((k) => k + 1);
    originalMediaPathRef.current = next.media_path;
    originalRefPathsRef.current = new Set((next.design_session?.references ?? []).map((r) => r.path));
    setScheduleMode(next.scheduled_at ? "later" : "now");
    if (next.scheduled_at) {
      const d = new Date(next.scheduled_at);
      setScheduleDate(toLocalDateInputValue(d));
      setScheduleTime(toLocalTimeInputValue(d));
    } else {
      setScheduleDate("");
      setScheduleTime("18:00");
    }
  }, [open, editing]);

  // Invalidates any generation in flight from a previous open, or from
  // editing a different draft — runs on every open AND close, and on
  // every switch to a different `editing` draft.
  useEffect(() => {
    generationTokenRef.current += 1;
  }, [open, editing]);

  const previewImageUrl = useMemo(
    () =>
      draft.imagePreviewUrl ?? (draft.imageFile ? URL.createObjectURL(draft.imageFile) : null),
    [draft.imagePreviewUrl, draft.imageFile],
  );

  function selectSuggestion(key: (typeof IDEA_SUGGESTIONS)[number]["key"]) {
    setDraft({ ...draft, prompt: t(`suggestions.${key}`) });
  }

  async function postJson<T>(url: string, payload: unknown): Promise<T> {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const message =
        data && typeof data === "object" && typeof (data as { error?: unknown }).error === "string"
          ? (data as { error: string }).error
          : t("generateError");
      throw new Error(message);
    }
    return data as T;
  }

  async function generateCaption() {
    if (!draft.prompt.trim()) {
      toast.error(t("ideaRequired"));
      return;
    }
    const token = generationTokenRef.current;
    setGeneratingCaption(true);
    try {
      const data = await postJson<{ caption: string }>("/api/publicidad/generate-caption", {
        idea: draft.prompt.trim(),
        product_id: draft.product_id || undefined,
      });
      // The wizard may have closed, or reopened for a different draft,
      // while this call was in flight — a stale result has nothing of
      // its own to clean up (no storage was created), so just drop it.
      if (generationTokenRef.current === token) {
        setDraft((d) => ({ ...d, body: data.caption }));
      }
    } catch (err) {
      if (generationTokenRef.current === token) {
        toast.error(err instanceof Error ? err.message : t("generateError"));
      }
    } finally {
      setGeneratingCaption(false);
    }
  }

  // Shared core for both "Generar imagen con IA" and "Generar video con
  // IA" (video always animates a freshly generated still) — caller owns
  // its own loading state and error toast is shown here so both callers
  // get it without duplicating the try/catch.
  async function generateImage(
    quality: AdImageQuality,
    design?: { brief: AdBrief; references: AdReference[] },
  ): Promise<{ path: string; url: string } | null> {
    if (!draft.prompt.trim()) {
      toast.error(t("ideaRequired"));
      return null;
    }
    try {
      const data = await postJson<{ path: string; url: string }>("/api/publicidad/generate-image", {
        idea: draft.prompt.trim(),
        product_id: draft.product_id || undefined,
        quality,
        brief: design?.brief,
        references: design?.references,
      });
      return { path: data.path, url: data.url };
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("generateError"));
      return null;
    }
  }

  // Deletes whatever media a successful generation is about to replace
  // — but never the asset the draft already had saved when the wizard
  // opened (`originalMediaPathRef`); that one only gets superseded once
  // `save()` actually commits the new one.
  function supersedeMedia(newPath: string, previousMediaPath: string | null) {
    if (
      previousMediaPath &&
      previousMediaPath !== newPath &&
      previousMediaPath !== originalMediaPathRef.current
    ) {
      void deleteAccountMedia("ad-media", previousMediaPath).catch(() => {});
    }
  }

  // Generating costs money: the buttons first open the cost warning
  // (AiCostDialog); only its confirmation starts the generation.
  function askCost(kind: "image" | "video") {
    if (!draft.prompt.trim()) {
      toast.error(t("ideaRequired"));
      return;
    }
    setCostPrompt(kind);
  }

  function onCostConfirmed(quality: AdImageQuality) {
    const kind = costPrompt;
    setCostPrompt(null);
    if (kind === "video") void onGenerateVideoClick(quality);
  }

  const onDesignSessionChange = useCallback(
    (session: DesignSession) => setDraft((d) => ({ ...d, design_session: session })),
    [],
  );

  // "Generar imagen con IA" opens the AI designer: it builds the brief
  // with the user and confirms the cost itself before calling back here.
  function openDesigner() {
    if (!draft.prompt.trim()) {
      toast.error(t("ideaRequired"));
      return;
    }
    setDesignerOpen(true);
  }

  async function onGenerateImageClick(
    quality: AdImageQuality,
    design?: { brief: AdBrief; references: AdReference[] },
  ) {
    const token = generationTokenRef.current;
    const previousMediaPath = draft.media_path;
    setGeneratingImage(true);
    try {
      const result = await generateImage(quality, design);
      if (!result) return;
      if (generationTokenRef.current !== token) {
        // Nowhere to put this anymore — the wizard moved on.
        void deleteAccountMedia("ad-media", result.path).catch(() => {});
        return;
      }
      supersedeMedia(result.path, previousMediaPath);
      setDraft((d) => ({
        ...d,
        media_kind: "image",
        imageFile: null,
        imagePreviewUrl: result.url,
        media_path: result.path,
      }));
    } finally {
      setGeneratingImage(false);
    }
  }

  async function onGenerateVideoClick(quality: AdImageQuality) {
    if (!draft.prompt.trim()) {
      toast.error(t("ideaRequired"));
      return;
    }
    if (!isKenBurnsRenderingSupported()) {
      toast.error(t("videoNotSupported"));
      return;
    }
    const token = generationTokenRef.current;
    const previousMediaPath = draft.media_path;
    setGeneratingVideo(true);
    let baseImage: { path: string; url: string } | null = null;
    try {
      baseImage = await generateImage(quality);
      if (!baseImage) return;
      if (generationTokenRef.current !== token) {
        void deleteAccountMedia("ad-media", baseImage.path).catch(() => {});
        return;
      }

      const { storyboard } = await postJson<{ storyboard: VideoStoryboard }>(
        "/api/publicidad/generate-video-storyboard",
        {
          idea: draft.prompt.trim(),
          caption: draft.body.trim() || draft.prompt.trim(),
          product_id: draft.product_id || undefined,
        },
      );

      const blob = await renderKenBurnsVideo(baseImage.url, storyboard);
      // The renderer already picked the one MIME type this browser can
      // actually record (webm or, as a fallback, mp4) — name the file
      // to match rather than hard-coding ".webm".
      const ext = blob.type.includes("mp4") ? "mp4" : "webm";
      const file = new File([blob], `ad-video.${ext}`, { type: blob.type || "video/webm" });
      if (file.size > MEDIA_MAX_BYTES_BY_KIND.video) {
        toast.error(t("videoTooLarge"));
        void deleteAccountMedia("ad-media", baseImage.path).catch(() => {});
        return;
      }
      const uploaded = await uploadAccountMedia("ad-media", file);
      // The base still image was only scaffolding for the video — clean
      // it up now that the real asset (the clip) is uploaded, same
      // "don't orphan storage" convention as elsewhere in this file.
      void deleteAccountMedia("ad-media", baseImage.path).catch(() => {});

      if (generationTokenRef.current !== token) {
        void deleteAccountMedia("ad-media", uploaded.path).catch(() => {});
        return;
      }
      supersedeMedia(uploaded.path, previousMediaPath);
      setDraft((d) => ({
        ...d,
        media_kind: "video",
        imageFile: null,
        imagePreviewUrl: uploaded.publicUrl,
        media_path: uploaded.path,
      }));
    } catch (err) {
      if (baseImage) void deleteAccountMedia("ad-media", baseImage.path).catch(() => {});
      if (generationTokenRef.current === token) {
        toast.error(err instanceof Error ? err.message : t("generateError"));
      }
    } finally {
      setGeneratingVideo(false);
    }
  }

  async function save(): Promise<boolean> {
    if (!accountId) return false;
    if (!draft.prompt.trim()) {
      toast.error(t("ideaRequired"));
      setStep(1);
      return false;
    }
    if (!draft.product_id) {
      toast.error(t("productRequired"));
      setStep(1);
      return false;
    }
    if (!draft.publish_to_facebook && !draft.publish_to_instagram) {
      toast.error(t("platformRequired"));
      setStep(1);
      return false;
    }
    if (draft.imageFile && draft.imageFile.size > MEDIA_MAX_BYTES_BY_KIND.image) {
      toast.error(t("imageTooLarge"));
      setStep(2);
      return false;
    }
    const whatsappNumber = normalizeWhatsappNumber(draft.whatsapp_number);
    if (draft.whatsapp_number !== null && !whatsappNumber) {
      toast.error(t("whatsappInvalid"));
      setStep(1);
      return false;
    }

    setSaving(true);
    try {
      let mediaPath = draft.media_path;
      if (draft.imageFile) {
        const uploaded = await uploadAccountMedia("ad-media", draft.imageFile);
        mediaPath = uploaded.path;
      }

      let scheduledAt: string | null = null;
      if (scheduleMode === "later" && scheduleDate) {
        scheduledAt = combineLocalDateTime(scheduleDate, scheduleTime || "00:00").toISOString();
        // A schedule that's already in the past (or exactly "now") is
        // not a real future commitment — keeping it would make the
        // Fase D sweep treat this save as "please auto-publish this
        // immediately", which is never what saving/editing a post
        // means on its own. Found in review: editing an already-
        // published post keeps its old scheduled_at and clears its
        // post ids, so without this guard the sweep would silently
        // re-publish a duplicate within minutes of a routine edit.
        if (new Date(scheduledAt).getTime() <= Date.now()) {
          scheduledAt = null;
        }
      }

      const row = {
        account_id: accountId,
        product_id: draft.product_id,
        prompt: draft.prompt.trim(),
        // The AI-generated (or manually edited) caption is the real post
        // body; falling back to the idea text keeps old drafts (saved
        // before Fase B's caption generation existed) working.
        body: draft.body.trim() || draft.prompt.trim(),
        media_path: mediaPath,
        media_kind: draft.media_kind,
        publish_to_facebook: draft.publish_to_facebook,
        publish_to_instagram: draft.publish_to_instagram,
        scheduled_at: scheduledAt,
        // The link itself is added to the caption at publish time
        // (composePostCaption), so editing never duplicates it.
        whatsapp_number: whatsappNumber,
        ref_code: whatsappNumber ? draft.ref_code ?? generateRefCode() : null,
        design_session: draft.design_session && !designSessionIsEmpty(draft.design_session) ? draft.design_session : null,
        status: "draft" as const,
        // Editing (or re-saving) a post invalidates any previous publish
        // attempt's result — the content it describes no longer matches
        // what's live. Clearing these here (rather than only on the
        // publish route) means the library never shows a stale
        // "Facebook: <old error>" line under a post that's back in
        // "Borrador". Harmless no-op for a brand-new/already-draft post,
        // since they're already null.
        facebook_post_id: null,
        facebook_publish_error: null,
        instagram_post_id: null,
        instagram_publish_error: null,
        published_at: null,
        // Also release any in-flight publish claim (see
        // publish-post.ts) — this save supersedes whatever that
        // attempt was working from.
        publish_attempt_at: null,
      };

      const { data, error } = draft.id
        ? await supabase.from("social_posts").update(row).eq("id", draft.id).select("id")
        : await supabase.from("social_posts").insert(row).select("id");

      if (error || !data || data.length === 0) {
        toast.error(error?.message || t("saveError"));
        return false;
      }
      // Now that the new media is safely committed, the asset the draft
      // had when the wizard opened (if any, and if different) is
      // superseded — clean it up rather than leaving it orphaned.
      const original = originalMediaPathRef.current;
      if (original && original !== mediaPath) {
        void deleteAccountMedia("ad-media", original).catch(() => {});
      }
      // Reference images the saved session no longer uses.
      const keptRefs = new Set((row.design_session?.references ?? []).map((r) => r.path));
      for (const path of originalRefPathsRef.current) {
        if (!keptRefs.has(path)) void deleteAccountMedia("ad-media", path).catch(() => {});
      }
      toast.success(t("saved"));
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("saveError"));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function saveAndClose() {
    if (await save()) {
      onSaved();
      onClose();
    }
  }

  // Closing without saving (Cancel, Esc, clicking outside) — unlike
  // saveAndClose, nothing has been committed, so any media the wizard
  // generated/uploaded THIS session (anything past what the draft
  // already had when it opened) is an orphan and gets cleaned up.
  function handleDiscard() {
    const original = originalMediaPathRef.current;
    if (draft.media_path && draft.media_path !== original) {
      void deleteAccountMedia("ad-media", draft.media_path).catch(() => {});
    }
    // Reference images uploaded to the designer this session, never saved.
    for (const r of draft.design_session?.references ?? []) {
      if (!originalRefPathsRef.current.has(r.path)) void deleteAccountMedia("ad-media", r.path).catch(() => {});
    }
    onClose();
  }

  const isGenerating = generatingCaption || generatingImage || generatingVideo;

  const steps = [
    { n: 1, key: "idea" },
    { n: 2, key: "design" },
    { n: 3, key: "schedule" },
    { n: 4, key: "review" },
  ] as const;

  const selectedProduct = products.find((p) => p.id === draft.product_id) ?? null;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !isGenerating && handleDiscard()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto scrollbar-none sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
        </DialogHeader>

        <div className="flex items-center gap-2 border-b border-border pb-3">
          {steps.map((s) => (
            <div key={s.n} className="flex items-center gap-1.5">
              <span
                className={
                  s.n === step
                    ? "flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground"
                    : s.n < step
                      ? "flex h-6 w-6 items-center justify-center rounded-full bg-primary/20 text-primary"
                      : "flex h-6 w-6 items-center justify-center rounded-full bg-muted text-xs text-muted-foreground"
                }
              >
                {s.n < step ? <Check className="h-3.5 w-3.5" /> : s.n}
              </span>
              <span
                className={
                  s.n === step ? "text-sm font-medium text-foreground" : "text-sm text-muted-foreground"
                }
              >
                {t(`steps.${s.key}`)}
              </span>
            </div>
          ))}
        </div>

        <div className="grid gap-4 py-2 sm:grid-cols-2">
          <div className="space-y-4">
            {step === 1 && (
              <>
                <div className="rounded-xl border border-border p-3">
                  <Label className="mb-1 block text-xs text-muted-foreground">{t("ideaLabel")}</Label>
                  <Textarea
                    value={draft.prompt}
                    onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
                    placeholder={t("ideaPlaceholder")}
                    className="min-h-20 max-h-40 overflow-y-auto"
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {IDEA_SUGGESTIONS.map((s) => (
                      <Pill key={s.key} active={false} onClick={() => selectSuggestion(s.key)}>
                        {s.icon} {t(`suggestions.${s.key}`)}
                      </Pill>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void generateCaption()}
                      disabled={generatingCaption}
                    >
                      {generatingCaption ? (
                        <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="mr-1 h-3.5 w-3.5" />
                      )}
                      {generatingCaption ? t("generating") : t("generatePrompt")}
                    </Button>
                  </div>
                </div>
                <div className="rounded-xl border border-border p-3">
                  <Label className="mb-1 block text-xs text-muted-foreground">
                    {t("captionLabel")}
                  </Label>
                  <Textarea
                    value={draft.body}
                    onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                    placeholder={t("captionPlaceholder")}
                    className="min-h-16 max-h-64 overflow-y-auto"
                  />
                </div>
                <div className="rounded-xl border border-border p-3">
                  <Label className="mb-1 block text-xs text-muted-foreground">
                    {t("productLabel")}
                  </Label>
                  {products.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t("noProductsYet")}</p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {products.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setDraft({ ...draft, product_id: p.id })}
                          className={
                            draft.product_id === p.id
                              ? "rounded-xl border-2 border-primary bg-primary/5 p-3 text-left"
                              : "rounded-xl border border-border p-3 text-left hover:bg-muted"
                          }
                        >
                          <p className="truncate text-sm font-medium text-foreground">{p.name}</p>
                          {p.price != null ? (
                            <p className="text-xs text-muted-foreground">
                              {p.currency} {p.price}
                            </p>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="rounded-xl border border-border p-3">
                  <Label className="mb-1 block text-xs text-muted-foreground">
                    {t("platformLabel")}
                  </Label>
                  <div className="flex gap-2">
                    <Pill
                      active={draft.publish_to_facebook}
                      onClick={() =>
                        setDraft({ ...draft, publish_to_facebook: !draft.publish_to_facebook })
                      }
                    >
                      Facebook
                    </Pill>
                    <Pill
                      active={draft.publish_to_instagram}
                      onClick={() =>
                        setDraft({ ...draft, publish_to_instagram: !draft.publish_to_instagram })
                      }
                    >
                      Instagram
                    </Pill>
                  </div>
                </div>
                <div className="rounded-xl border border-border p-3">
                  <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={draft.whatsapp_number !== null}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          whatsapp_number: e.target.checked ? (connectedNumber ?? "") : null,
                          ref_code: draft.ref_code ?? generateRefCode(),
                        })
                      }
                    />
                    {t("whatsappToggle")}
                  </label>
                  {draft.whatsapp_number !== null && (
                    <div className="mt-2">
                      <Input
                        inputMode="tel"
                        value={draft.whatsapp_number}
                        onChange={(e) => setDraft({ ...draft, whatsapp_number: e.target.value })}
                        placeholder={t("whatsappPlaceholder")}
                        aria-label={t("whatsappLabel")}
                      />
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t("whatsappHint", { code: draft.ref_code ?? "" })}
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}

            {step === 2 && (
              <div className="rounded-xl border border-border p-3">
                <Label className="mb-2 block text-xs text-muted-foreground">{t("mediaLabel")}</Label>
                <div className="grid gap-2">
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-muted px-3 py-2.5 text-sm font-medium text-foreground hover:bg-muted/70">
                    <ImageIcon className="h-4 w-4" />
                    {t("uploadOwnImage")}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          media_kind: "image",
                          imageFile: e.target.files?.[0] ?? null,
                          imagePreviewUrl: null,
                        })
                      }
                    />
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    className="justify-start"
                    onClick={openDesigner}
                    disabled={generatingImage || generatingVideo}
                  >
                    {generatingImage ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="mr-2 h-4 w-4" />
                    )}
                    {generatingImage ? t("generating") : t("generateImage")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="justify-start"
                    onClick={() => askCost("video")}
                    disabled={generatingImage || generatingVideo}
                  >
                    {generatingVideo ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Video className="mr-2 h-4 w-4" />
                    )}
                    {generatingVideo ? t("generating") : t("generateVideo")}
                  </Button>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="rounded-xl border border-border p-3">
                <Label className="mb-1 block text-xs text-muted-foreground">{t("whenLabel")}</Label>
                <div className="flex gap-2">
                  <Pill active={scheduleMode === "now"} onClick={() => setScheduleMode("now")}>
                    {t("now")}
                  </Pill>
                  <Pill active={scheduleMode === "later"} onClick={() => setScheduleMode("later")}>
                    {t("schedule")}
                  </Pill>
                </div>
                {scheduleMode === "later" && (
                  <div className="mt-3 flex gap-3">
                    <div className="flex-1">
                      <Label className="mb-1 block text-xs text-muted-foreground">{t("dateLabel")}</Label>
                      <Input
                        type="date"
                        value={scheduleDate}
                        onChange={(e) => setScheduleDate(e.target.value)}
                      />
                    </div>
                    <div className="flex-1">
                      <Label className="mb-1 block text-xs text-muted-foreground">{t("timeLabel")}</Label>
                      <Input
                        type="time"
                        value={scheduleTime}
                        onChange={(e) => setScheduleTime(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {step === 4 && (
              <div className="space-y-3 rounded-xl border border-border p-3">
                <div className="rounded-lg bg-muted p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t("summary")}
                  </p>
                  <p className="mt-1 text-sm text-foreground">
                    {draft.body.trim() || draft.prompt}
                  </p>
                  {selectedProduct ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("productLabel")}: {selectedProduct.name}
                    </p>
                  ) : null}
                </div>
                <p className="text-sm text-muted-foreground">
                  {scheduleMode === "later" && scheduleDate
                    ? t("scheduledFor", { date: scheduleDate, time: scheduleTime })
                    : t("willSaveAsDraft")}
                </p>
              </div>
            )}

            <div className="flex justify-between pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => (step === 1 ? handleDiscard() : setStep(step - 1))}
                disabled={saving || (step === 1 && isGenerating)}
              >
                {step === 1 ? t("cancel") : t("back")}
              </Button>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void saveAndClose()}
                  disabled={saving || isGenerating}
                >
                  {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                  {t("saveDraft")}
                </Button>
                {step < 4 ? (
                  <Button type="button" onClick={() => setStep(step + 1)}>
                    {t("continue")}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={() => void saveAndClose()}
                    disabled={saving || isGenerating}
                  >
                    {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                    {scheduleMode === "later" ? t("schedulePost") : t("saveDraft")}
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex gap-2">
              <Pill active={previewPlatform === "instagram"} onClick={() => setPreviewPlatform("instagram")}>
                Instagram
              </Pill>
              <Pill active={previewPlatform === "facebook"} onClick={() => setPreviewPlatform("facebook")}>
                Facebook
              </Pill>
            </div>
            {/* Mimics real post chrome so the preview reads as "this is what
                it'll look like once published", not a generic form summary. */}
            <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
              <div className="flex items-center gap-2 px-3 pt-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                  {(accountName ?? "?").slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {accountName ?? t("yourPage")}
                  </p>
                  <p className="text-xs text-muted-foreground">{t("sponsored")}</p>
                </div>
                <MoreHorizontal className="h-4 w-4 text-muted-foreground" />
              </div>
              <p className="whitespace-pre-wrap break-words px-3 pt-2 pb-2 text-sm text-foreground">
                {/* Exactly what publish-post.ts sends to this platform. */}
                {composePostCaption(draft.body.trim() || draft.prompt || t("previewPlaceholder"), previewPlatform, {
                  whatsappNumber: draft.whatsapp_number,
                  refCode: draft.ref_code,
                  productName: selectedProduct?.name ?? null,
                })}
              </p>
              {previewImageUrl ? (
                draft.media_kind === "video" ? (
                  <video
                    src={previewImageUrl}
                    className="h-44 w-full object-cover"
                    autoPlay
                    muted
                    loop
                    playsInline
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={previewImageUrl} alt="" className="h-44 w-full object-cover" />
                )
              ) : (
                <div className="flex h-44 w-full items-center justify-center bg-muted text-muted-foreground">
                  <ImageOff className="h-6 w-6" />
                </div>
              )}
              <div className="flex items-center gap-4 border-t border-border px-3 py-2 text-muted-foreground">
                <span className="flex items-center gap-1 text-xs">
                  <ThumbsUp className="h-3.5 w-3.5" /> {t("like")}
                </span>
                <span className="flex items-center gap-1 text-xs">
                  <MessageCircle className="h-3.5 w-3.5" /> {t("comment")}
                </span>
                <span className="flex items-center gap-1 text-xs">
                  <Share2 className="h-3.5 w-3.5" /> {t("share")}
                </span>
              </div>
            </div>
            {previewPlatform === "instagram" ? (
              <p className="text-xs text-muted-foreground">{t("instagramLinkNote")}</p>
            ) : null}
          </div>
        </div>
        <AiCostDialog kind={costPrompt} onCancel={() => setCostPrompt(null)} onConfirm={onCostConfirmed} />
        <AdDesignerDialog
          key={designerKey}
          open={designerOpen}
          idea={draft.prompt.trim()}
          productId={draft.product_id || null}
          initialSession={draft.design_session}
          onSessionChange={onDesignSessionChange}
          onOpenChange={setDesignerOpen}
          onGenerate={({ brief, references, quality }) => {
            setDesignerOpen(false);
            void onGenerateImageClick(quality, { brief, references });
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
