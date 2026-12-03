"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { BarChart3, Plus, Trophy } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useCan } from "@/hooks/use-can";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import type { Product } from "@/components/publicidad/products-section";
import {
  CreatePostWizard,
  emptyPostDraft,
  type PostDraftState,
} from "@/components/publicidad/create-post-wizard";
import { PostLibrary, type SocialPostCard } from "@/components/publicidad/post-library";
import { AdPerformanceView } from "@/components/publicidad/ad-performance-view";
import { RankingView } from "@/components/publicidad/ranking-view";

interface RawSocialPost {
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
  design_session: unknown;
  whatsapp_number: string | null;
  ref_code: string | null;
}

export default function PublicidadPage() {
  const t = useTranslations("Publicidad");
  const supabase = createClient();
  const { accountId } = useAuth();
  const canWrite = useCan("send-messages");

  const [products, setProducts] = useState<Product[]>([]);
  const [rawPosts, setRawPosts] = useState<RawSocialPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(true);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editing, setEditing] = useState<PostDraftState | null>(null);
  const [tab, setTab] = useState<"posts" | "performance" | "ranking">("posts");

  const loadProducts = useCallback(async () => {
    if (!accountId) return;
    const { data } = await supabase
      .from("products")
      .select("id, name, sku, description, price, currency, active, image_path")
      .eq("account_id", accountId)
      .order("created_at", { ascending: false });
    setProducts((data as Product[]) ?? []);
  }, [supabase, accountId]);

  // Deliberately does NOT depend on `products` — see the equivalent note
  // in the pre-wizard version of this page: joining product names onto
  // each row happens in `posts` (useMemo) below, never inside the loader
  // itself, so this callback's identity stays stable across a products
  // refresh.
  const loadPosts = useCallback(async () => {
    if (!accountId) return;
    setPostsLoading(true);
    const { data } = await supabase
      .from("social_posts")
      .select(
        "id, product_id, prompt, body, media_path, media_kind, publish_to_facebook, publish_to_instagram, scheduled_at, status, facebook_post_id, facebook_publish_error, instagram_post_id, instagram_publish_error, design_session, whatsapp_number, ref_code",
      )
      .eq("account_id", accountId)
      .order("created_at", { ascending: false });
    setRawPosts((data as RawSocialPost[]) ?? []);
    setPostsLoading(false);
  }, [supabase, accountId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadPosts();
  }, [loadPosts]);

  const posts: SocialPostCard[] = useMemo(
    () =>
      rawPosts.map((row) => ({
        ...row,
        product_name: products.find((p) => p.id === row.product_id)?.name ?? null,
        image_url: row.media_path
          ? supabase.storage.from("ad-media").getPublicUrl(row.media_path).data.publicUrl
          : null,
      })),
    [rawPosts, products, supabase],
  );

  function openCreate() {
    setEditing(emptyPostDraft());
    setWizardOpen(true);
  }

  function openEdit(draft: PostDraftState) {
    setEditing(draft);
    setWizardOpen(true);
  }

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("pageTitle")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("pageDesc")}</p>
        </div>
        {canWrite && tab === "posts" ? (
          <Button onClick={openCreate}>
            <Plus className="mr-1 h-4 w-4" />
            {t("library.createButton")}
          </Button>
        ) : null}
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as "posts" | "performance" | "ranking")}>
        <TabsList>
          <TabsTrigger value="posts">{t("tabs.posts")}</TabsTrigger>
          <TabsTrigger value="performance">
            <BarChart3 className="mr-1.5 h-4 w-4" />
            {t("tabs.performance")}
          </TabsTrigger>
          <TabsTrigger value="ranking">
            <Trophy className="mr-1.5 h-4 w-4" />
            {t("tabs.ranking")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="posts" className="mt-4">
          <PostLibrary
            posts={posts}
            loading={postsLoading}
            onEdit={openEdit}
            onChanged={() => void loadPosts()}
          />
        </TabsContent>

        <TabsContent value="performance" className="mt-4">
          <AdPerformanceView />
        </TabsContent>

        <TabsContent value="ranking" className="mt-4">
          <RankingView />
        </TabsContent>
      </Tabs>

      <CreatePostWizard
        open={wizardOpen}
        editing={editing}
        onClose={() => setWizardOpen(false)}
        onSaved={() => void loadPosts()}
      />
    </div>
  );
}
