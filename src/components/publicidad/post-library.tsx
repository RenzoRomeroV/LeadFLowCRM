"use client";

import { useState } from "react";
import {
  Loader2,
  Pencil,
  Trash2,
  ImageOff,
  Send,
  CheckCircle2,
  AlertCircle,
  BarChart3,
  Megaphone,
} from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { useCan } from "@/hooks/use-can";
import { deleteAccountMedia } from "@/lib/storage/upload-media";
import { Button } from "@/components/ui/button";
import { PostInsightsDialog } from "./post-insights-dialog";
import { PromotePostDialog } from "./promote-post-dialog";
import type { PostDraftState } from "./create-post-wizard";
import { sanitizeDesignSession } from "@/lib/ai/design-session";

export interface SocialPostCard {
  id: string;
  product_id: string | null;
  prompt: string | null;
  body: string;
  media_path: string | null;
  media_kind: "image" | "video";
  publish_to_facebook: boolean;
  publish_to_instagram: boolean;
  scheduled_at: string | null;
  status: "draft" | "published" | "failed";
  facebook_post_id: string | null;
  facebook_publish_error: string | null;
  instagram_post_id: string | null;
  instagram_publish_error: string | null;
  product_name: string | null;
  image_url: string | null;
  /** Raw JSON from social_posts — sanitized before use. */
  design_session: unknown;
  whatsapp_number: string | null;
  ref_code: string | null;
}

interface PostLibraryProps {
  posts: SocialPostCard[];
  loading: boolean;
  onEdit: (draft: PostDraftState) => void;
  onChanged: () => void;
}

export function PostLibrary({ posts, loading, onEdit, onChanged }: PostLibraryProps) {
  const t = useTranslations("Publicidad.library");
  const supabase = createClient();
  const canWrite = useCan("send-messages");
  // A Set, not a single id — publishing post A must not disable (or get
  // confused with) a concurrent publish of post B. Each post's own
  // button is independently disabled while ITS request is in flight.
  const [publishingIds, setPublishingIds] = useState<Set<string>>(new Set());
  const [insightsPostId, setInsightsPostId] = useState<string | null>(null);
  const [promotePost, setPromotePost] = useState<SocialPostCard | null>(null);

  async function publish(p: SocialPostCard) {
    if (!window.confirm(t("publishConfirm"))) return;
    setPublishingIds((prev) => new Set(prev).add(p.id));
    try {
      const res = await fetch("/api/publicidad/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ post_id: p.id }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error((data && typeof data.error === "string" && data.error) || t("publishError"));
        return;
      }
      if (data?.status === "published") {
        toast.success(t("publishSuccess"));
      } else {
        toast.error(t("publishError"));
      }
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("publishError"));
    } finally {
      setPublishingIds((prev) => {
        const next = new Set(prev);
        next.delete(p.id);
        return next;
      });
    }
  }

  async function remove(p: SocialPostCard) {
    if (!window.confirm(t("deleteConfirm"))) return;
    const { data, error } = await supabase.from("social_posts").delete().eq("id", p.id).select("id");
    if (error || !data || data.length === 0) {
      toast.error(error?.message || t("deleteError"));
      return;
    }
    if (p.media_path) void deleteAccountMedia("ad-media", p.media_path).catch(() => {});
    for (const r of sanitizeDesignSession(p.design_session)?.references ?? []) {
      void deleteAccountMedia("ad-media", r.path).catch(() => {});
    }
    onChanged();
  }

  function edit(p: SocialPostCard) {
    onEdit({
      id: p.id,
      product_id: p.product_id ?? "",
      prompt: p.prompt ?? "",
      body: p.body,
      media_path: p.media_path,
      media_kind: p.media_kind,
      publish_to_facebook: p.publish_to_facebook,
      publish_to_instagram: p.publish_to_instagram,
      scheduled_at: p.scheduled_at,
      imageFile: null,
      imagePreviewUrl: p.image_url,
      design_session: sanitizeDesignSession(p.design_session),
      whatsapp_number: p.whatsapp_number,
      ref_code: p.ref_code,
    });
  }

  return (
    <div>
      <h2 className="mb-3 text-lg font-semibold tracking-tight text-foreground">{t("title")}</h2>
      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : posts.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {posts.map((p) => (
            <div key={p.id} className="overflow-hidden rounded-xl border border-border bg-card">
              {p.image_url ? (
                p.media_kind === "video" ? (
                  <video
                    src={p.image_url}
                    className="h-36 w-full object-cover"
                    muted
                    loop
                    playsInline
                    onMouseEnter={(e) => void e.currentTarget.play()}
                    onMouseLeave={(e) => e.currentTarget.pause()}
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.image_url} alt="" className="h-36 w-full object-cover" />
                )
              ) : (
                <div className="flex h-36 w-full items-center justify-center bg-muted text-muted-foreground">
                  <ImageOff className="h-6 w-6" />
                </div>
              )}
              <div className="space-y-1 p-3">
                <div className="flex flex-wrap items-center gap-1">
                  {p.status === "published" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-green-500/10 px-2 py-0.5 text-[11px] font-medium text-green-600 dark:text-green-400">
                      <CheckCircle2 className="h-3 w-3" />
                      {t("statusPublished")}
                    </span>
                  ) : p.status === "failed" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-500">
                      <AlertCircle className="h-3 w-3" />
                      {t("statusFailed")}
                    </span>
                  ) : (
                    <span className="inline-block rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                      {p.scheduled_at ? t("statusScheduled") : t("statusDraft")}
                    </span>
                  )}
                </div>
                {p.publish_to_facebook && p.facebook_publish_error ? (
                  <p className="truncate text-[11px] text-red-500">
                    Facebook: {p.facebook_publish_error}
                  </p>
                ) : null}
                {p.publish_to_instagram && p.instagram_publish_error ? (
                  <p className="truncate text-[11px] text-red-500">
                    Instagram: {p.instagram_publish_error}
                  </p>
                ) : null}
                <p className="line-clamp-2 text-sm text-foreground">{p.body}</p>
                {p.product_name ? (
                  <p className="truncate text-xs text-muted-foreground">{p.product_name}</p>
                ) : null}
                {canWrite ? (
                  <div className="flex items-center justify-end gap-1 pt-1">
                    {p.status === "published" && (p.facebook_post_id || p.instagram_post_id) ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setPromotePost(p)}
                        title={t("promoteHint")}
                        className="mr-auto text-primary"
                      >
                        <Megaphone className="h-4 w-4" />
                        {t("promote")}
                      </Button>
                    ) : null}
                    {p.status === "published" ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setInsightsPostId(p.id)}
                        title={t("viewPerformance")}
                      >
                        <BarChart3 className="h-4 w-4" />
                      </Button>
                    ) : null}
                    {(p.publish_to_facebook || p.publish_to_instagram) && p.status !== "published" ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => void publish(p)}
                        disabled={publishingIds.has(p.id)}
                        title={p.status === "failed" ? t("publishRetry") : t("publishNow")}
                      >
                        {publishingIds.has(p.id) ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Send className="h-4 w-4" />
                        )}
                      </Button>
                    ) : null}
                    <Button variant="ghost" size="icon-sm" onClick={() => edit(p)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => void remove(p)}
                      className="text-red-400 hover:bg-red-500/10 hover:text-red-300"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
      <PostInsightsDialog postId={insightsPostId} onClose={() => setInsightsPostId(null)} />
      {promotePost ? (
        <PromotePostDialog key={promotePost.id} post={promotePost} onClose={() => setPromotePost(null)} />
      ) : null}
    </div>
  );
}
