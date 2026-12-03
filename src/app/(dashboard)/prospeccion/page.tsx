"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Target } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SearchTab } from "@/components/prospeccion/search-tab";
import { WhatsappTab } from "@/components/prospeccion/whatsapp-tab";
import { CallsTab } from "@/components/prospeccion/calls-tab";
import { CampaignsTab } from "@/components/prospeccion/campaigns-tab";
import { ResultsTab } from "@/components/prospeccion/results-tab";
import { PROSPECT_COLUMNS, type ProspectRow, type TemplateRow } from "@/components/prospeccion/types";

type TabKey = "search" | "whatsapp" | "calls" | "campaigns" | "results";

const FETCH_PAGE = 1000;
const MAX_PROSPECTS = 20000;

/**
 * Captador de Clientes (prospección automática): Google Maps search →
 * WhatsApp list (mobiles) and call list (landlines) → drip campaigns →
 * results. Only for the Solmit account (same mark as Leads Web).
 * Spec: docs/superpowers/specs/2026-12-02-prospeccion-automatica-design.md
 */
export default function ProspeccionPage() {
  const t = useTranslations("Prospeccion");
  const supabase = createClient();
  const { accountId, account, accountRole } = useAuth();
  const [tab, setTab] = useState<TabKey>("search");
  const [prospects, setProspects] = useState<ProspectRow[]>([]);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [loading, setLoading] = useState(true);

  const enabled = !!account?.leads_web_user_id;
  const isAdmin = accountRole === "owner" || accountRole === "admin";
  const canAct = isAdmin || accountRole === "agent";

  // Paged: the API returns at most 1000 rows per request, and one search can
  // bring thousands of businesses.
  const loadProspects = useCallback(async () => {
    if (!accountId) return;
    const all: ProspectRow[] = [];
    for (let from = 0; from < MAX_PROSPECTS; from += FETCH_PAGE) {
      const { data, error } = await supabase
        .from("prospects")
        .select(PROSPECT_COLUMNS)
        .eq("account_id", accountId)
        .order("created_at", { ascending: false })
        .range(from, from + FETCH_PAGE - 1);
      if (error || !data) break;
      all.push(...(data as ProspectRow[]));
      if (data.length < FETCH_PAGE) break;
    }
    setProspects(all);
    setLoading(false);
  }, [supabase, accountId]);

  const loadTemplates = useCallback(async () => {
    if (!accountId) return;
    const { data } = await supabase
      .from("message_templates")
      .select("name, language, status, category, body_text, buttons")
      .eq("account_id", accountId)
      .eq("status", "APPROVED");
    setTemplates((data as TemplateRow[]) ?? []);
  }, [supabase, accountId]);

  useEffect(() => {
    if (!enabled) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadProspects();
    void loadTemplates();
  }, [enabled, loadProspects, loadTemplates]);

  if (!enabled) {
    return <p className="text-sm text-muted-foreground">{t("notAvailable")}</p>;
  }

  const marketingTemplates = templates.filter((tpl) => tpl.category?.toUpperCase() === "MARKETING");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
          <Target className="size-6 text-primary" aria-hidden />
          {t("pageTitle")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("pageDesc")}</p>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="search">{t("tabs.search")}</TabsTrigger>
          <TabsTrigger value="whatsapp">{t("tabs.whatsapp")}</TabsTrigger>
          <TabsTrigger value="calls">{t("tabs.calls")}</TabsTrigger>
          <TabsTrigger value="campaigns">{t("tabs.campaigns")}</TabsTrigger>
          <TabsTrigger value="results">{t("tabs.results")}</TabsTrigger>
        </TabsList>

        <TabsContent value="search" className="mt-4">
          <SearchTab canSearch={isAdmin} onSearched={() => void loadProspects()} />
        </TabsContent>
        <TabsContent value="whatsapp" className="mt-4">
          <WhatsappTab
            prospects={prospects.filter((p) => p.route === "whatsapp")}
            templates={marketingTemplates}
            loading={loading}
            canAct={canAct}
            onChanged={() => void loadProspects()}
          />
        </TabsContent>
        <TabsContent value="calls" className="mt-4">
          <CallsTab
            prospects={prospects.filter((p) => p.route === "calls")}
            loading={loading}
            canAct={canAct}
            onChanged={() => void loadProspects()}
          />
        </TabsContent>
        <TabsContent value="campaigns" className="mt-4">
          <CampaignsTab
            templates={marketingTemplates}
            prospects={prospects}
            isAdmin={isAdmin}
            onChanged={() => void loadProspects()}
          />
        </TabsContent>
        <TabsContent value="results" className="mt-4">
          <ResultsTab prospects={prospects} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
