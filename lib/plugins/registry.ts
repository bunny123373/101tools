export const BUILTIN_PLUGIN_IDS = [
  "web-search",
  "url-reader",
  "workspace-actions",
  "workflow-macros",
] as const;

export type BuiltinPluginId = (typeof BUILTIN_PLUGIN_IDS)[number];

export type PluginCategory = "ai" | "workspace" | "workflows" | "custom";

export interface BuiltinPlugin {
  id: BuiltinPluginId;
  name: string;
  tagline: string;
  description: string;
  category: Exclude<PluginCategory, "custom">;
  scopes: ("ai-chat" | "tools")[];
  defaultEnabled: boolean;
  actionLabel: string;
  actionHref?: string;
}

export type CustomPluginKind = "prompt" | "webhook";
export type CustomPluginOutputStyle = "docs" | "chat";
export type WebhookMethod = "GET" | "POST";

export interface CustomPlugin {
  id: string;
  name: string;
  description: string;
  kind: CustomPluginKind;
  enabled: boolean;
  slashCommand?: string;
  promptInstruction?: string;
  outputStyle?: CustomPluginOutputStyle;
  webhookUrl?: string;
  webhookMethod?: WebhookMethod;
  /** Stored as bounded "Header-Name: value" lines (max 6). */
  webhookHeaders?: string[];
  webhookBodyTemplate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomPluginDraft {
  name: string;
  description: string;
  kind: CustomPluginKind;
  enabled?: boolean;
  slashCommand?: string;
  promptInstruction?: string;
  outputStyle?: CustomPluginOutputStyle;
  webhookUrl?: string;
  webhookMethod?: WebhookMethod;
  webhookHeaders?: string[];
  webhookBodyTemplate?: string;
}

export interface WorkflowMacro {
  id: "webpage-research-brief" | "notes-to-action-plan" | "json-to-report" | "meeting-prep-brief";
  name: string;
  description: string;
  inputKind: "url" | "text" | "json" | "calendar";
  inputLabel: string;
  inputPlaceholder: string;
  steps: readonly string[];
  aiTask: "summarizer" | "text-generator" | "rewriter";
  systemInstruction: string;
  refineInstruction: string;
  defaultOutputTitle: string;
}

export const PLUGIN_LIMITS = {
  maxCustomPlugins: 40,
  nameMax: 80,
  descriptionMax: 280,
  slashCommandMax: 24,
  slashCommandPattern: "^[a-z0-9][a-z0-9-]{0,23}$",
  promptInstructionMax: 3000,
  webhookUrlMax: 500,
  webhookHeadersMax: 6,
  webhookHeaderLineMax: 300,
  webhookBodyTemplateMax: 2000,
} as const;

export const SLASH_COMMAND_RE = new RegExp(PLUGIN_LIMITS.slashCommandPattern);

export const BUILTIN_PLUGINS: readonly BuiltinPlugin[] = [
  {
    id: "web-search",
    name: "Live Web Search",
    tagline: "Real-time web answers with verified clickable sources",
    description:
      "Grounds AI Chat responses in live Google Search results and displays clickable source citations beneath every researched reply.",
    category: "ai",
    scopes: ["ai-chat"],
    defaultEnabled: true,
    actionLabel: "Open in AI Chat",
    actionHref: "/tools/ai/chat",
  },
  {
    id: "url-reader",
    name: "Webpage & URL Reader",
    tagline: "Read, summarize, and analyze any public webpage URL",
    description:
      "Lets AI Chat inspect pasted https:// URLs directly or extract clean article text from any public webpage via the Read URL picker.",
    category: "ai",
    scopes: ["ai-chat", "tools"],
    defaultEnabled: true,
    actionLabel: "Read a webpage",
  },
  {
    id: "workspace-actions",
    name: "Google Workspace Smart Actions",
    tagline: "One-tap Drive, Gmail, Calendar, and Docs actions in AI Chat",
    description:
      "Adds a quick Workspace bar inside AI Chat to pull files, emails, or upcoming meetings and save outputs straight to Docs or Calendar with confirmation.",
    category: "workspace",
    scopes: ["ai-chat", "tools"],
    defaultEnabled: true,
    actionLabel: "Use in AI Chat",
    actionHref: "/tools/ai/chat",
  },
  {
    id: "workflow-macros",
    name: "Chained Tool Workflow Macros",
    tagline: "Multi-step recipes combining local utilities, AI, and exports",
    description:
      "Run guided multi-step pipelines—such as Webpage Research Brief, Notes to Action Plan, JSON Report, and Meeting Prep—and export directly to Docs or Calendar.",
    category: "workflows",
    scopes: ["tools", "ai-chat"],
    defaultEnabled: true,
    actionLabel: "Run a macro",
  },
] as const;

export const DEFAULT_ENABLED_BUILTIN_IDS: BuiltinPluginId[] = BUILTIN_PLUGINS.filter(
  (plugin) => plugin.defaultEnabled,
).map((plugin) => plugin.id);

export const WORKFLOW_MACROS: readonly WorkflowMacro[] = [
  {
    id: "webpage-research-brief",
    name: "Webpage Research Brief",
    description:
      "Fetch a public article or documentation page, extract its readable text, and compile an executive research brief ready for Google Docs.",
    inputKind: "url",
    inputLabel: "Public webpage URL",
    inputPlaceholder: "https://example.com/article",
    steps: [
      "Fetch & extract readable webpage text",
      "Synthesize key findings & data points",
      "Compile executive brief & action steps",
    ],
    aiTask: "summarizer",
    systemInstruction:
      "Analyze this extracted webpage text and extract structured facts, core claims, numbers/metrics, and key takeaways in clean bullet points.",
    refineInstruction:
      "Transform these structured findings into a polished, publication-ready brief in Markdown with `# Title`, Executive Summary, Key Findings, Notable Data & Evidence, and Recommended Next Steps.",
    defaultOutputTitle: "Webpage Research Brief",
  },
  {
    id: "notes-to-action-plan",
    name: "Notes to Action Plan & Calendar",
    description:
      "Clean rough meeting notes, structure owners and milestones, and produce a calendar-ready follow-up plan.",
    inputKind: "text",
    inputLabel: "Raw meeting notes or rough thoughts",
    inputPlaceholder: "Paste messy notes, bullet fragments, or transcript excerpts…",
    steps: [
      "Normalize & deduplicate notes locally",
      "Extract decisions, owners & blockers",
      "Format prioritized plan & follow-up schedule",
    ],
    aiTask: "text-generator",
    systemInstruction:
      "Parse these cleaned notes into raw decisions, named action items, unresolved blockers, and suggested deadlines.",
    refineInstruction:
      "Refine these extracted items into an executive `# Meeting Action Plan` with Summary, Priority Action Items (table or bulleted with Owner / Deadline), Open Questions, and Suggested Next Calendar Check-in.",
    defaultOutputTitle: "Meeting Action Plan",
  },
  {
    id: "json-to-report",
    name: "JSON Data to Executive Report",
    description:
      "Validate and profile a JSON payload locally, analyze trends and anomalies, and format an executive report.",
    inputKind: "json",
    inputLabel: "JSON payload",
    inputPlaceholder: '[{"region": "North", "revenue": 42500, "growth": 0.18}]',
    steps: [
      "Validate & profile JSON structure locally",
      "Identify trends, metrics & outliers",
      "Format stakeholder report with tables",
    ],
    aiTask: "text-generator",
    systemInstruction:
      "Analyze the statistical patterns, notable totals/averages, field distributions, and outliers inside this JSON dataset.",
    refineInstruction:
      "Turn this analysis into a concise stakeholder report in Markdown with `# Data Report`, Executive Summary, Key Metrics Table, Anomalies & Risks, and Next Steps.",
    defaultOutputTitle: "JSON Data Report",
  },
  {
    id: "meeting-prep-brief",
    name: "Meeting Prep from Calendar & Notes",
    description:
      "Pull your next Google Calendar event, identify key goals and open risks, and compile a time-blocked prep agenda.",
    inputKind: "calendar",
    inputLabel: "Additional context or goals (optional)",
    inputPlaceholder: "Add extra context, questions to ask, or decisions you want from this meeting…",
    steps: [
      "Load Google Calendar event & goals",
      "Analyze stakeholder goals & open topics",
      "Draft time-blocked agenda & prep checklist",
    ],
    aiTask: "text-generator",
    systemInstruction:
      "Identify the core meeting objective, key attendee priorities, potential risks or blind spots, and critical questions that need answers.",
    refineInstruction:
      "Synthesize this analysis into a crisp `# Meeting Prep Brief` with Meeting Objective, Time-Blocked Agenda, Key Talking Points & Questions, and Pre-Read Checklist.",
    defaultOutputTitle: "Meeting Prep Brief",
  },
] as const;

export function isBuiltinPluginId(value: string): value is BuiltinPluginId {
  return (BUILTIN_PLUGIN_IDS as readonly string[]).includes(value);
}

export function sanitizeSlashCommand(raw: string | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/^\/+/, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, PLUGIN_LIMITS.slashCommandMax);
}

export function sanitizeWebhookHeaders(raw: string[] | undefined): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const line of raw) {
    if (typeof line !== "string") continue;
    const trimmed = line.trim().slice(0, PLUGIN_LIMITS.webhookHeaderLineMax);
    const colon = trimmed.indexOf(":");
    if (colon <= 0) continue;
    const key = trimmed.slice(0, colon).trim();
    const val = trimmed.slice(colon + 1).trim();
    if (!key || !/^[a-zA-Z0-9-]+$/.test(key) || !val) continue;
    out.push(`${key}: ${val}`);
    if (out.length >= PLUGIN_LIMITS.webhookHeadersMax) break;
  }
  return out;
}
