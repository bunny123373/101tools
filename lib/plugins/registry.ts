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
      "Synthesize structured brief with Gemini",
      "Copy, download, or export to Google Docs",
    ],
    aiTask: "summarizer",
    systemInstruction:
      "Create a clear, publication-ready research brief in Markdown with `# Title`, an Executive Summary, Key Findings (bulleted), Notable Data or Quotes, and Recommended Next Steps.",
    defaultOutputTitle: "Webpage Research Brief",
  },
  {
    id: "notes-to-action-plan",
    name: "Notes to Action Plan & Calendar",
    description:
      "Clean rough meeting notes, extract owners and next steps, and schedule the follow-up straight onto your Google Calendar.",
    inputKind: "text",
    inputLabel: "Raw meeting notes or rough thoughts",
    inputPlaceholder: "Paste messy notes, bullet fragments, or transcript excerpts…",
    steps: [
      "Normalize whitespace & deduplicate lines locally",
      "Extract priorities, owners, and timeline with Gemini",
      "Save to Google Docs or schedule in Google Calendar",
    ],
    aiTask: "text-generator",
    systemInstruction:
      "Turn these rough notes into a crisp Action Plan with `# Meeting Action Plan`, Key Decisions, Action Items (Owner / Task / Suggested Timing), and Open Questions.",
    defaultOutputTitle: "Meeting Action Plan",
  },
  {
    id: "json-to-report",
    name: "JSON Data to Executive Report",
    description:
      "Validate and profile a JSON payload locally (record count, keys, nesting), then generate a clear stakeholder summary.",
    inputKind: "json",
    inputLabel: "JSON payload",
    inputPlaceholder: '[{"region": "North", "revenue": 42500, "growth": 0.18}]',
    steps: [
      "Validate & profile JSON structure locally",
      "Generate narrative insights & highlights with Gemini",
      "Copy or export formatted report to Google Docs",
    ],
    aiTask: "text-generator",
    systemInstruction:
      "Write a concise stakeholder report summarizing this JSON dataset. Include `# Data Report`, Key Metrics & Patterns, Anomalies or Risks, and Recommendations. Use Markdown tables when helpful.",
    defaultOutputTitle: "JSON Data Report",
  },
  {
    id: "meeting-prep-brief",
    name: "Meeting Prep from Calendar & Notes",
    description:
      "Pull your next upcoming Google Calendar event (or enter details manually) and generate a focused agenda, talking points, and prep checklist.",
    inputKind: "calendar",
    inputLabel: "Additional context or goals (optional)",
    inputPlaceholder: "Add extra context, questions to ask, or decisions you want from this meeting…",
    steps: [
      "Load upcoming Google Calendar event context",
      "Draft structured agenda & prep checklist with Gemini",
      "Save brief to Google Docs or add follow-up event",
    ],
    aiTask: "text-generator",
    systemInstruction:
      "Prepare a crisp pre-meeting brief with `# Meeting Prep Brief`, Objective, Suggested Agenda (with time blocks), Key Talking Points & Questions, and Pre-Read Checklist.",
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
