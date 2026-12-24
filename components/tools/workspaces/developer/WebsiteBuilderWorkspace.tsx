"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  Code2,
  Copy,
  Eye,
  EyeOff,
  Monitor,
  Plus,
  RotateCcw,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
} from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { ToolError } from "@/components/tools/states";
import { UpgradeNotice } from "@/components/billing/UpgradeNotice";
import { AiUsageStrip } from "@/components/billing/AiUsageStrip";
import { emitBillingRefresh } from "@/components/billing/useBilling";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import {
  SECTION_LABELS,
  STARTER_TEMPLATES,
  THEME_PRESETS,
  createDefaultSection,
  generateWebsiteHtml,
  nextSectionId,
  type FontPairing,
  type RadiusStyle,
  type SectionDataMap,
  type SectionType,
  type SiteSection,
  type WebsiteProject,
} from "@/lib/tools/engines/website-builder";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";

const STORAGE_KEY = "balu-tools:website-builder-draft:v1";

type PanelTab = "sections" | "theme" | "site";
type PreviewMode = "desktop" | "tablet" | "mobile" | "code";
type GenStyle = "auto" | "light" | "dark" | "editorial" | "warm";

const QUICK_PROMPTS: { label: string; brand: string; prompt: string; style: GenStyle }[] = [
  {
    label: "Dental clinic",
    brand: "ClearSmile Dental",
    prompt: "A modern family and cosmetic dental clinic with services, patient reviews, transparent pricing, FAQ, and appointment contact form.",
    style: "light",
  },
  {
    label: "SaaS analytics",
    brand: "PulseMetrics",
    prompt: "A B2B SaaS product for startup revenue analytics with clear metrics, 3 pricing plans, testimonials, and FAQ.",
    style: "dark",
  },
  {
    label: "Photography studio",
    brand: "Elena Rivera",
    prompt: "Minimal editorial portfolio for a wedding and portrait photographer with capabilities, client notes, and booking inquiry form.",
    style: "editorial",
  },
  {
    label: "Fitness coach",
    brand: "IronPath",
    prompt: "Online personal training and nutrition coaching website with results stats, coaching tiers, client testimonials, and FAQ.",
    style: "warm",
  },
];

const SECTION_ORDER: SectionType[] = [
  "navbar",
  "hero",
  "features",
  "stats",
  "pricing",
  "testimonials",
  "faq",
  "cta",
  "contact",
  "footer",
];

function cloneSection(section: SiteSection): SiteSection {
  return {
    ...section,
    id: nextSectionId(section.type),
    data: JSON.parse(JSON.stringify(section.data)) as never,
  } as SiteSection;
}

function loadInitialProject(): WebsiteProject {
  const fallback = STARTER_TEMPLATES[0]!.build();
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as WebsiteProject;
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.meta &&
      parsed.theme &&
      Array.isArray(parsed.sections) &&
      parsed.sections.length > 0
    ) {
      return parsed;
    }
  } catch {
    // Ignore corrupted draft and load starter template.
  }
  return fallback;
}

export default function WebsiteBuilderWorkspace() {
  const [project, setProject] = React.useState<WebsiteProject>(() => STARTER_TEMPLATES[0]!.build());
  const [hydrated, setHydrated] = React.useState(false);
  const [panelTab, setPanelTab] = React.useState<PanelTab>("sections");
  const [previewMode, setPreviewMode] = React.useState<PreviewMode>("desktop");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [addType, setAddType] = React.useState<SectionType>("features");
  const [confirmReset, setConfirmReset] = React.useState(false);

  const { user } = useAuth();
  const [genPrompt, setGenPrompt] = React.useState("");
  const [genBrand, setGenBrand] = React.useState("");
  const [genStyle, setGenStyle] = React.useState<GenStyle>("auto");
  const [generating, setGenerating] = React.useState(false);
  const [genError, setGenError] = React.useState<string | null>(null);
  const [quotaNotice, setQuotaNotice] = React.useState<{
    message: string;
    used?: number;
    limit?: number;
    creditBalance?: number;
  } | null>(null);

  React.useEffect(() => {
    const loaded = loadInitialProject();
    setProject(loaded);
    setSelectedId(loaded.sections[1]?.id ?? loaded.sections[0]?.id ?? null);
    setHydrated(true);
  }, []);

  React.useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
      } catch {
        // Ignore storage quota issues.
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [hydrated, project]);

  const html = React.useMemo(() => generateWebsiteHtml(project), [project]);

  const selectedSection = React.useMemo(
    () => project.sections.find((s) => s.id === selectedId) ?? project.sections[0] ?? null,
    [project.sections, selectedId],
  );

  const updateSectionData = <T extends SectionType>(id: string, patch: Partial<SectionDataMap[T]>) => {
    setProject((prev) => ({
      ...prev,
      sections: prev.sections.map((section) => {
        if (section.id !== id) return section;
        return {
          ...section,
          data: { ...(section.data as unknown as Record<string, unknown>), ...patch },
        } as unknown as SiteSection;
      }),
    }));
  };

  const applyTemplate = (templateId: string) => {
    const tpl = STARTER_TEMPLATES.find((item) => item.id === templateId);
    if (!tpl) return;
    const next = tpl.build();
    setProject(next);
    setSelectedId(next.sections[1]?.id ?? next.sections[0]?.id ?? null);
    setPanelTab("sections");
    setConfirmReset(false);
    toast.success("Template loaded", `Switched to ${tpl.name}.`);
  };

  const addSection = (type: SectionType) => {
    const created = createDefaultSection(type) as unknown as SiteSection;
    setProject((prev) => {
      const footerIndex = prev.sections.findIndex((s) => s.type === "footer");
      const next = [...prev.sections];
      if (type !== "footer" && footerIndex >= 0) {
        next.splice(footerIndex, 0, created);
      } else {
        next.push(created);
      }
      return { ...prev, sections: next };
    });
    setSelectedId(created.id);
    setPanelTab("sections");
  };

  const moveSection = (id: string, direction: -1 | 1) => {
    setProject((prev) => {
      const index = prev.sections.findIndex((s) => s.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= prev.sections.length) return prev;
      const next = [...prev.sections];
      const [item] = next.splice(index, 1);
      if (!item) return prev;
      next.splice(target, 0, item);
      return { ...prev, sections: next };
    });
  };

  const duplicateSection = (id: string) => {
    setProject((prev) => {
      const index = prev.sections.findIndex((s) => s.id === id);
      if (index < 0) return prev;
      const original = prev.sections[index];
      if (!original) return prev;
      const copy = cloneSection(original);
      const next = [...prev.sections];
      next.splice(index + 1, 0, copy);
      setSelectedId(copy.id);
      return { ...prev, sections: next };
    });
  };

  const toggleHidden = (id: string) => {
    setProject((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === id ? { ...s, hidden: !s.hidden } : s)),
    }));
  };

  const removeSection = (id: string) => {
    setProject((prev) => {
      if (prev.sections.length <= 1) return prev;
      const next = prev.sections.filter((s) => s.id !== id);
      if (selectedId === id) {
        setSelectedId(next[0]?.id ?? null);
      }
      return { ...prev, sections: next };
    });
  };

  const resetDraft = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    applyTemplate(STARTER_TEMPLATES[0]!.id);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage failures.
    }
  };

  const previewWidthClass =
    previewMode === "mobile"
      ? "mx-auto w-full max-w-[390px]"
      : previewMode === "tablet"
        ? "mx-auto w-full max-w-[768px]"
        : "w-full";

  const exportFileName =
    (project.meta.brand || "website")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "index";

  const generateWebsite = async (override?: { prompt: string; brand?: string; style?: GenStyle }) => {
    const prompt = (override?.prompt ?? genPrompt).trim();
    const brandName = (override?.brand ?? genBrand).trim();
    const style = override?.style ?? genStyle;
    if (!user) {
      setGenError("Please sign in with Google to generate websites with AI.");
      return;
    }
    if (prompt.length < 4) {
      setGenError("Please describe the website you want to generate (at least a few words).");
      return;
    }
    setGenerating(true);
    setGenError(null);
    setQuotaNotice(null);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (user) {
        const token = await user.getIdToken().catch(() => null);
        if (token) headers.Authorization = `Bearer ${token}`;
      }
      const response = await fetch("/api/ai/website", {
        method: "POST",
        headers,
        body: JSON.stringify({
          prompt,
          ...(brandName ? { brandName } : {}),
          style,
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        project?: WebsiteProject;
        error?:
          | {
              code?: string;
              message?: string;
              used?: number;
              limit?: number;
              creditBalance?: number;
            }
          | string;
      } | null;

      if (response.status === 402 && data?.error && typeof data.error === "object") {
        setQuotaNotice({
          message:
            data.error.message ||
            "You have reached your monthly free AI allowance. Upgrade or add credits to continue.",
          used: data.error.used,
          limit: data.error.limit,
          creditBalance: data.error.creditBalance,
        });
        return;
      }

      if (!response.ok || !data?.ok || !data.project) {
        const message =
          typeof data?.error === "string"
            ? data.error
            : data?.error?.message || `Could not generate website (HTTP ${response.status}).`;
        throw new Error(message);
      }

      setProject(data.project);
      emitBillingRefresh();
      setSelectedId(data.project.sections[1]?.id ?? data.project.sections[0]?.id ?? null);
      setPanelTab("sections");
      setPreviewMode((prev) => (prev === "code" ? "desktop" : prev));
      setConfirmReset(false);
      toast.success("Website generated", `Built "${data.project.meta.brand}" with ${data.project.sections.length} sections.`);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : "Could not generate website right now.");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="local" />
        <AiUsageStrip />

        {/* Generate Website with AI */}
        <section
          aria-label="Generate website from description"
          className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">Generate a website</h2>
            <span className="text-xs text-[var(--text-muted)]">
              Prompt is sent to the configured AI provider; editing and export stay local.
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_180px_150px_auto] lg:items-end">
            <Field label="Describe your website">
              {({ id }) => (
                <Input
                  id={id}
                  value={genPrompt}
                  onChange={(e) => {
                    setGenPrompt(e.target.value);
                    if (genError) setGenError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !generating) {
                      e.preventDefault();
                      void generateWebsite();
                    }
                  }}
                  placeholder="e.g. Modern bakery in Brooklyn with menu highlights, catering, reviews, and contact"
                />
              )}
            </Field>
            <Field label="Brand name (optional)">
              {({ id }) => (
                <Input
                  id={id}
                  value={genBrand}
                  onChange={(e) => setGenBrand(e.target.value)}
                  placeholder="e.g. Hearth Bakery"
                />
              )}
            </Field>
            <Field label="Style">
              {({ id }) => (
                <Select
                  id={id}
                  value={genStyle}
                  onChange={(e) => setGenStyle(e.target.value as GenStyle)}
                >
                  <option value="auto">Auto match</option>
                  <option value="light">Clean light</option>
                  <option value="dark">Bold dark</option>
                  <option value="editorial">Editorial serif</option>
                  <option value="warm">Warm brand</option>
                </Select>
              )}
            </Field>
            <Button
              type="button"
              variant="primary"
              loading={generating}
              disabled={generating}
              onClick={() => void generateWebsite()}
              className="h-10 w-full lg:w-auto"
            >
              <Sparkles className="size-4" aria-hidden="true" />
              {generating ? "Generating…" : "Generate website"}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[var(--text-muted)]">Try an example:</span>
            {QUICK_PROMPTS.map((item) => (
              <button
                key={item.label}
                type="button"
                disabled={generating}
                onClick={() => {
                  setGenPrompt(item.prompt);
                  setGenBrand(item.brand);
                  setGenStyle(item.style);
                  setGenError(null);
                  void generateWebsite({ prompt: item.prompt, brand: item.brand, style: item.style });
                }}
                className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 py-1 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] disabled:opacity-50"
              >
                {item.label}
              </button>
            ))}
          </div>

          {quotaNotice ? (
            <UpgradeNotice
              compact
              message={quotaNotice.message}
              used={quotaNotice.used}
              limit={quotaNotice.limit}
              creditBalance={quotaNotice.creditBalance}
            />
          ) : null}

          {genError ? <ToolError>{genError}</ToolError> : null}
        </section>

        {/* Starter templates strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-medium text-[var(--text-muted)]">Starter templates</span>
            {STARTER_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => applyTemplate(tpl.id)}
                className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] hover:bg-[var(--surface-card-2)]"
              >
                {tpl.name}
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant={confirmReset ? "primary" : "ghost"}
            size="sm"
            onClick={resetDraft}
            onBlur={() => setConfirmReset(false)}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            {confirmReset ? "Click to reset draft" : "Reset draft"}
          </Button>
        </div>

        {/* Main builder split */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(340px,410px)_minmax(0,1fr)]">
          {/* Left Inspector */}
          <div className="flex min-w-0 flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
            <div
              role="tablist"
              aria-label="Builder settings"
              className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--surface-card)] p-1"
            >
              {(
                [
                  { id: "sections", label: "Sections" },
                  { id: "theme", label: "Theme" },
                  { id: "site", label: "Site info" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={panelTab === tab.id}
                  onClick={() => setPanelTab(tab.id)}
                  className={cn(
                    "rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
                    panelTab === tab.id
                      ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] shadow-sm"
                      : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {panelTab === "sections" ? (
              <div className="flex flex-col gap-4">
                {/* Add section row */}
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <Select
                      aria-label="Section type to add"
                      value={addType}
                      onChange={(e) => setAddType(e.target.value as SectionType)}
                    >
                      {SECTION_ORDER.map((type) => (
                        <option key={type} value={type}>
                          {SECTION_LABELS[type]}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <Button type="button" variant="secondary" onClick={() => addSection(addType)}>
                    <Plus className="size-4" aria-hidden="true" />
                    Add
                  </Button>
                </div>

                {/* Page outline */}
                <div className="flex max-h-60 flex-col gap-1.5 overflow-y-auto pr-0.5">
                  {project.sections.map((section, idx) => {
                    const active = selectedSection?.id === section.id;
                    return (
                      <div
                        key={section.id}
                        className={cn(
                          "flex items-center gap-1 rounded-lg border px-2.5 py-1.5 transition-colors",
                          active
                            ? "border-brand-500/60 bg-[var(--surface-card)]"
                            : "border-[var(--surface-line)] bg-[var(--surface-card)]/60 hover:border-[var(--surface-line-strong)]",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedId(section.id)}
                          className={cn(
                            "min-w-0 flex-1 truncate text-left text-xs font-medium",
                            section.hidden ? "text-[var(--text-muted)] line-through" : "text-[var(--text-ink)]",
                          )}
                        >
                          {idx + 1}. {SECTION_LABELS[section.type]}
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveSection(section.id, -1)}
                          aria-label={`Move ${SECTION_LABELS[section.type]} up`}
                          className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-ink)] disabled:opacity-30"
                        >
                          <ArrowUp className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === project.sections.length - 1}
                          onClick={() => moveSection(section.id, 1)}
                          aria-label={`Move ${SECTION_LABELS[section.type]} down`}
                          className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-ink)] disabled:opacity-30"
                        >
                          <ArrowDown className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateSection(section.id)}
                          aria-label={`Duplicate ${SECTION_LABELS[section.type]}`}
                          className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                        >
                          <Copy className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleHidden(section.id)}
                          aria-label={section.hidden ? "Show section" : "Hide section"}
                          className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                        >
                          {section.hidden ? (
                            <EyeOff className="size-3.5" aria-hidden="true" />
                          ) : (
                            <Eye className="size-3.5" aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={project.sections.length <= 1}
                          onClick={() => removeSection(section.id)}
                          aria-label={`Delete ${SECTION_LABELS[section.type]}`}
                          className="rounded p-1 text-[var(--text-muted)] hover:text-brand-500 disabled:opacity-30"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Selected section editor */}
                {selectedSection ? (
                  <div className="flex flex-col gap-3 border-t border-[var(--surface-line)] pt-4">
                    <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                      Edit {SECTION_LABELS[selectedSection.type]}
                    </h2>
                    <SectionEditor section={selectedSection} onChange={updateSectionData} />
                  </div>
                ) : null}
              </div>
            ) : null}

            {panelTab === "theme" ? (
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <span className="text-[13px] font-medium text-[var(--text-ink)]">Theme presets</span>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-1">
                    {THEME_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setProject((prev) => ({ ...prev, theme: { ...preset.theme } }))}
                        className="flex items-center justify-between rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2 text-left text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)]"
                      >
                        <span>{preset.name}</span>
                        <span
                          className="size-4 rounded-full border border-black/10"
                          style={{ backgroundColor: preset.theme.accent }}
                          aria-hidden="true"
                        />
                      </button>
                    ))}
                  </div>
                </div>

                <Field label="Appearance">
                  {({ id }) => (
                    <Select
                      id={id}
                      value={project.theme.mode}
                      onChange={(e) =>
                        setProject((prev) => ({
                          ...prev,
                          theme: { ...prev.theme, mode: e.target.value === "dark" ? "dark" : "light" },
                        }))
                      }
                    >
                      <option value="light">Light mode</option>
                      <option value="dark">Dark mode</option>
                    </Select>
                  )}
                </Field>

                <Field label="Accent colour">
                  {({ id }) => (
                    <div className="flex items-center gap-2">
                      <input
                        id={id}
                        type="color"
                        value={project.theme.accent}
                        onChange={(e) =>
                          setProject((prev) => ({
                            ...prev,
                            theme: { ...prev.theme, accent: e.target.value },
                          }))
                        }
                        className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-1"
                      />
                      <Input
                        aria-label="Accent hex code"
                        value={project.theme.accent}
                        onChange={(e) =>
                          setProject((prev) => ({
                            ...prev,
                            theme: { ...prev.theme, accent: e.target.value },
                          }))
                        }
                      />
                    </div>
                  )}
                </Field>

                <Field label="Font pairing">
                  {({ id }) => (
                    <Select
                      id={id}
                      value={project.theme.font}
                      onChange={(e) =>
                        setProject((prev) => ({
                          ...prev,
                          theme: { ...prev.theme, font: e.target.value as FontPairing },
                        }))
                      }
                    >
                      <option value="sans">Modern Sans</option>
                      <option value="serif">Editorial Serif + Sans</option>
                      <option value="geometric">Geometric Tech</option>
                    </Select>
                  )}
                </Field>

                <Field label="Corner radius">
                  {({ id }) => (
                    <Select
                      id={id}
                      value={project.theme.radius}
                      onChange={(e) =>
                        setProject((prev) => ({
                          ...prev,
                          theme: { ...prev.theme, radius: e.target.value as RadiusStyle },
                        }))
                      }
                    >
                      <option value="sharp">Sharp (2px)</option>
                      <option value="rounded">Rounded (10px)</option>
                      <option value="soft">Soft (18px)</option>
                    </Select>
                  )}
                </Field>
              </div>
            ) : null}

            {panelTab === "site" ? (
              <div className="flex flex-col gap-4">
                <Field label="Site brand name">
                  {({ id }) => (
                    <Input
                      id={id}
                      value={project.meta.brand}
                      onChange={(e) =>
                        setProject((prev) => ({
                          ...prev,
                          meta: { ...prev.meta, brand: e.target.value },
                        }))
                      }
                    />
                  )}
                </Field>
                <Field
                  label="HTML page title"
                  hint="Appears in browser tabs and search results."
                >
                  {({ id, describedBy }) => (
                    <Input
                      id={id}
                      aria-describedby={describedBy}
                      value={project.meta.title}
                      onChange={(e) =>
                        setProject((prev) => ({
                          ...prev,
                          meta: { ...prev.meta, title: e.target.value },
                        }))
                      }
                    />
                  )}
                </Field>
                <Field
                  label="Meta description"
                  hint="Recommended length: 120–160 characters."
                >
                  {({ id, describedBy }) => (
                    <Textarea
                      id={id}
                      rows={3}
                      aria-describedby={describedBy}
                      value={project.meta.description}
                      onChange={(e) =>
                        setProject((prev) => ({
                          ...prev,
                          meta: { ...prev.meta, description: e.target.value },
                        }))
                      }
                    />
                  )}
                </Field>
                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                  Your draft saves automatically in this browser. Export produces one clean,
                  self-contained HTML file with inline CSS and zero external dependencies.
                </p>
              </div>
            ) : null}
          </div>

          {/* Right Live Preview & Export */}
          <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-[var(--surface-card)] p-1">
                {(
                  [
                    { id: "desktop", label: "Desktop", icon: Monitor },
                    { id: "tablet", label: "Tablet", icon: Tablet },
                    { id: "mobile", label: "Mobile", icon: Smartphone },
                    { id: "code", label: "HTML", icon: Code2 },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPreviewMode(id)}
                    aria-pressed={previewMode === id}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                      previewMode === id
                        ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] shadow-sm"
                        : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <CopyButton value={html} label="Copy HTML" what="Copied website HTML" />
                <DownloadButton
                  text={html}
                  filename={`${exportFileName === "index" ? "index" : exportFileName}.html`}
                  mime="text/html;charset=utf-8"
                  label="Download HTML"
                  workspaceActions={false}
                  size="sm"
                />
              </div>
            </div>

            {previewMode === "code" ? (
              <pre className="h-[560px] w-full overflow-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-4 font-mono text-xs leading-relaxed text-[var(--text-ink)]">
                <code>{html}</code>
              </pre>
            ) : (
              <div className="min-h-[560px] w-full overflow-x-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-2 sm:p-3">
                <div className={cn("transition-[max-width] duration-200", previewWidthClass)}>
                  <iframe
                    title="Website live preview"
                    sandbox="allow-scripts"
                    srcDoc={html}
                    className="h-[560px] w-full rounded-md border border-[var(--surface-line)] bg-white"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </ToolShell>
  );
}

/* ------------------------------------------------------------------ */
/*  Section Editors                                                    */
/* ------------------------------------------------------------------ */

function SectionEditor({
  section,
  onChange,
}: {
  section: SiteSection;
  onChange: <T extends SectionType>(id: string, patch: Partial<SectionDataMap[T]>) => void;
}) {
  switch (section.type) {
    case "navbar": {
      const d = section.data;
      return (
        <div className="flex flex-col gap-3">
          <Field label="Brand name">
            {({ id }) => (
              <Input id={id} value={d.brand} onChange={(e) => onChange(section.id, { brand: e.target.value })} />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="CTA label">
              {({ id }) => (
                <Input
                  id={id}
                  value={d.ctaLabel}
                  onChange={(e) => onChange(section.id, { ctaLabel: e.target.value })}
                />
              )}
            </Field>
            <Field label="CTA link">
              {({ id }) => (
                <Input id={id} value={d.ctaHref} onChange={(e) => onChange(section.id, { ctaHref: e.target.value })} />
              )}
            </Field>
          </div>
          <Checkbox
            checked={d.sticky}
            onChange={(e) => onChange(section.id, { sticky: e.target.checked })}
            label="Sticky top header"
          />
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-muted)]">Navigation links</span>
              <button
                type="button"
                onClick={() =>
                  onChange(section.id, { links: [...d.links, { label: "Link", href: "#top" }] })
                }
                className="text-xs font-medium text-brand-500 hover:underline"
              >
                + Add link
              </button>
            </div>
            {d.links.map((link, idx) => (
              <div key={idx} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-1.5">
                <Input
                  aria-label="Link label"
                  value={link.label}
                  onChange={(e) => {
                    const next = [...d.links];
                    next[idx] = { ...link, label: e.target.value };
                    onChange(section.id, { links: next });
                  }}
                />
                <Input
                  aria-label="Link URL"
                  value={link.href}
                  onChange={(e) => {
                    const next = [...d.links];
                    next[idx] = { ...link, href: e.target.value };
                    onChange(section.id, { links: next });
                  }}
                />
                <button
                  type="button"
                  aria-label="Remove link"
                  onClick={() => onChange(section.id, { links: d.links.filter((_, i) => i !== idx) })}
                  className="px-1.5 text-[var(--text-muted)] hover:text-brand-500"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>
      );
    }

    case "hero": {
      const d = section.data;
      return (
        <div className="flex flex-col gap-3">
          <Field label="Kicker">
            {({ id }) => (
              <Input id={id} value={d.kicker} onChange={(e) => onChange(section.id, { kicker: e.target.value })} />
            )}
          </Field>
          <Field label="Headline">
            {({ id }) => (
              <Textarea
                id={id}
                rows={2}
                value={d.headline}
                onChange={(e) => onChange(section.id, { headline: e.target.value })}
              />
            )}
          </Field>
          <Field label="Subheadline">
            {({ id }) => (
              <Textarea
                id={id}
                rows={3}
                value={d.subheadline}
                onChange={(e) => onChange(section.id, { subheadline: e.target.value })}
              />
            )}
          </Field>
          <Field label="Alignment">
            {({ id }) => (
              <Select
                id={id}
                value={d.align}
                onChange={(e) =>
                  onChange(section.id, { align: e.target.value === "left" ? "left" : "center" })
                }
              >
                <option value="center">Centered</option>
                <option value="left">Left aligned</option>
              </Select>
            )}
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Primary button">
              {({ id }) => (
                <Input
                  id={id}
                  value={d.primaryLabel}
                  onChange={(e) => onChange(section.id, { primaryLabel: e.target.value })}
                />
              )}
            </Field>
            <Field label="Primary link">
              {({ id }) => (
                <Input
                  id={id}
                  value={d.primaryHref}
                  onChange={(e) => onChange(section.id, { primaryHref: e.target.value })}
                />
              )}
            </Field>
            <Field label="Secondary button">
              {({ id }) => (
                <Input
                  id={id}
                  value={d.secondaryLabel}
                  onChange={(e) => onChange(section.id, { secondaryLabel: e.target.value })}
                />
              )}
            </Field>
            <Field label="Secondary link">
              {({ id }) => (
                <Input
                  id={id}
                  value={d.secondaryHref}
                  onChange={(e) => onChange(section.id, { secondaryHref: e.target.value })}
                />
              )}
            </Field>
          </div>
        </div>
      );
    }

    case "features": {
      const d = section.data;
      return (
        <div className="flex flex-col gap-3">
          <Field label="Heading">
            {({ id }) => (
              <Input id={id} value={d.heading} onChange={(e) => onChange(section.id, { heading: e.target.value })} />
            )}
          </Field>
          <Field label="Subheading">
            {({ id }) => (
              <Textarea
                id={id}
                rows={2}
                value={d.subheading}
                onChange={(e) => onChange(section.id, { subheading: e.target.value })}
              />
            )}
          </Field>
          <Field label="Columns">
            {({ id }) => (
              <Select
                id={id}
                value={String(d.columns)}
                onChange={(e) =>
                  onChange(section.id, { columns: e.target.value === "2" ? 2 : 3 })
                }
              >
                <option value="2">2 columns</option>
                <option value="3">3 columns</option>
              </Select>
            )}
          </Field>
          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-medium text-[var(--text-muted)]">Cards</span>
            <button
              type="button"
              onClick={() =>
                onChange(section.id, {
                  items: [...d.items, { title: "New feature", description: "Explain the benefit clearly." }],
                })
              }
              className="text-xs font-medium text-brand-500 hover:underline"
            >
              + Add card
            </button>
          </div>
          {d.items.map((item, idx) => (
            <div key={idx} className="flex flex-col gap-1.5 border-t border-[var(--surface-line)] pt-2">
              <div className="flex items-center gap-1.5">
                <Input
                  aria-label={`Feature ${idx + 1} title`}
                  value={item.title}
                  onChange={(e) => {
                    const next = [...d.items];
                    next[idx] = { ...item, title: e.target.value };
                    onChange(section.id, { items: next });
                  }}
                />
                <button
                  type="button"
                  aria-label="Remove feature"
                  onClick={() => onChange(section.id, { items: d.items.filter((_, i) => i !== idx) })}
                  className="p-1.5 text-[var(--text-muted)] hover:text-brand-500"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              <Textarea
                rows={2}
                aria-label={`Feature ${idx + 1} description`}
                value={item.description}
                onChange={(e) => {
                  const next = [...d.items];
                  next[idx] = { ...item, description: e.target.value };
                  onChange(section.id, { items: next });
                }}
              />
            </div>
          ))}
        </div>
      );
    }

    case "stats": {
      const d = section.data;
      return (
        <div className="flex flex-col gap-3">
          <Field label="Heading">
            {({ id }) => (
              <Input id={id} value={d.heading} onChange={(e) => onChange(section.id, { heading: e.target.value })} />
            )}
          </Field>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">Metrics</span>
            <button
              type="button"
              onClick={() =>
                onChange(section.id, { items: [...d.items, { value: "100%", label: "New metric" }] })
              }
              className="text-xs font-medium text-brand-500 hover:underline"
            >
              + Add stat
            </button>
          </div>
          {d.items.map((item, idx) => (
            <div key={idx} className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_auto] gap-1.5">
              <Input
                aria-label="Value"
                value={item.value}
                onChange={(e) => {
                  const next = [...d.items];
                  next[idx] = { ...item, value: e.target.value };
                  onChange(section.id, { items: next });
                }}
              />
              <Input
                aria-label="Label"
                value={item.label}
                onChange={(e) => {
                  const next = [...d.items];
                  next[idx] = { ...item, label: e.target.value };
                  onChange(section.id, { items: next });
                }}
              />
              <button
                type="button"
                aria-label="Remove stat"
                onClick={() => onChange(section.id, { items: d.items.filter((_, i) => i !== idx) })}
                className="px-1.5 text-[var(--text-muted)] hover:text-brand-500"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      );
    }

    case "pricing": {
      const d = section.data;
      return (
        <div className="flex flex-col gap-3">
          <Field label="Heading">
            {({ id }) => (
              <Input id={id} value={d.heading} onChange={(e) => onChange(section.id, { heading: e.target.value })} />
            )}
          </Field>
          <Field label="Subheading">
            {({ id }) => (
              <Textarea
                id={id}
                rows={2}
                value={d.subheading}
                onChange={(e) => onChange(section.id, { subheading: e.target.value })}
              />
            )}
          </Field>
          {d.tiers.map((tier, idx) => (
            <div key={idx} className="flex flex-col gap-2 border-t border-[var(--surface-line)] pt-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-ink)]">Plan {idx + 1}</span>
                <Checkbox
                  checked={tier.highlighted}
                  onChange={(e) => {
                    const next = [...d.tiers];
                    next[idx] = { ...tier, highlighted: e.target.checked };
                    onChange(section.id, { tiers: next });
                  }}
                  label="Highlight"
                />
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <Input
                  aria-label="Plan name"
                  value={tier.name}
                  onChange={(e) => {
                    const next = [...d.tiers];
                    next[idx] = { ...tier, name: e.target.value };
                    onChange(section.id, { tiers: next });
                  }}
                />
                <Input
                  aria-label="Price"
                  value={tier.price}
                  onChange={(e) => {
                    const next = [...d.tiers];
                    next[idx] = { ...tier, price: e.target.value };
                    onChange(section.id, { tiers: next });
                  }}
                />
                <Input
                  aria-label="Period"
                  value={tier.period}
                  onChange={(e) => {
                    const next = [...d.tiers];
                    next[idx] = { ...tier, period: e.target.value };
                    onChange(section.id, { tiers: next });
                  }}
                />
              </div>
              <Input
                aria-label="Description"
                value={tier.description}
                onChange={(e) => {
                  const next = [...d.tiers];
                  next[idx] = { ...tier, description: e.target.value };
                  onChange(section.id, { tiers: next });
                }}
              />
              <Textarea
                rows={3}
                aria-label="Features (one per line)"
                value={tier.features}
                onChange={(e) => {
                  const next = [...d.tiers];
                  next[idx] = { ...tier, features: e.target.value };
                  onChange(section.id, { tiers: next });
                }}
              />
              <div className="grid grid-cols-2 gap-1.5">
                <Input
                  aria-label="Button label"
                  value={tier.ctaLabel}
                  onChange={(e) => {
                    const next = [...d.tiers];
                    next[idx] = { ...tier, ctaLabel: e.target.value };
                    onChange(section.id, { tiers: next });
                  }}
                />
                <Input
                  aria-label="Button link"
                  value={tier.ctaHref}
                  onChange={(e) => {
                    const next = [...d.tiers];
                    next[idx] = { ...tier, ctaHref: e.target.value };
                    onChange(section.id, { tiers: next });
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      );
    }

    case "testimonials": {
      const d = section.data;
      return (
        <div className="flex flex-col gap-3">
          <Field label="Heading">
            {({ id }) => (
              <Input id={id} value={d.heading} onChange={(e) => onChange(section.id, { heading: e.target.value })} />
            )}
          </Field>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">Quotes</span>
            <button
              type="button"
              onClick={() =>
                onChange(section.id, {
                  items: [...d.items, { quote: "Great product and fast turnaround.", author: "Alex Lee", role: "Founder" }],
                })
              }
              className="text-xs font-medium text-brand-500 hover:underline"
            >
              + Add quote
            </button>
          </div>
          {d.items.map((item, idx) => (
            <div key={idx} className="flex flex-col gap-1.5 border-t border-[var(--surface-line)] pt-2">
              <div className="flex items-start gap-1.5">
                <Textarea
                  rows={2}
                  aria-label="Quote"
                  value={item.quote}
                  onChange={(e) => {
                    const next = [...d.items];
                    next[idx] = { ...item, quote: e.target.value };
                    onChange(section.id, { items: next });
                  }}
                />
                <button
                  type="button"
                  aria-label="Remove quote"
                  onClick={() => onChange(section.id, { items: d.items.filter((_, i) => i !== idx) })}
                  className="p-1.5 text-[var(--text-muted)] hover:text-brand-500"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Input
                  aria-label="Author"
                  value={item.author}
                  onChange={(e) => {
                    const next = [...d.items];
                    next[idx] = { ...item, author: e.target.value };
                    onChange(section.id, { items: next });
                  }}
                />
                <Input
                  aria-label="Role"
                  value={item.role}
                  onChange={(e) => {
                    const next = [...d.items];
                    next[idx] = { ...item, role: e.target.value };
                    onChange(section.id, { items: next });
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      );
    }

    case "faq": {
      const d = section.data;
      return (
        <div className="flex flex-col gap-3">
          <Field label="Heading">
            {({ id }) => (
              <Input id={id} value={d.heading} onChange={(e) => onChange(section.id, { heading: e.target.value })} />
            )}
          </Field>
          <Field label="Subheading">
            {({ id }) => (
              <Input id={id} value={d.subheading} onChange={(e) => onChange(section.id, { subheading: e.target.value })} />
            )}
          </Field>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">Questions</span>
            <button
              type="button"
              onClick={() =>
                onChange(section.id, {
                  items: [...d.items, { question: "New question?", answer: "Clear, helpful answer." }],
                })
              }
              className="text-xs font-medium text-brand-500 hover:underline"
            >
              + Add FAQ
            </button>
          </div>
          {d.items.map((item, idx) => (
            <div key={idx} className="flex flex-col gap-1.5 border-t border-[var(--surface-line)] pt-2">
              <div className="flex items-center gap-1.5">
                <Input
                  aria-label="Question"
                  value={item.question}
                  onChange={(e) => {
                    const next = [...d.items];
                    next[idx] = { ...item, question: e.target.value };
                    onChange(section.id, { items: next });
                  }}
                />
                <button
                  type="button"
                  aria-label="Remove FAQ"
                  onClick={() => onChange(section.id, { items: d.items.filter((_, i) => i !== idx) })}
                  className="p-1.5 text-[var(--text-muted)] hover:text-brand-500"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              <Textarea
                rows={2}
                aria-label="Answer"
                value={item.answer}
                onChange={(e) => {
                  const next = [...d.items];
                  next[idx] = { ...item, answer: e.target.value };
                  onChange(section.id, { items: next });
                }}
              />
            </div>
          ))}
        </div>
      );
    }

    case "cta": {
      const d = section.data;
      return (
        <div className="flex flex-col gap-3">
          <Field label="Heading">
            {({ id }) => (
              <Input id={id} value={d.heading} onChange={(e) => onChange(section.id, { heading: e.target.value })} />
            )}
          </Field>
          <Field label="Subheading">
            {({ id }) => (
              <Textarea
                id={id}
                rows={2}
                value={d.subheading}
                onChange={(e) => onChange(section.id, { subheading: e.target.value })}
              />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Primary button">
              {({ id }) => (
                <Input
                  id={id}
                  value={d.primaryLabel}
                  onChange={(e) => onChange(section.id, { primaryLabel: e.target.value })}
                />
              )}
            </Field>
            <Field label="Primary link">
              {({ id }) => (
                <Input
                  id={id}
                  value={d.primaryHref}
                  onChange={(e) => onChange(section.id, { primaryHref: e.target.value })}
                />
              )}
            </Field>
            <Field label="Secondary button">
              {({ id }) => (
                <Input
                  id={id}
                  value={d.secondaryLabel}
                  onChange={(e) => onChange(section.id, { secondaryLabel: e.target.value })}
                />
              )}
            </Field>
            <Field label="Secondary link">
              {({ id }) => (
                <Input
                  id={id}
                  value={d.secondaryHref}
                  onChange={(e) => onChange(section.id, { secondaryHref: e.target.value })}
                />
              )}
            </Field>
          </div>
        </div>
      );
    }

    case "contact": {
      const d = section.data;
      return (
        <div className="flex flex-col gap-3">
          <Field label="Heading">
            {({ id }) => (
              <Input id={id} value={d.heading} onChange={(e) => onChange(section.id, { heading: e.target.value })} />
            )}
          </Field>
          <Field label="Subheading">
            {({ id }) => (
              <Textarea
                id={id}
                rows={2}
                value={d.subheading}
                onChange={(e) => onChange(section.id, { subheading: e.target.value })}
              />
            )}
          </Field>
          <Field label="Direct email">
            {({ id }) => (
              <Input id={id} value={d.email} onChange={(e) => onChange(section.id, { email: e.target.value })} />
            )}
          </Field>
          <Field label="Submit button label">
            {({ id }) => (
              <Input
                id={id}
                value={d.buttonLabel}
                onChange={(e) => onChange(section.id, { buttonLabel: e.target.value })}
              />
            )}
          </Field>
        </div>
      );
    }

    case "footer": {
      const d = section.data;
      return (
        <div className="flex flex-col gap-3">
          <Field label="Brand name">
            {({ id }) => (
              <Input id={id} value={d.brand} onChange={(e) => onChange(section.id, { brand: e.target.value })} />
            )}
          </Field>
          <Field label="Tagline">
            {({ id }) => (
              <Input id={id} value={d.tagline} onChange={(e) => onChange(section.id, { tagline: e.target.value })} />
            )}
          </Field>
          <Field label="Copyright">
            {({ id }) => (
              <Input id={id} value={d.copyright} onChange={(e) => onChange(section.id, { copyright: e.target.value })} />
            )}
          </Field>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-muted)]">Footer links</span>
              <button
                type="button"
                onClick={() =>
                  onChange(section.id, { links: [...d.links, { label: "Link", href: "#top" }] })
                }
                className="text-xs font-medium text-brand-500 hover:underline"
              >
                + Add link
              </button>
            </div>
            {d.links.map((link, idx) => (
              <div key={idx} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-1.5">
                <Input
                  aria-label="Footer link label"
                  value={link.label}
                  onChange={(e) => {
                    const next = [...d.links];
                    next[idx] = { ...link, label: e.target.value };
                    onChange(section.id, { links: next });
                  }}
                />
                <Input
                  aria-label="Footer link URL"
                  value={link.href}
                  onChange={(e) => {
                    const next = [...d.links];
                    next[idx] = { ...link, href: e.target.value };
                    onChange(section.id, { links: next });
                  }}
                />
                <button
                  type="button"
                  aria-label="Remove footer link"
                  onClick={() => onChange(section.id, { links: d.links.filter((_, i) => i !== idx) })}
                  className="px-1.5 text-[var(--text-muted)] hover:text-brand-500"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>
      );
    }
  }
}
