"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Loader2, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MAX_COMBOS, estimatePages } from "@/lib/prospecting/combos";
import { RUBROS } from "@/lib/prospecting/rubros";
import { departments, districtsOf, provincesOf } from "@/lib/prospecting/ubigeo";
import { cn } from "@/lib/utils";
import { MultiSelect } from "./multi-select";
import { TabGuide } from "./tab-guide";
import { apiJson } from "./types";

interface Usage {
  pagesUsed: number;
  pagesCap: number;
  configured: boolean;
}

interface Job {
  id: string;
  status: "queued" | "running" | "done" | "capped" | "failed";
  total: number;
  done: number;
  found: number;
  whatsapp: number;
  calls: number;
  existingContacts: number;
  duplicates: number;
  error: string | null;
}

const POLL_MS = 3000;
const LAST_JOB_KEY = "captador-last-search";
const ACTIVE = ["queued", "running"];

export function SearchTab({ canSearch, onSearched }: { canSearch: boolean; onSearched: () => void }) {
  const t = useTranslations("Prospeccion.search");
  const [rubros, setRubros] = useState<Set<string>>(new Set());
  const [custom, setCustom] = useState<string[]>([]);
  const [department, setDepartment] = useState("Lima");
  const [province, setProvince] = useState("Lima");
  const [districts, setDistricts] = useState<Set<string>>(new Set());
  const [usage, setUsage] = useState<Usage | null>(null);
  const [starting, setStarting] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const pollsRef = useRef(0);
  // The parent passes a new function each render: keep the latest in a ref so
  // polling callbacks stay stable (no restart loop).
  const onSearchedRef = useRef(onSearched);
  useEffect(() => {
    onSearchedRef.current = onSearched;
  }, [onSearched]);

  const allRubros = useMemo(() => [...RUBROS, ...custom], [custom]);
  const provinceOptions = useMemo(() => provincesOf(department), [department]);
  const districtOptions = useMemo(() => districtsOf(department, province), [department, province]);

  const loadUsage = useCallback(async () => {
    try {
      setUsage(await apiJson<Usage>("/api/prospecting/usage"));
    } catch {
      setUsage(null);
    }
  }, []);

  const poll = useCallback(
    async (id: string) => {
      try {
        const next = await apiJson<Job>(`/api/prospecting/search/${id}`);
        setJob(next);
        pollsRef.current += 1;
        const finished = !ACTIVE.includes(next.status);
        // Refresh the lists every few polls while it runs, and at the end.
        if (finished || pollsRef.current % 4 === 0) onSearchedRef.current();
        if (finished) void loadUsage();
        return finished;
      } catch {
        return true;
      }
    },
    [loadUsage],
  );

  useEffect(() => {
    void loadUsage();
    try {
      const last = window.localStorage.getItem(LAST_JOB_KEY);
      if (last) void poll(last);
    } catch {
      /* storage blocked */
    }
  }, [loadUsage, poll]);

  // Follow a running job until it finishes.
  useEffect(() => {
    if (!job || !ACTIVE.includes(job.status)) return;
    const timer = window.setTimeout(() => void poll(job.id), POLL_MS);
    return () => window.clearTimeout(timer);
  }, [job, poll]);

  // A rubro typed in the combo's search box ("Agregar «…»").
  function addCustom(text: string) {
    const value = text.trim().toLowerCase();
    if (value.length < 2 || value.length > 60) return;
    if (!allRubros.includes(value)) setCustom((c) => [...c, value]);
    setRubros((r) => new Set(r).add(value));
  }

  const combos = Math.min(rubros.size * districts.size, MAX_COMBOS);
  const estimate = estimatePages(combos);
  const left = usage ? Math.max(0, usage.pagesCap - usage.pagesUsed) : 0;
  const overCap = combos > 0 && estimate.min > left;
  const running = !!job && ACTIVE.includes(job.status);
  // Why Buscar is grey, in words (the estimate box covers "over cap").
  const blockedReason =
    usage && usage.configured && left <= 0
      ? t("blocked.capReachedHint", { cap: usage.pagesCap })
      : !rubros.size
        ? t("blocked.noRubros")
        : !districts.size
          ? t("blocked.noDistricts")
          : null;

  async function start() {
    if (!combos || overCap || running) return;
    setStarting(true);
    try {
      const res = await apiJson<{ searchId: string }>("/api/prospecting/search", {
        method: "POST",
        body: { rubros: [...rubros], ubigeos: [...districts] },
      });
      pollsRef.current = 0;
      try {
        window.localStorage.setItem(LAST_JOB_KEY, res.searchId);
      } catch {
        /* ignore */
      }
      setJob({ id: res.searchId, status: "queued", total: combos, done: 0, found: 0, whatsapp: 0, calls: 0, existingContacts: 0, duplicates: 0, error: null });
    } catch (err) {
      const e = err as Error & { status?: number; data?: { pagesUsed?: number; pagesCap?: number; needed?: number } };
      if (e.status === 429) toast.error(t("overCap", { min: e.data?.needed ?? estimate.min, left }));
      else if (e.status === 501) toast.error(t("notConfigured"));
      else toast.error(t("error"));
    } finally {
      setStarting(false);
    }
  }

  const pct = job && job.total ? Math.round((job.done / job.total) * 100) : 0;

  return (
    <div className="space-y-4">
      <TabGuide tab="search" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-5 rounded-xl border border-border p-4">
          {/* Rubros */}
          <div>
            <Label className="mb-1 block text-xs text-muted-foreground">{t("rubrosLabel")}</Label>
            <MultiSelect
              ariaLabel={t("rubrosLabel")}
              options={allRubros.map((r) => ({ value: r, label: r }))}
              selected={rubros}
              onChange={setRubros}
              placeholder={t("combo.rubrosPlaceholder")}
              searchPlaceholder={t("combo.rubrosSearch")}
              allLabel={t("combo.all")}
              moreLabel={(n) => t("combo.more", { count: n })}
              emptyLabel={t("combo.empty")}
              createLabel={(text) => t("combo.create", { text })}
              onCreate={addCustom}
            />
          </div>

          {/* Zona: ubigeo */}
          <div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="mb-1 block text-xs text-muted-foreground">{t("department")}</Label>
                <select
                  value={department}
                  onChange={(e) => {
                    setDepartment(e.target.value);
                    setProvince(provincesOf(e.target.value)[0] ?? "");
                    setDistricts(new Set());
                  }}
                  className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
                >
                  {departments().map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="mb-1 block text-xs text-muted-foreground">{t("province")}</Label>
                <select
                  value={province}
                  onChange={(e) => {
                    setProvince(e.target.value);
                    setDistricts(new Set());
                  }}
                  className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
                >
                  {provinceOptions.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <Label className="mb-1 mt-3 block text-xs text-muted-foreground">{t("districts")}</Label>
            {districtOptions.length ? (
              <MultiSelect
                ariaLabel={t("districts")}
                options={districtOptions.map((d) => ({ value: d.code, label: d.name }))}
                selected={districts}
                onChange={setDistricts}
                placeholder={t("combo.districtsPlaceholder")}
                searchPlaceholder={t("combo.districtsSearch")}
                allLabel={t("allDistricts", { count: districtOptions.length })}
                moreLabel={(n) => t("combo.more", { count: n })}
                emptyLabel={t("combo.empty")}
              />
            ) : (
              <p className="text-xs text-muted-foreground">{t("chooseProvince")}</p>
            )}
          </div>

          {/* Estimado */}
          {combos > 0 && (
            <div className={cn("rounded-lg p-3 text-xs", overCap ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}>
              <p className="font-medium text-foreground">
                {t("estimate", { combos, rubros: rubros.size, districts: districts.size, min: estimate.min, max: estimate.max })}
              </p>
              {rubros.size * districts.size > MAX_COMBOS && <p className="mt-1">{t("tooMany", { max: MAX_COMBOS })}</p>}
              {usage && (
                <p className="mt-1">
                  {overCap && left > 0 ? t("overCap", { min: estimate.min, left }) : !overCap ? t("remaining", { left, cap: usage.pagesCap }) : null}
                </p>
              )}
              {!overCap && estimate.max > left && <p className="mt-1">{t("maxWarning")}</p>}
            </div>
          )}

          <Button
            type="button"
            onClick={() => void start()}
            disabled={!canSearch || starting || running || !combos || overCap || usage?.configured === false}
          >
            {starting || running ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Search className="mr-2 size-4" />}
            {running ? t("searching") : t("submit")}
          </Button>
          {!running && blockedReason && <p className="-mt-3 text-xs text-muted-foreground">{blockedReason}</p>}
        </div>

        <div className="space-y-3">
          {job && (
            <div className="space-y-2 rounded-xl border border-border p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-foreground">{t("progressTitle")}</p>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-medium",
                    job.status === "done" ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : job.status === "running" || job.status === "queued" ? "bg-primary/10 text-primary" : "bg-amber-500/10 text-amber-600",
                  )}
                >
                  {t(`statuses.${job.status}`)}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
              </div>
              <p className="text-xs text-muted-foreground">{t("progress", { done: job.done, total: job.total, found: job.found })}</p>
              <p className="text-xs text-muted-foreground">
                {t("doneSummary", { whatsapp: job.whatsapp, calls: job.calls, existing: job.existingContacts, duplicates: job.duplicates })}
              </p>
              {running && <p className="text-[11px] text-muted-foreground">{t("progressHint")}</p>}
              {job.error && <p className="text-xs text-destructive">{job.error}</p>}
              {!running && (
                <button
                  type="button"
                  onClick={() => {
                    setJob(null);
                    try {
                      window.localStorage.removeItem(LAST_JOB_KEY);
                    } catch {
                      /* ignore */
                    }
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" /> OK
                </button>
              )}
            </div>
          )}
          <div className="space-y-2 rounded-xl border border-border p-4">
            {usage?.configured === false ? (
              <p className="text-sm text-destructive">{t("notConfigured")}</p>
            ) : (
              <>
                <p className="text-sm text-foreground">{t("usage", { used: usage?.pagesUsed ?? 0, cap: usage?.pagesCap ?? 0 })}</p>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn("h-full rounded-full", usage && usage.pagesUsed / Math.max(1, usage.pagesCap) >= 0.9 ? "bg-destructive" : "bg-primary")}
                    style={{ width: `${usage ? Math.min(100, Math.round((usage.pagesUsed / Math.max(1, usage.pagesCap)) * 100)) : 0}%` }}
                  />
                </div>
                <p className="text-xs text-muted-foreground">{t("usageHint")}</p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
