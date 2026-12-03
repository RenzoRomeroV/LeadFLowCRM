"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { BookOpen, X } from "lucide-react";

export type GuideTab = "search" | "whatsapp" | "calls" | "campaigns" | "results";

const storageKey = (tab: GuideTab) => `captador-guide-hidden:${tab}`;

/** Short "how it works" box at the top of each Captador tab; can be hidden. */
export function TabGuide({ tab }: { tab: GuideTab }) {
  const t = useTranslations("Prospeccion.guides");
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    try {
      setHidden(window.localStorage.getItem(storageKey(tab)) === "1");
    } catch {
      /* storage blocked: always show */
    }
  }, [tab]);

  function toggle(next: boolean) {
    setHidden(next);
    try {
      if (next) window.localStorage.setItem(storageKey(tab), "1");
      else window.localStorage.removeItem(storageKey(tab));
    } catch {
      /* ignore */
    }
  }

  if (hidden) {
    return (
      <button type="button" onClick={() => toggle(false)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
        <BookOpen className="size-3.5" aria-hidden /> {t("show")}
      </button>
    );
  }

  return (
    <div className="relative rounded-xl border border-primary/30 bg-primary/5 p-3 pr-9">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
        <BookOpen className="size-4 text-primary" aria-hidden /> {t("title")}
      </p>
      <ol className="mt-2 space-y-1 text-xs text-muted-foreground">
        {(["s1", "s2", "s3"] as const).map((s, i) => (
          <li key={s} className="flex gap-2">
            <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
              {i + 1}
            </span>
            <span>{t(`${tab}.${s}`)}</span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={() => toggle(true)}
        aria-label={t("hide")}
        className="absolute right-2 top-2 rounded p-1 text-muted-foreground hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
