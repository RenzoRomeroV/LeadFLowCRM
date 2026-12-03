"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BarChart } from "@/components/tremor/bar-chart";

// `null` = Meta didn't report this metric (deprecated/renamed name,
// missing permission, or that one metric call failed) — distinct from
// an actually-reported value of 0.
interface FacebookInsights {
  /** Times shown on screen ("views"). */
  impressions: number | null;
  reach: number | null;
  reactions: number | null;
  comments: number | null;
  shares: number | null;
}

interface InstagramInsights {
  reach: number | null;
  likes: number | null;
  comments: number | null;
  saved: number | null;
}

/** "—" for a metric Meta didn't report, never a bare 0 that could be
 *  mistaken for a real reported value. */
function formatMetric(value: number | null): string {
  return value == null ? "—" : String(value);
}

interface InsightsResponse {
  facebook: FacebookInsights | null;
  facebookError: string | null;
  instagram: InstagramInsights | null;
  instagramError: string | null;
}

interface PostInsightsDialogProps {
  /** The post to show performance for, or null when the dialog is closed. */
  postId: string | null;
  onClose: () => void;
}

/**
 * Live Graph API Insights for a published post (RQ2026-1001 Fase E) — a
 * bar chart comparing Facebook/Instagram reach + engagement, plus the
 * raw per-platform numbers. Fetched fresh every time it opens; nothing
 * is stored locally (see the design note in the Fase E plan: start
 * simple, a historical-trend view is a natural follow-up, not this).
 */
export function PostInsightsDialog({ postId, onClose }: PostInsightsDialogProps) {
  const t = useTranslations("Publicidad.insights");
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<InsightsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!postId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setData(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/publicidad/insights?post_id=${encodeURIComponent(postId)}`)
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error((json && typeof json.error === "string" && json.error) || t("loadError"));
        }
        if (!cancelled) setData(json as InsightsResponse);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t("loadError"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [postId, t]);

  // Only a platform whose insights actually came back gets a series —
  // a post that wasn't published to Instagram, or whose Instagram call
  // errored, must not draw an "Instagram: 0" bar next to Facebook's
  // real numbers (that reads as "zero engagement", not "no data").
  const chartCategories = [
    data?.facebook ? "Facebook" : null,
    data?.instagram ? "Instagram" : null,
  ].filter((c): c is string => c != null);

  const chartData =
    data && chartCategories.length > 0
      ? [
          {
            metric: t("metricReach"),
            ...(data.facebook ? { Facebook: data.facebook.reach ?? 0 } : {}),
            ...(data.instagram ? { Instagram: data.instagram.reach ?? 0 } : {}),
          },
          {
            metric: t("metricEngagement"),
            ...(data.facebook
              ? {
                  Facebook:
                    (data.facebook.reactions ?? 0) + (data.facebook.comments ?? 0) + (data.facebook.shares ?? 0),
                }
              : {}),
            ...(data.instagram
              ? {
                  Instagram:
                    (data.instagram.likes ?? 0) + (data.instagram.comments ?? 0) + (data.instagram.saved ?? 0),
                }
              : {}),
          },
        ]
      : [];

  // A just-published post's numbers haven't propagated yet — Meta's
  // Insights can lag behind the publish call by a few minutes. All-zero
  // values right after publishing look identical to "this post really
  // got no engagement", so flag the ambiguity rather than stay silent.
  const allZero =
    chartData.length > 0 && chartData.every((row) => chartCategories.every((c) => (row as Record<string, number | string>)[c] === 0));

  // Every metric "—": Meta reports nothing until the app has the insights
  // permissions (read_insights / instagram_manage_insights). Say so.
  const reported = [
    ...(data?.facebook ? Object.values(data.facebook) : []),
    ...(data?.instagram ? Object.values(data.instagram) : []),
  ];
  const nothingReported = reported.length > 0 && reported.every((v) => v == null);

  return (
    <Dialog open={postId != null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
        </DialogHeader>
        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <p className="py-6 text-center text-sm text-red-500">{error}</p>
        ) : data ? (
          <div className="space-y-4">
            {chartCategories.length > 0 ? (
              <>
                <BarChart
                  data={chartData}
                  index="metric"
                  categories={chartCategories}
                  colors={["blue", "pink"]}
                  className="min-h-[220px]"
                  valueFormatter={(v) => String(v)}
                />
                {allZero ? (
                  <p className="text-xs text-muted-foreground">{t("mayTakeTime")}</p>
                ) : null}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{t("noData")}</p>
            )}
            <div className="grid grid-cols-2 gap-3">
              {data.facebook ? (
                <div className="rounded-lg border border-border p-3 text-sm">
                  <p className="font-medium text-foreground">Facebook</p>
                  <p className="text-muted-foreground">
                    {t("views")}: {formatMetric(data.facebook.impressions)}
                  </p>
                  <p className="text-muted-foreground">
                    {t("reach")}: {formatMetric(data.facebook.reach)}
                  </p>
                  <p className="text-muted-foreground">
                    {t("reactions")}: {formatMetric(data.facebook.reactions)}
                  </p>
                  <p className="text-muted-foreground">
                    {t("comments")}: {formatMetric(data.facebook.comments)}
                  </p>
                  <p className="text-muted-foreground">
                    {t("shares")}: {formatMetric(data.facebook.shares)}
                  </p>
                </div>
              ) : data.facebookError ? (
                <p className="text-xs text-red-500">Facebook: {data.facebookError}</p>
              ) : null}
              {data.instagram ? (
                <div className="rounded-lg border border-border p-3 text-sm">
                  <p className="font-medium text-foreground">Instagram</p>
                  <p className="text-muted-foreground">
                    {t("reach")}: {formatMetric(data.instagram.reach)}
                  </p>
                  <p className="text-muted-foreground">
                    {t("likes")}: {formatMetric(data.instagram.likes)}
                  </p>
                  <p className="text-muted-foreground">
                    {t("comments")}: {formatMetric(data.instagram.comments)}
                  </p>
                  <p className="text-muted-foreground">
                    {t("saved")}: {formatMetric(data.instagram.saved)}
                  </p>
                </div>
              ) : data.instagramError ? (
                <p className="text-xs text-red-500">Instagram: {data.instagramError}</p>
              ) : null}
            </div>
            {nothingReported ? <p className="text-xs text-muted-foreground">{t("needsPermission")}</p> : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
