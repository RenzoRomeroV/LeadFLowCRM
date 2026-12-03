"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Search, UserSearch } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LeadList } from "@/components/leads-web/lead-list";
import { LeadChatThread } from "@/components/leads-web/lead-chat-thread";
import { LeadInfoPanel } from "@/components/leads-web/lead-info-panel";
import type { LandingLeadRow } from "@/components/leads-web/types";

export default function LeadsWebPage() {
  const t = useTranslations("LeadsWeb");

  const [leads, setLeads] = useState<LandingLeadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [selected, setSelected] = useState<LandingLeadRow | null>(null);
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (projectFilter !== "all") params.set("project", projectFilter);
      if (search.trim()) params.set("q", search.trim());
      const res = await fetch(`/api/leads-web?${params.toString()}`);
      if (res.status === 403) {
        setForbidden(true);
        setLeads([]);
        return;
      }
      if (!res.ok) {
        setLeads([]);
        toast.error(t("loadError"));
        return;
      }
      const data = (await res.json()) as { leads: LandingLeadRow[] };
      setLeads(data.leads ?? []);
    } catch {
      toast.error(t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [projectFilter, search, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const projects = useMemo(
    () => Array.from(new Set(leads.map((l) => l.project))).sort(),
    [leads],
  );

  if (forbidden) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-24 text-center">
        <UserSearch className="size-8 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">{t("forbidden")}</p>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-8rem)] flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t("pageTitle")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("pageDesc")}</p>
      </div>

      <div className="grid flex-1 grid-cols-1 gap-4 overflow-hidden rounded-lg border border-border lg:grid-cols-[320px_1fr_320px]">
        <div className="flex flex-col border-border lg:border-r">
          <div className="space-y-2 border-b border-border p-3">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("searchPlaceholder")}
                className="pl-8"
              />
            </div>
            <Select value={projectFilter} onValueChange={(v) => v && setProjectFilter(v)}>
              <SelectTrigger className="w-full bg-muted border-border text-foreground">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("allProjects")}</SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {loading ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {t("loading")}
            </p>
          ) : (
            <LeadList leads={leads} selectedId={selected?.id ?? null} onSelect={setSelected} />
          )}
        </div>

        <div className="hidden border-border lg:flex lg:border-r">
          {selected ? (
            <LeadChatThread lead={selected} />
          ) : (
            <div className="flex flex-1 items-center justify-center">
              <p className="text-sm text-muted-foreground">{t("selectAPrompt")}</p>
            </div>
          )}
        </div>

        <div className="hidden lg:block">
          {selected ? <LeadInfoPanel lead={selected} /> : null}
        </div>
      </div>
    </div>
  );
}
