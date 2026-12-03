"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, Plus, X } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface MultiSelectOption {
  value: string;
  label: string;
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** How many chosen items the closed combo shows before "+N". */
const SHOWN_CHIPS = 2;

/**
 * Combo with checkboxes: search box, "Todos", and the closed field shows the
 * first chosen items as chips plus "+N". `onCreate` adds a value that is not
 * in the list (typed in the search box).
 */
export function MultiSelect({
  options,
  selected,
  onChange,
  placeholder,
  searchPlaceholder,
  allLabel,
  moreLabel,
  emptyLabel,
  createLabel,
  onCreate,
  ariaLabel,
}: {
  options: MultiSelectOption[];
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  placeholder: string;
  searchPlaceholder: string;
  allLabel: string;
  /** e.g. (n) => `+${n} más` */
  moreLabel: (n: number) => string;
  emptyLabel: string;
  createLabel?: (text: string) => string;
  onCreate?: (text: string) => void;
  ariaLabel: string;
}) {
  const [query, setQuery] = useState("");
  const q = fold(query.trim());
  const filtered = useMemo(() => (q ? options.filter((o) => fold(o.label).includes(q)) : options), [options, q]);
  const chosen = options.filter((o) => selected.has(o.value));
  const allFilteredOn = filtered.length > 0 && filtered.every((o) => selected.has(o.value));
  const canCreate = !!onCreate && q.length >= 2 && !options.some((o) => fold(o.label) === q);

  function toggle(value: string) {
    const next = new Set(selected);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    onChange(next);
  }

  // "Todos" acts on what the search shows (all of them with no search).
  function toggleAll() {
    const next = new Set(selected);
    for (const o of filtered) {
      if (allFilteredOn) next.delete(o.value);
      else next.add(o.value);
    }
    onChange(next);
  }

  function create() {
    if (!canCreate) return;
    onCreate!(query.trim().toLowerCase());
    setQuery("");
  }

  return (
    <Popover onOpenChange={(open) => !open && setQuery("")}>
      <PopoverTrigger
        aria-label={ariaLabel}
        className="flex min-h-9 w-full items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-left text-sm hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {chosen.length === 0 ? (
            <span className="text-muted-foreground">{placeholder}</span>
          ) : (
            <>
              {chosen.slice(0, SHOWN_CHIPS).map((o) => (
                <span
                  key={o.value}
                  className="inline-flex max-w-40 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"
                >
                  <span className="truncate">{o.label}</span>
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label={`${o.label} ×`}
                    onClick={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      toggle(o.value);
                    }}
                    className="rounded-full hover:bg-primary/20"
                  >
                    <X className="size-3" />
                  </span>
                </span>
              ))}
              {chosen.length > SHOWN_CHIPS && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  {moreLabel(chosen.length - SHOWN_CHIPS)}
                </span>
              )}
            </>
          )}
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--anchor-width) min-w-64 gap-1.5 p-1.5">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              create();
            }
          }}
          placeholder={searchPlaceholder}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-sm outline-none focus:border-primary"
        />
        <div className="max-h-64 overflow-y-auto scrollbar-thin">
          {filtered.length > 0 && (
            <Row checked={allFilteredOn} onClick={toggleAll} label={allLabel} strong />
          )}
          {filtered.map((o) => (
            <Row key={o.value} checked={selected.has(o.value)} onClick={() => toggle(o.value)} label={o.label} />
          ))}
          {canCreate && (
            <button
              type="button"
              onClick={create}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-primary hover:bg-muted"
            >
              <Plus className="size-4" /> {createLabel?.(query.trim())}
            </button>
          )}
          {filtered.length === 0 && !canCreate && <p className="px-2 py-3 text-center text-xs text-muted-foreground">{emptyLabel}</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Row({ checked, onClick, label, strong }: { checked: boolean; onClick: () => void; label: string; strong?: boolean }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onClick}
      className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted", strong && "font-medium")}
    >
      <span
        className={cn(
          "flex size-4 shrink-0 items-center justify-center rounded border",
          checked ? "border-primary bg-primary text-primary-foreground" : "border-border",
        )}
      >
        {checked && <Check className="size-3" />}
      </span>
      <span className="truncate">{label}</span>
    </button>
  );
}
