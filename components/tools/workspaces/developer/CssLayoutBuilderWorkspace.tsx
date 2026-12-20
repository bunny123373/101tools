"use client";

import * as React from "react";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { escapeHtml } from "@/lib/tools/engines/website-builder";
import { cn } from "@/lib/utils/cn";

type LayoutMode = "grid" | "flex";
type CodeTab = "css" | "tailwind";

interface LayoutItem {
  id: string;
  label: string;
  colSpan: number;
  rowSpan: number;
  grow: number;
  order: number;
}

const SWATCH_COLORS = [
  "#ef4444",
  "#f97316",
  "#f59e0b",
  "#10b981",
  "#0ea5e9",
  "#6366f1",
  "#ec4899",
  "#14b8a6",
];

function makeItem(index: number, label?: string, colSpan = 1, rowSpan = 1, grow = 0): LayoutItem {
  return {
    id: `item-${index}-${Math.random().toString(36).slice(2, 6)}`,
    label: label ?? `Box ${index}`,
    colSpan,
    rowSpan,
    grow,
    order: 0,
  };
}

interface GridPreset {
  id: string;
  name: string;
  cols: number;
  rows: number;
  gap: number;
  autoFit: boolean;
  items: LayoutItem[];
}

const GRID_PRESETS: GridPreset[] = [
  {
    id: "bento",
    name: "Bento Grid",
    cols: 4,
    rows: 2,
    gap: 16,
    autoFit: false,
    items: [
      makeItem(1, "Hero Card", 2, 2),
      makeItem(2, "Metric A", 1, 1),
      makeItem(3, "Metric B", 1, 1),
      makeItem(4, "Activity Feed", 2, 1),
    ],
  },
  {
    id: "dashboard",
    name: "Dashboard Sidebar",
    cols: 4,
    rows: 3,
    gap: 12,
    autoFit: false,
    items: [
      makeItem(1, "Sidebar", 1, 3),
      makeItem(2, "Top Header", 3, 1),
      makeItem(3, "Main Workspace", 2, 2),
      makeItem(4, "Inspector", 1, 2),
    ],
  },
  {
    id: "holy-grail",
    name: "Holy Grail",
    cols: 5,
    rows: 3,
    gap: 12,
    autoFit: false,
    items: [
      makeItem(1, "Header", 5, 1),
      makeItem(2, "Nav", 1, 1),
      makeItem(3, "Content", 3, 1),
      makeItem(4, "Aside", 1, 1),
      makeItem(5, "Footer", 5, 1),
    ],
  },
  {
    id: "cards-3",
    name: "3-Col Cards",
    cols: 3,
    rows: 2,
    gap: 16,
    autoFit: true,
    items: [
      makeItem(1, "Card 1"),
      makeItem(2, "Card 2"),
      makeItem(3, "Card 3"),
      makeItem(4, "Card 4"),
      makeItem(5, "Card 5"),
      makeItem(6, "Card 6"),
    ],
  },
];

export default function CssLayoutBuilderWorkspace() {
  const [mode, setMode] = React.useState<LayoutMode>("grid");
  const [cols, setCols] = React.useState(4);
  const [rows, setRows] = React.useState(2);
  const [gap, setGap] = React.useState(16);
  const [autoFit, setAutoFit] = React.useState(false);
  const [minColWidth, setMinColWidth] = React.useState(200);
  const [alignItems, setAlignItems] = React.useState("stretch");
  const [justifyContent, setJustifyContent] = React.useState("flex-start");
  const [flexDirection, setFlexDirection] = React.useState<"row" | "column" | "row-reverse">("row");
  const [flexWrap, setFlexWrap] = React.useState<"wrap" | "nowrap">("wrap");
  const [previewWidth, setPreviewWidth] = React.useState(100);
  const [codeTab, setCodeTab] = React.useState<CodeTab>("css");

  const [items, setItems] = React.useState<LayoutItem[]>(() => GRID_PRESETS[0]!.items);
  const [selectedId, setSelectedId] = React.useState<string | null>(GRID_PRESETS[0]!.items[0]?.id ?? null);

  const selected = React.useMemo(
    () => items.find((item) => item.id === selectedId) ?? items[0] ?? null,
    [items, selectedId],
  );

  const applyPreset = (preset: GridPreset) => {
    setMode("grid");
    setCols(preset.cols);
    setRows(preset.rows);
    setGap(preset.gap);
    setAutoFit(preset.autoFit);
    const fresh = preset.items.map((item, i) => makeItem(i + 1, item.label, item.colSpan, item.rowSpan, item.grow));
    setItems(fresh);
    setSelectedId(fresh[0]?.id ?? null);
  };

  const addItem = () => {
    const created = makeItem(items.length + 1);
    setItems((prev) => [...prev, created]);
    setSelectedId(created.id);
  };

  const updateSelected = (patch: Partial<LayoutItem>) => {
    if (!selected) return;
    setItems((prev) => prev.map((it) => (it.id === selected.id ? { ...it, ...patch } : it)));
  };

  const removeSelected = () => {
    if (!selected || items.length <= 1) return;
    const next = items.filter((it) => it.id !== selected.id);
    setItems(next);
    setSelectedId(next[0]?.id ?? null);
  };

  const cssCode = React.useMemo(() => {
    if (mode === "grid") {
      const templateCols = autoFit
        ? `repeat(auto-fit, minmax(${minColWidth}px, 1fr))`
        : `repeat(${cols}, minmax(0, 1fr))`;
      const itemRules = items
        .map((item, idx) => {
          const decls: string[] = [];
          if (!autoFit && item.colSpan > 1) decls.push(`grid-column: span ${item.colSpan};`);
          if (item.rowSpan > 1) decls.push(`grid-row: span ${item.rowSpan};`);
          if (decls.length === 0) return "";
          return `.item-${idx + 1} {\n  ${decls.join("\n  ")}\n}`;
        })
        .filter(Boolean)
        .join("\n\n");

      const htmlItems = items
        .map((item, idx) => `  <div class="item item-${idx + 1}">${escapeHtml(item.label)}</div>`)
        .join("\n");

      return `/* CSS */
.layout-container {
  display: grid;
  grid-template-columns: ${templateCols};${!autoFit ? `\n  grid-template-rows: repeat(${rows}, minmax(96px, auto));` : ""}
  gap: ${gap}px;
  align-items: ${alignItems};
}${itemRules ? `\n\n${itemRules}` : ""}

/* HTML */
<div class="layout-container">
${htmlItems}
</div>`;
    }

    const itemRules = items
      .map((item, idx) => {
        const decls: string[] = [];
        if (item.grow > 0) decls.push(`flex-grow: ${item.grow};`);
        if (item.order !== 0) decls.push(`order: ${item.order};`);
        if (decls.length === 0) return "";
        return `.item-${idx + 1} {\n  ${decls.join("\n  ")}\n}`;
      })
      .filter(Boolean)
      .join("\n\n");

    const htmlItems = items
      .map((item, idx) => `  <div class="item item-${idx + 1}">${escapeHtml(item.label)}</div>`)
      .join("\n");

    return `/* CSS */
.layout-container {
  display: flex;
  flex-direction: ${flexDirection};
  flex-wrap: ${flexWrap};
  justify-content: ${justifyContent};
  align-items: ${alignItems};
  gap: ${gap}px;
}${itemRules ? `\n\n${itemRules}` : ""}

/* HTML */
<div class="layout-container">
${htmlItems}
</div>`;
  }, [alignItems, autoFit, cols, flexDirection, flexWrap, gap, items, justifyContent, minColWidth, mode, rows]);

  const tailwindCode = React.useMemo(() => {
    const gapClass = `gap-[${gap}px]`;
    if (mode === "grid") {
      const colClass = autoFit
        ? `grid-cols-[repeat(auto-fit,minmax(${minColWidth}px,1fr))]`
        : `grid-cols-${cols}`;
      const children = items
        .map((item) => {
          const spans = [
            !autoFit && item.colSpan > 1 ? `col-span-${item.colSpan}` : "",
            item.rowSpan > 1 ? `row-span-${item.rowSpan}` : "",
          ]
            .filter(Boolean)
            .join(" ");
          return `  <div className="rounded-lg border p-4${spans ? ` ${spans}` : ""}">${escapeHtml(item.label)}</div>`;
        })
        .join("\n");
      return `<div className="grid ${colClass} ${gapClass} items-${alignItems}">\n${children}\n</div>`;
    }

    const dirClass =
      flexDirection === "column"
        ? "flex-col"
        : flexDirection === "row-reverse"
          ? "flex-row-reverse"
          : "flex-row";
    const justifyMap: Record<string, string> = {
      "flex-start": "justify-start",
      center: "justify-center",
      "flex-end": "justify-end",
      "space-between": "justify-between",
      "space-around": "justify-around",
      "space-evenly": "justify-evenly",
    };
    const children = items
      .map((item) => {
        const extra = [item.grow > 0 ? `grow-[${item.grow}]` : "", item.order !== 0 ? `order-[${item.order}]` : ""]
          .filter(Boolean)
          .join(" ");
        return `  <div className="rounded-lg border p-4${extra ? ` ${extra}` : ""}">${escapeHtml(item.label)}</div>`;
      })
      .join("\n");
    return `<div className="flex ${dirClass} ${flexWrap === "wrap" ? "flex-wrap" : "flex-nowrap"} ${justifyMap[justifyContent] ?? "justify-start"} items-${alignItems} ${gapClass}">\n${children}\n</div>`;
  }, [alignItems, autoFit, cols, flexDirection, flexWrap, gap, items, justifyContent, minColWidth, mode]);

  const standaloneHtml = React.useMemo(() => {
    const styleBody = cssCode.split("/* HTML */")[0]?.replace("/* CSS */", "").trim() ?? "";
    const htmlBody = cssCode.split("/* HTML */")[1]?.trim() ?? "";
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>CSS Layout Export</title>
<style>
  body { margin: 0; padding: 24px; font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; }
  .item { background: #ffffff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 16px; font-weight: 600; display: flex; align-items: center; justify-content: center; min-height: 88px; }
  ${styleBody}
</style>
</head>
<body>
${htmlBody}
</body>
</html>`;
  }, [cssCode]);

  const activeCode = codeTab === "css" ? cssCode : tailwindCode;

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="local" />

        {/* Mode + Presets */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3 sm:p-4">
          <div className="flex items-center gap-1 rounded-lg bg-[var(--surface-card)] p-1">
            <button
              type="button"
              onClick={() => setMode("grid")}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium",
                mode === "grid"
                  ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] shadow-sm"
                  : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
              )}
            >
              CSS Grid
            </button>
            <button
              type="button"
              onClick={() => setMode("flex")}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium",
                mode === "flex"
                  ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] shadow-sm"
                  : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
              )}
            >
              Flexbox
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {GRID_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)]"
              >
                {preset.name}
              </button>
            ))}
            <Button type="button" variant="ghost" size="sm" onClick={() => applyPreset(GRID_PRESETS[0]!)}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Reset
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(300px,360px)_minmax(0,1fr)]">
          {/* Controls */}
          <div className="flex min-w-0 flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">Container settings</h2>

            {mode === "grid" ? (
              <>
                <Checkbox
                  checked={autoFit}
                  onChange={(e) => setAutoFit(e.target.checked)}
                  label="Responsive auto-fit minmax()"
                />
                {autoFit ? (
                  <Field label={`Min column width: ${minColWidth}px`}>
                    {({ id }) => (
                      <input
                        id={id}
                        type="range"
                        min={120}
                        max={360}
                        step={10}
                        value={minColWidth}
                        onChange={(e) => setMinColWidth(Number(e.target.value))}
                        className="w-full accent-brand-500"
                      />
                    )}
                  </Field>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Columns">
                      {({ id }) => (
                        <Select id={id} value={String(cols)} onChange={(e) => setCols(Number(e.target.value))}>
                          {[1, 2, 3, 4, 5, 6].map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    <Field label="Rows">
                      {({ id }) => (
                        <Select id={id} value={String(rows)} onChange={(e) => setRows(Number(e.target.value))}>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Direction">
                    {({ id }) => (
                      <Select
                        id={id}
                        value={flexDirection}
                        onChange={(e) =>
                          setFlexDirection(e.target.value as "row" | "column" | "row-reverse")
                        }
                      >
                        <option value="row">Row</option>
                        <option value="column">Column</option>
                        <option value="row-reverse">Row reverse</option>
                      </Select>
                    )}
                  </Field>
                  <Field label="Wrap">
                    {({ id }) => (
                      <Select
                        id={id}
                        value={flexWrap}
                        onChange={(e) => setFlexWrap(e.target.value === "nowrap" ? "nowrap" : "wrap")}
                      >
                        <option value="wrap">Wrap</option>
                        <option value="nowrap">No wrap</option>
                      </Select>
                    )}
                  </Field>
                </div>
                <Field label="Justify content">
                  {({ id }) => (
                    <Select id={id} value={justifyContent} onChange={(e) => setJustifyContent(e.target.value)}>
                      <option value="flex-start">Start</option>
                      <option value="center">Center</option>
                      <option value="flex-end">End</option>
                      <option value="space-between">Space between</option>
                      <option value="space-around">Space around</option>
                      <option value="space-evenly">Space evenly</option>
                    </Select>
                  )}
                </Field>
              </>
            )}

            <div className="grid grid-cols-2 gap-2">
              <Field label={`Gap: ${gap}px`}>
                {({ id }) => (
                  <input
                    id={id}
                    type="range"
                    min={0}
                    max={40}
                    step={2}
                    value={gap}
                    onChange={(e) => setGap(Number(e.target.value))}
                    className="mt-2.5 w-full accent-brand-500"
                  />
                )}
              </Field>
              <Field label="Align items">
                {({ id }) => (
                  <Select id={id} value={alignItems} onChange={(e) => setAlignItems(e.target.value)}>
                    <option value="stretch">Stretch</option>
                    <option value="start">Start</option>
                    <option value="center">Center</option>
                    <option value="end">End</option>
                  </Select>
                )}
              </Field>
            </div>

            {/* Selected item editor */}
            <div className="flex flex-col gap-3 border-t border-[var(--surface-line)] pt-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">Selected box</h2>
                <div className="flex items-center gap-1.5">
                  <Button type="button" size="sm" variant="secondary" onClick={addItem}>
                    <Plus className="size-3.5" aria-hidden="true" />
                    Box
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={items.length <= 1}
                    aria-label="Delete selected box"
                    onClick={removeSelected}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              {selected ? (
                <>
                  <Field label="Label">
                    {({ id }) => (
                      <Input
                        id={id}
                        value={selected.label}
                        onChange={(e) => updateSelected({ label: e.target.value })}
                      />
                    )}
                  </Field>
                  {mode === "grid" ? (
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Column span">
                        {({ id }) => (
                          <Select
                            id={id}
                            value={String(selected.colSpan)}
                            disabled={autoFit}
                            onChange={(e) => updateSelected({ colSpan: Number(e.target.value) })}
                          >
                            {[1, 2, 3, 4, 5, 6].map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </Select>
                        )}
                      </Field>
                      <Field label="Row span">
                        {({ id }) => (
                          <Select
                            id={id}
                            value={String(selected.rowSpan)}
                            onChange={(e) => updateSelected({ rowSpan: Number(e.target.value) })}
                          >
                            {[1, 2, 3, 4].map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </Select>
                        )}
                      </Field>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Flex grow">
                        {({ id }) => (
                          <Select
                            id={id}
                            value={String(selected.grow)}
                            onChange={(e) => updateSelected({ grow: Number(e.target.value) })}
                          >
                            {[0, 1, 2, 3].map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </Select>
                        )}
                      </Field>
                      <Field label="Order">
                        {({ id }) => (
                          <Input
                            id={id}
                            type="number"
                            value={String(selected.order)}
                            onChange={(e) => updateSelected({ order: Number(e.target.value) || 0 })}
                          />
                        )}
                      </Field>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          </div>

          {/* Live canvas & code */}
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--text-ink)]">
                  Canvas <span className="font-normal text-[var(--text-muted)]">· Click any box to edit</span>
                </span>
                <label className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <span className="tabular-nums">Width {previewWidth}%</span>
                  <input
                    type="range"
                    min={40}
                    max={100}
                    step={5}
                    value={previewWidth}
                    onChange={(e) => setPreviewWidth(Number(e.target.value))}
                    className="w-24 accent-brand-500"
                  />
                </label>
              </div>

              <div className="overflow-x-auto rounded-lg border border-dashed border-[var(--surface-line-strong)] bg-[var(--surface-card)] p-4">
                <div
                  className="mx-auto min-h-[260px] transition-[width] duration-150"
                  style={{
                    width: `${previewWidth}%`,
                    display: mode === "grid" ? "grid" : "flex",
                    gridTemplateColumns:
                      mode === "grid"
                        ? autoFit
                          ? `repeat(auto-fit, minmax(${minColWidth}px, 1fr))`
                          : `repeat(${cols}, minmax(0, 1fr))`
                        : undefined,
                    gridTemplateRows:
                      mode === "grid" && !autoFit ? `repeat(${rows}, minmax(88px, auto))` : undefined,
                    flexDirection: mode === "flex" ? flexDirection : undefined,
                    flexWrap: mode === "flex" ? flexWrap : undefined,
                    justifyContent: mode === "flex" ? justifyContent : undefined,
                    alignItems,
                    gap: `${gap}px`,
                  }}
                >
                  {items.map((item, idx) => {
                    const isSelected = selected?.id === item.id;
                    const color = SWATCH_COLORS[idx % SWATCH_COLORS.length]!;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedId(item.id)}
                        className={cn(
                          "flex min-h-[84px] min-w-0 flex-col items-center justify-center rounded-lg border-2 p-3 text-center transition-all",
                          isSelected
                            ? "border-[var(--text-ink)] shadow-sm"
                            : "border-transparent hover:border-[var(--surface-line-strong)]",
                        )}
                        style={{
                          backgroundColor: `${color}1f`,
                          gridColumn: mode === "grid" && !autoFit ? `span ${Math.min(item.colSpan, cols)}` : undefined,
                          gridRow: mode === "grid" ? `span ${item.rowSpan}` : undefined,
                          flexGrow: mode === "flex" ? item.grow : undefined,
                          order: mode === "flex" ? item.order : undefined,
                          minWidth: mode === "flex" ? "110px" : undefined,
                        }}
                      >
                        <span className="max-w-full truncate text-sm font-semibold text-[var(--text-ink)]">
                          {item.label}
                        </span>
                        <span className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                          {mode === "grid"
                            ? `${autoFit ? "auto" : `${Math.min(item.colSpan, cols)}c`} × ${item.rowSpan}r`
                            : `grow ${item.grow}${item.order ? ` · ord ${item.order}` : ""}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-[var(--surface-card)] p-1">
                  <button
                    type="button"
                    onClick={() => setCodeTab("css")}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-xs font-medium",
                      codeTab === "css"
                        ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] shadow-sm"
                        : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                    )}
                  >
                    Pure CSS + HTML
                  </button>
                  <button
                    type="button"
                    onClick={() => setCodeTab("tailwind")}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-xs font-medium",
                      codeTab === "tailwind"
                        ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] shadow-sm"
                        : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                    )}
                  >
                    Tailwind CSS
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <CopyButton
                    value={activeCode}
                    label="Copy code"
                    what={`Copied ${codeTab === "css" ? "CSS + HTML" : "Tailwind CSS"}`}
                  />
                  <DownloadButton
                    text={standaloneHtml}
                    filename="css-layout.html"
                    mime="text/html;charset=utf-8"
                    label="Download HTML"
                    workspaceActions={false}
                    size="sm"
                  />
                </div>
              </div>

              <pre className="max-h-72 overflow-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3 font-mono text-xs leading-relaxed text-[var(--text-ink)]">
                <code>{activeCode}</code>
              </pre>
            </div>
          </div>
        </div>
      </div>
    </ToolShell>
  );
}
