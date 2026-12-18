"use client";

import * as React from "react";
import { Bookmark, Check, Plus, X } from "lucide-react";
import {
  deleteToolPreset,
  loadToolPresets,
  saveToolPreset,
  type SavedToolPreset,
} from "@/lib/user/presets";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";

export interface BuiltinToolPreset<T> {
  id: string;
  label: string;
  values: T;
}

interface ToolPresetsBarProps<T> {
  toolId: string;
  builtin?: readonly BuiltinToolPreset<T>[];
  currentValues: T;
  onApply: (values: T) => void;
  disabled?: boolean;
  className?: string;
}

export function ToolPresetsBar<T>({
  toolId,
  builtin = [],
  currentValues,
  onApply,
  disabled = false,
  className,
}: ToolPresetsBarProps<T>) {
  const [saved, setSaved] = React.useState<SavedToolPreset<T>[]>([]);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [draftName, setDraftName] = React.useState("");

  React.useEffect(() => {
    setSaved(loadToolPresets<T>(toolId));
  }, [toolId]);

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    const label = draftName.trim();
    if (!label) return;
    const next = saveToolPreset<T>(toolId, label, currentValues);
    setSaved(next);
    setActiveId(next[0]?.id ?? null);
    setDraftName("");
    setAdding(false);
    toast.success("Preset saved", `"${label}" is saved on this device.`);
  };

  const handleDelete = (preset: SavedToolPreset<T>) => {
    const next = deleteToolPreset<T>(toolId, preset.id);
    setSaved(next);
    if (activeId === preset.id) setActiveId(null);
  };

  const applyPreset = (id: string, label: string, values: T) => {
    if (disabled) return;
    setActiveId(id);
    onApply(values);
    toast.info(`Applied "${label}" preset`);
  };

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2.5",
        className,
      )}
    >
      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
        <Bookmark className="size-3.5 text-brand-500" aria-hidden="true" />
        <span>Presets</span>
      </span>

      <div className="flex flex-wrap items-center gap-1.5">
        {builtin.map((preset) => {
          const isActive = activeId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              onClick={() => applyPreset(preset.id, preset.label, preset.values)}
              className={cn(
                "inline-flex h-7 items-center rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors disabled:opacity-45",
                isActive
                  ? "border-brand-500 bg-brand-500/12 text-brand-500"
                  : "border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-ink)] hover:border-[var(--surface-line-strong)]",
              )}
            >
              {preset.label}
            </button>
          );
        })}

        {saved.map((preset) => {
          const isActive = activeId === preset.id;
          return (
            <span
              key={preset.id}
              className={cn(
                "inline-flex h-7 items-center overflow-hidden rounded-lg border text-[11.5px] font-medium transition-colors",
                isActive
                  ? "border-brand-500 bg-brand-500/12 text-brand-500"
                  : "border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-ink)]",
              )}
            >
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyPreset(preset.id, preset.label, preset.values)}
                className="inline-flex h-full items-center px-2.5 hover:bg-[var(--surface-card)] disabled:opacity-45"
              >
                {preset.label}
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleDelete(preset)}
                aria-label={`Delete preset ${preset.label}`}
                className="inline-flex h-full items-center border-l border-[var(--surface-line)] px-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-brand-500"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </span>
          );
        })}

        {adding ? (
          <form onSubmit={handleSave} className="inline-flex items-center gap-1">
            <input
              type="text"
              autoFocus
              maxLength={40}
              value={draftName}
              onChange={(event) => setDraftName(event.target.value)}
              placeholder="Preset name…"
              className="h-7 w-32 rounded-lg border border-brand-500/50 bg-[var(--surface-card-2)] px-2 text-xs text-[var(--text-ink)] outline-none"
            />
            <button
              type="submit"
              disabled={!draftName.trim()}
              aria-label="Confirm save preset"
              className="inline-flex size-7 items-center justify-center rounded-lg bg-brand-500 text-white hover:bg-brand-600 disabled:opacity-40"
            >
              <Check className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                setAdding(false);
                setDraftName("");
              }}
              aria-label="Cancel saving preset"
              className="inline-flex size-7 items-center justify-center rounded-lg border border-[var(--surface-line)] text-[var(--text-muted)] hover:text-[var(--text-ink)]"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </form>
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setAdding(true)}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-dashed border-[var(--surface-line-strong)] px-2.5 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:border-brand-500 hover:text-brand-500 disabled:opacity-45"
          >
            <Plus className="size-3" aria-hidden="true" />
            <span>Save preset</span>
          </button>
        )}
      </div>
    </div>
  );
}
