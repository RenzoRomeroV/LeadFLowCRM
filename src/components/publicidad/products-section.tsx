"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Package, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useCan } from "@/hooks/use-can";
import { triggerPriceScan } from "@/lib/prices/ui-helpers";
import { CURRENCIES, formatCurrencyPrecise } from "@/lib/currency";
import { validateProduct } from "@/lib/products/validate-product";
import {
  MEDIA_MAX_BYTES_BY_KIND,
  uploadAccountMedia,
  deleteAccountMedia,
} from "@/lib/storage/upload-media";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SettingsPanelHead } from "@/components/settings/settings-panel-head";

export interface Product {
  id: string;
  name: string;
  sku: string | null;
  description: string | null;
  price: number | null;
  currency: string;
  active: boolean;
  image_path: string | null;
}

interface DraftState {
  id?: string;
  name: string;
  sku: string;
  description: string;
  price: string;
  currency: string;
  active: boolean;
  image_path: string | null;
  imageFile: File | null;
  removeImage: boolean;
}

function emptyDraft(defaultCurrency: string): DraftState {
  return {
    name: "",
    sku: "",
    description: "",
    price: "",
    currency: defaultCurrency,
    active: true,
    image_path: null,
    imageFile: null,
    removeImage: false,
  };
}

// This component owns its own data — it's used from the "Productos" tab
// in Agentes de IA, and read (list only, via a fresh fetch) from the
// Publicidad wizard's product picker, two independent call sites with no
// shared parent state to prop-drill through.
export function ProductsSection() {
  const t = useTranslations("Publicidad.products");
  const supabase = createClient();
  const { accountId, defaultCurrency, canManageMembers } = useAuth();
  const canWrite = useCan("send-messages");
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [saving, setSaving] = useState(false);

  const loadProducts = useCallback(async () => {
    if (!accountId) return;
    setLoading(true);
    const { data } = await supabase
      .from("products")
      .select("id, name, sku, description, price, currency, active, image_path")
      .eq("account_id", accountId)
      .order("created_at", { ascending: false });
    setProducts((data as Product[]) ?? []);
    setLoading(false);
  }, [supabase, accountId]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const onChanged = loadProducts;

  const openCreate = () => setDraft(emptyDraft(defaultCurrency));
  const openEdit = (p: Product) =>
    setDraft({
      id: p.id,
      name: p.name,
      sku: p.sku ?? "",
      description: p.description ?? "",
      price: p.price != null ? String(p.price) : "",
      currency: p.currency,
      active: p.active,
      image_path: p.image_path,
      imageFile: null,
      removeImage: false,
    });

  function imageUrl(path: string) {
    return supabase.storage.from("ad-media").getPublicUrl(path).data.publicUrl;
  }

  async function save() {
    if (!draft || !accountId) return;
    const price = draft.price.trim() === "" ? null : Number(draft.price);
    const validation = validateProduct({ name: draft.name, price, currency: draft.currency });
    if (!validation.valid) {
      toast.error(t(validation.error));
      return;
    }
    if (draft.imageFile && draft.imageFile.size > MEDIA_MAX_BYTES_BY_KIND.image) {
      toast.error(t("imageTooLarge"));
      return;
    }

    setSaving(true);
    try {
      let imagePath: string | null = draft.removeImage ? null : draft.image_path;
      if (draft.imageFile) {
        const uploaded = await uploadAccountMedia("ad-media", draft.imageFile);
        imagePath = uploaded.path;
      }

      const row = {
        account_id: accountId,
        name: draft.name.trim(),
        sku: draft.sku.trim() || null,
        description: draft.description.trim() || null,
        price,
        currency: draft.currency,
        active: draft.active,
        image_path: imagePath,
      };

      const { data, error } = draft.id
        ? await supabase.from("products").update(row).eq("id", draft.id).select("id")
        : await supabase.from("products").insert(row).select("id");

      // PostgREST returns no error when RLS silently filters a write to
      // zero rows (e.g. a viewer whose button shouldn't even be visible,
      // or a row that no longer exists) — an empty `data` is the only
      // signal that nothing actually happened.
      if (error || !data || data.length === 0) {
        toast.error(error?.message || t("saveError"));
        return;
      }
      // Clean up the old image only after the row write is confirmed —
      // never delete storage the DB row might still be pointing at.
      if ((draft.removeImage || draft.imageFile) && draft.image_path && draft.image_path !== imagePath) {
        void deleteAccountMedia("ad-media", draft.image_path).catch(() => {});
      }
      toast.success(draft.id ? t("updated") : t("created"));
      if (canManageMembers) triggerPriceScan();
      setDraft(null);
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("saveError"));
    } finally {
      setSaving(false);
    }
  }

  const remove = useCallback(
    async (p: Product) => {
      if (!window.confirm(t("deleteConfirm"))) return;
      const { data, error } = await supabase.from("products").delete().eq("id", p.id).select("id");
      if (error || !data || data.length === 0) {
        toast.error(error?.message || t("deleteError"));
        return;
      }
      if (p.image_path) void deleteAccountMedia("ad-media", p.image_path).catch(() => {});
      if (canManageMembers) triggerPriceScan();
      onChanged();
    },
    [supabase, onChanged, t, canManageMembers],
  );

  return (
    <div>
      <SettingsPanelHead
        title={t("title")}
        description={t("description")}
        action={
          canWrite ? (
            <Button onClick={openCreate}>
              <Plus className="mr-1 h-4 w-4" />
              {t("new")}
            </Button>
          ) : undefined
        }
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : products.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {products.map((p) => (
            <li
              key={p.id}
              className="flex items-center gap-3 rounded-lg border border-border bg-card p-3"
            >
              {p.image_path ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={imageUrl(p.image_path)}
                  alt=""
                  className="h-10 w-10 shrink-0 rounded-md object-cover"
                />
              ) : (
                <Package className="h-4 w-4 shrink-0 text-muted-foreground" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{p.name}</p>
                {p.price != null ? (
                  <p className="truncate text-xs text-muted-foreground">
                    {formatCurrencyPrecise(p.price, p.currency)}
                  </p>
                ) : null}
              </div>
              {canWrite ? (
                <div className="flex shrink-0 gap-1">
                  <Button variant="ghost" size="icon-sm" onClick={() => openEdit(p)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => remove(p)}
                    className="text-red-400 hover:bg-red-500/10 hover:text-red-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{draft?.id ? t("edit") : t("new")}</DialogTitle>
          </DialogHeader>
          {draft && (
            <div className="max-h-[70vh] space-y-3 overflow-y-auto">
              <div>
                <Label className="mb-1 block text-xs text-muted-foreground">{t("nameLabel")}</Label>
                <Input
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder={t("namePlaceholder")}
                />
              </div>
              <div>
                <Label className="mb-1 block text-xs text-muted-foreground">{t("skuLabel")}</Label>
                <Input value={draft.sku} onChange={(e) => setDraft({ ...draft, sku: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1 block text-xs text-muted-foreground">
                  {t("descriptionLabel")}
                </Label>
                <Textarea
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  className="min-h-20"
                />
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <Label className="mb-1 block text-xs text-muted-foreground">{t("priceLabel")}</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={draft.price}
                    onChange={(e) => setDraft({ ...draft, price: e.target.value })}
                  />
                </div>
                <div className="flex-1">
                  <Label className="mb-1 block text-xs text-muted-foreground">
                    {t("currencyLabel")}
                  </Label>
                  <select
                    value={draft.currency}
                    onChange={(e) => setDraft({ ...draft, currency: e.target.value })}
                    className="h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} — {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <Label className="text-sm text-foreground">{t("activeLabel")}</Label>
                <Switch
                  checked={draft.active}
                  onCheckedChange={(checked) => setDraft({ ...draft, active: checked })}
                />
              </div>
              <div>
                <Label className="mb-1 block text-xs text-muted-foreground">{t("imageLabel")}</Label>
                {draft.image_path && !draft.removeImage && !draft.imageFile ? (
                  <div className="mb-2 flex items-center gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imageUrl(draft.image_path)}
                      alt={t("currentImage")}
                      className="h-14 w-14 rounded-md object-cover"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDraft({ ...draft, removeImage: true })}
                    >
                      {t("removeImage")}
                    </Button>
                  </div>
                ) : null}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      imageFile: e.target.files?.[0] ?? null,
                      removeImage: false,
                    })
                  }
                  className="block w-full text-sm text-muted-foreground"
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={saving}>
              {t("cancel")}
            </Button>
            <Button onClick={() => void save()} disabled={saving}>
              {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {t("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
