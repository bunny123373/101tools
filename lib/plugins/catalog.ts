import type { EcosystemPluginCategory, PluginManifest } from "./manifest";

/**
 * Curated Initial Plugin Collection:
 * - Built-in plugins execute locally in the browser with zero external calls where possible.
 * - REST API plugins point to verified public APIs with strict HTTPS manifests.
 * - Marketplace items showcase future reviewed/signed SDK architecture (no auto-execution).
 */

export interface MarketplacePluginPreview {
  id: string;
  name: string;
  category: EcosystemPluginCategory;
  type: "rest-api" | "builtin" | "sdk-future";
  version: string;
  author: string;
  description: string;
  permissions: string[];
  rateLimitNote: string;
  manifest?: PluginManifest;
  status: "available" | "coming_soon";
}

export const BUILTIN_ECOSYSTEM_PLUGINS: readonly PluginManifest[] = [
  {
    id: "builtin-calculator",
    name: "Calculator",
    version: "1.0.0",
    description: "Safe arithmetic expression evaluator (+, -, *, /, ^, parentheses). Zero dynamic code execution.",
    type: "builtin",
    category: "utility",
    enabled: true,
    authentication: { type: "none" },
    permissions: ["local:compute", "ai:tool-call"],
    author: "Balu Tools",
    verified: true,
    actions: [
      {
        id: "evaluate",
        name: "Evaluate Expression",
        description: "Compute basic arithmetic expressions locally.",
        method: "GET",
        endpoint: "/local/calculator",
        inputSchema: {
          type: "object",
          properties: {
            expression: { type: "string", description: "Math expression like (12 + 8) * 3.5" },
          },
          required: ["expression"],
        },
        sensitive: false,
      },
    ],
  },
  {
    id: "builtin-json-formatter",
    name: "JSON Formatter",
    version: "1.0.0",
    description: "Validate, pretty-print, and inspect keys of JSON payloads locally.",
    type: "builtin",
    category: "developer",
    enabled: true,
    authentication: { type: "none" },
    permissions: ["local:compute", "ai:tool-call"],
    author: "Balu Tools",
    verified: true,
    actions: [
      {
        id: "format",
        name: "Format JSON",
        description: "Format and validate a JSON string.",
        method: "GET",
        endpoint: "/local/json-format",
        inputSchema: {
          type: "object",
          properties: {
            json: { type: "string", description: "Raw JSON text" },
          },
          required: ["json"],
        },
        sensitive: false,
      },
    ],
  },
  {
    id: "builtin-url-parser",
    name: "URL Parser",
    version: "1.0.0",
    description: "Break any URL into protocol, host, path, query parameters, and hash.",
    type: "builtin",
    category: "developer",
    enabled: true,
    authentication: { type: "none" },
    permissions: ["local:compute", "ai:tool-call"],
    author: "Balu Tools",
    verified: true,
    actions: [
      {
        id: "parse",
        name: "Parse URL",
        description: "Extract structured URL components.",
        method: "GET",
        endpoint: "/local/url-parse",
        inputSchema: {
          type: "object",
          properties: {
            url: { type: "string", description: "Full URL to inspect" },
          },
          required: ["url"],
        },
        sensitive: false,
      },
    ],
  },
  {
    id: "builtin-uuid-generator",
    name: "UUID Generator",
    version: "1.0.0",
    description: "Generate cryptographically random UUID v4 identifiers locally.",
    type: "builtin",
    category: "utility",
    enabled: true,
    authentication: { type: "none" },
    permissions: ["local:compute", "ai:tool-call"],
    author: "Balu Tools",
    verified: true,
    actions: [
      {
        id: "generate",
        name: "Generate UUIDs",
        description: "Generate 1 to 20 random UUID v4 values.",
        method: "GET",
        endpoint: "/local/uuid",
        inputSchema: {
          type: "object",
          properties: {
            count: { type: "number", description: "Number of UUIDs (1-20)", default: 1 },
          },
        },
        sensitive: false,
      },
    ],
  },
  {
    id: "builtin-base64",
    name: "Base64 Encoder / Decoder",
    version: "1.0.0",
    description: "Encode or decode UTF-8 text to/from Base64 entirely in the browser.",
    type: "builtin",
    category: "utility",
    enabled: true,
    authentication: { type: "none" },
    permissions: ["local:compute", "ai:tool-call"],
    author: "Balu Tools",
    verified: true,
    actions: [
      {
        id: "transform",
        name: "Encode or Decode Base64",
        description: "Convert text to Base64 or back.",
        method: "GET",
        endpoint: "/local/base64",
        inputSchema: {
          type: "object",
          properties: {
            mode: { type: "string", description: "encode or decode", enum: ["encode", "decode"], default: "encode" },
            text: { type: "string", description: "Input text" },
          },
          required: ["text"],
        },
        sensitive: false,
      },
    ],
  },
  {
    id: "builtin-url-codec",
    name: "URL Encoder / Decoder",
    version: "1.0.0",
    description: "Safely percent-encode or decode URI components locally.",
    type: "builtin",
    category: "utility",
    enabled: true,
    authentication: { type: "none" },
    permissions: ["local:compute", "ai:tool-call"],
    author: "Balu Tools",
    verified: true,
    actions: [
      {
        id: "transform",
        name: "Encode or Decode URL",
        description: "Percent-encode or decode a string.",
        method: "GET",
        endpoint: "/local/url-codec",
        inputSchema: {
          type: "object",
          properties: {
            mode: { type: "string", enum: ["encode", "decode"], default: "encode" },
            text: { type: "string", description: "Input string" },
          },
          required: ["text"],
        },
        sensitive: false,
      },
    ],
  },
  {
    id: "builtin-json-csv",
    name: "JSON ↔ CSV Converter",
    version: "1.0.0",
    description: "Convert flat JSON arrays to CSV or parse CSV rows into JSON objects locally.",
    type: "builtin",
    category: "document",
    enabled: true,
    authentication: { type: "none" },
    permissions: ["local:compute", "ai:tool-call"],
    author: "Balu Tools",
    verified: true,
    actions: [
      {
        id: "convert",
        name: "Convert JSON or CSV",
        description: "Switch structured data between JSON and CSV.",
        method: "GET",
        endpoint: "/local/json-csv",
        inputSchema: {
          type: "object",
          properties: {
            direction: { type: "string", enum: ["json-to-csv", "csv-to-json"], default: "json-to-csv" },
            data: { type: "string", description: "JSON array or CSV content" },
          },
          required: ["data"],
        },
        sensitive: false,
      },
    ],
  },
  {
    id: "builtin-date-converter",
    name: "Date & Timestamp Converter",
    version: "1.0.0",
    description: "Convert Unix timestamps, ISO strings, and human dates to UTC and local formats.",
    type: "builtin",
    category: "utility",
    enabled: true,
    authentication: { type: "none" },
    permissions: ["local:compute", "ai:tool-call"],
    author: "Balu Tools",
    verified: true,
    actions: [
      {
        id: "convert",
        name: "Convert Date",
        description: "Convert a date string or Unix timestamp.",
        method: "GET",
        endpoint: "/local/date",
        inputSchema: {
          type: "object",
          properties: {
            value: { type: "string", description: "ISO date, natural date, or Unix timestamp" },
          },
          required: ["value"],
        },
        sensitive: false,
      },
    ],
  },
  {
    id: "builtin-regex-tester",
    name: "Regex Tester",
    version: "1.0.0",
    description: "Test regular expressions against sample text with bounded execution.",
    type: "builtin",
    category: "developer",
    enabled: true,
    authentication: { type: "none" },
    permissions: ["local:compute", "ai:tool-call"],
    author: "Balu Tools",
    verified: true,
    actions: [
      {
        id: "test",
        name: "Test Regex",
        description: "Find matches for a regex pattern in text.",
        method: "GET",
        endpoint: "/local/regex",
        inputSchema: {
          type: "object",
          properties: {
            pattern: { type: "string", description: "Regex pattern (max 120 chars)" },
            flags: { type: "string", description: "Regex flags (g, i, m)", default: "gi" },
            text: { type: "string", description: "Sample text to test against" },
          },
          required: ["pattern", "text"],
        },
        sensitive: false,
      },
    ],
  },
  {
    id: "builtin-robots-txt",
    name: "Robots.txt Generator",
    version: "1.0.0",
    description: "Generate clean robots.txt files with optional sitemap and disallow rules.",
    type: "builtin",
    category: "web",
    enabled: true,
    authentication: { type: "none" },
    permissions: ["local:compute", "ai:tool-call"],
    author: "Balu Tools",
    verified: true,
    actions: [
      {
        id: "generate",
        name: "Generate robots.txt",
        description: "Create a robots.txt configuration.",
        method: "GET",
        endpoint: "/local/robots",
        inputSchema: {
          type: "object",
          properties: {
            sitemapUrl: { type: "string", description: "Optional sitemap URL" },
            disallow: { type: "string", description: "Comma-separated paths to disallow", default: "/admin,/api" },
          },
        },
        sensitive: false,
      },
    ],
  },
];

export const VERIFIED_REST_PLUGIN_TEMPLATES: readonly PluginManifest[] = [
  {
    id: "github-public-lookup",
    name: "GitHub Lookup",
    version: "1.0.0",
    description: "Search public GitHub repositories and look up public developer profiles (60 req/hr unauthenticated).",
    type: "rest-api",
    category: "developer",
    enabled: false,
    baseUrl: "https://api.github.com",
    authentication: { type: "none" },
    headers: { Accept: "application/vnd.github+json" },
    permissions: ["network:read", "ai:tool-call"],
    author: "Balu Tools (Verified Public API)",
    verified: true,
    actions: [
      {
        id: "search-repos",
        name: "Search Repositories",
        description: "Search public GitHub repositories by keyword.",
        method: "GET",
        endpoint: "/search/repositories",
        queryParams: { q: "{{query}}", per_page: "5" },
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "Search keywords (e.g. nextjs tailwind)" },
          },
          required: ["query"],
        },
        responseMapping: {
          totalCount: "total_count",
          topRepo: "items[0].full_name",
          topRepoUrl: "items[0].html_url",
          topRepoStars: "items[0].stargazers_count",
          topRepoDescription: "items[0].description",
        },
        sensitive: false,
      },
      {
        id: "get-user",
        name: "Get GitHub User",
        description: "Retrieve public profile info for a GitHub username.",
        method: "GET",
        endpoint: "/users/{{username}}",
        inputSchema: {
          type: "object",
          properties: {
            username: { type: "string", description: "GitHub username" },
          },
          required: ["username"],
        },
        responseMapping: {
          login: "login",
          name: "name",
          bio: "bio",
          publicRepos: "public_repos",
          followers: "followers",
          profileUrl: "html_url",
        },
        sensitive: false,
      },
    ],
  },
  {
    id: "weather-lookup",
    name: "Weather Lookup (Open-Meteo)",
    version: "1.0.0",
    description: "Retrieve current weather for coordinates using the free Open-Meteo public API (no key required).",
    type: "rest-api",
    category: "web",
    enabled: false,
    baseUrl: "https://api.open-meteo.com/v1",
    authentication: { type: "none" },
    permissions: ["network:read", "ai:tool-call"],
    author: "Balu Tools (Verified Public API)",
    verified: true,
    actions: [
      {
        id: "get-weather",
        name: "Get Weather",
        description: "Get current temperature, wind speed, and humidity by latitude/longitude.",
        method: "GET",
        endpoint: "/forecast",
        queryParams: {
          latitude: "{{latitude}}",
          longitude: "{{longitude}}",
          current: "temperature_2m,relative_humidity_2m,wind_speed_10m",
        },
        inputSchema: {
          type: "object",
          properties: {
            latitude: { type: "number", description: "Latitude (e.g. 17.385)" },
            longitude: { type: "number", description: "Longitude (e.g. 78.4867)" },
          },
          required: ["latitude", "longitude"],
        },
        responseMapping: {
          latitude: "latitude",
          longitude: "longitude",
          temperatureC: "current.temperature_2m",
          humidityPct: "current.relative_humidity_2m",
          windSpeedKmh: "current.wind_speed_10m",
          observedAt: "current.time",
        },
        sensitive: false,
      },
    ],
  },
];

export const PLUGIN_COLLECTION_INDEX: readonly {
  category: EcosystemPluginCategory;
  label: string;
  items: readonly string[];
}[] = [
  {
    category: "developer",
    label: "Developer Plugins",
    items: [
      "GitHub Repository Search",
      "GitHub User Lookup",
      "REST API Tester",
      "JSON Formatter",
      "XML Formatter",
      "YAML Formatter",
      "SQL Formatter",
      "Regex Tester",
      "Code Explanation",
      "URL Parser",
    ],
  },
  {
    category: "document",
    label: "Document Plugins",
    items: [
      "PDF Text Extraction",
      "DOCX Text Extraction",
      "CSV Reader",
      "JSON to CSV",
      "CSV to JSON",
      "Markdown Converter",
      "Document Metadata",
    ],
  },
  {
    category: "utility",
    label: "Utility Plugins",
    items: [
      "Calculator",
      "Unit Converter",
      "QR Code Generator",
      "UUID Generator",
      "Hash Generator",
      "Base64 Encoder",
      "URL Encoder",
      "Date Converter",
      "Cron Generator",
    ],
  },
  {
    category: "web",
    label: "Web Plugins",
    items: [
      "Weather Lookup",
      "IP Lookup",
      "DNS Lookup",
      "HTTP Status Lookup",
      "Website Metadata",
      "Robots.txt Generator",
      "Sitemap Generator",
    ],
  },
  {
    category: "ai",
    label: "AI Plugins",
    items: [
      "AI Code Assistant",
      "AI Error Explainer",
      "AI SQL Assistant",
      "AI Regex Generator",
      "AI Documentation Generator",
      "AI Text Summarizer",
      "AI Translation",
    ],
  },
] as const;

export const MARKETPLACE_PREVIEWS: readonly MarketplacePluginPreview[] = [
  ...VERIFIED_REST_PLUGIN_TEMPLATES.map((m) => ({
    id: m.id,
    name: m.name,
    category: m.category,
    type: m.type,
    version: m.version,
    author: m.author ?? "Balu Tools",
    description: m.description,
    permissions: m.permissions,
    rateLimitNote: m.id === "github-public-lookup" ? "GitHub public API: 60 req/hr without token" : "Open-Meteo non-commercial free tier",
    manifest: m,
    status: "available" as const,
  })),
  ...BUILTIN_ECOSYSTEM_PLUGINS.slice(0, 4).map((m) => ({
    id: m.id,
    name: m.name,
    category: m.category,
    type: m.type,
    version: m.version,
    author: m.author ?? "Balu Tools",
    description: m.description,
    permissions: m.permissions,
    rateLimitNote: "Runs 100% locally in your browser",
    manifest: m,
    status: "available" as const,
  })),
  {
    id: "sdk-notion-future",
    name: "Signed SDK Connectors (Roadmap)",
    category: "document",
    type: "sdk-future",
    version: "0.1.0",
    author: "Balu Tools Architecture",
    description: "Future sandboxed TypeScript SDK for reviewed third-party integrations. Arbitrary uploaded JS execution is intentionally disabled.",
    permissions: ["network:read", "network:write (approval required)"],
    rateLimitNote: "Architecture preview — requires security review before activation",
    status: "coming_soon",
  },
  {
    id: "sdk-ollama-bridge",
    name: "Local Ollama Bridge (Roadmap)",
    category: "ai",
    type: "sdk-future",
    version: "0.1.0",
    author: "Balu Tools Architecture",
    description: "Future local-first bridge for offline developer models without sending prompts over the public internet.",
    permissions: ["local:compute"],
    rateLimitNote: "Architecture preview — coming in a future desktop companion",
    status: "coming_soon",
  },
];

/* ------------------------------------------------------------------ */
/*  Safe Browser-Native Built-in Executor (NO eval / NO new Function)  */
/* ------------------------------------------------------------------ */

function safeEvalArithmetic(expr: string): number {
  const cleaned = expr.replace(/\s+/g, "");
  if (!/^[0-9+\-*/().^]+$/.test(cleaned) || cleaned.length > 120) {
    throw new Error("Expression may only contain digits, +, -, *, /, ^, and parentheses.");
  }

  let pos = 0;

  function parseExpression(): number {
    let left = parseTerm();
    while (pos < cleaned.length && (cleaned[pos] === "+" || cleaned[pos] === "-")) {
      const op = cleaned[pos++];
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (pos < cleaned.length && (cleaned[pos] === "*" || cleaned[pos] === "/")) {
      const op = cleaned[pos++];
      const right = parsePower();
      if (op === "/") {
        if (right === 0) throw new Error("Division by zero.");
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  }

  function parsePower(): number {
    const base = parseFactor();
    if (pos < cleaned.length && cleaned[pos] === "^") {
      pos += 1;
      const exp = parsePower();
      if (Math.abs(exp) > 100) throw new Error("Exponent out of safe range.");
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseFactor(): number {
    if (cleaned[pos] === "+") {
      pos += 1;
      return parseFactor();
    }
    if (cleaned[pos] === "-") {
      pos += 1;
      return -parseFactor();
    }
    if (cleaned[pos] === "(") {
      pos += 1;
      const val = parseExpression();
      if (cleaned[pos] !== ")") throw new Error("Unbalanced parentheses.");
      pos += 1;
      return val;
    }
    const start = pos;
    while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos]!)) pos += 1;
    const token = cleaned.slice(start, pos);
    const num = Number(token);
    if (!token || !Number.isFinite(num)) throw new Error("Invalid number in expression.");
    return num;
  }

  const result = parseExpression();
  if (pos !== cleaned.length || !Number.isFinite(result)) {
    throw new Error("Could not parse math expression.");
  }
  return result;
}

export function runBuiltinPluginAction(
  pluginId: string,
  actionId: string,
  args: Record<string, unknown>,
): { ok: true; data: unknown } | { ok: false; error: string } {
  try {
    if (pluginId === "builtin-calculator" && actionId === "evaluate") {
      const expr = String(args.expression ?? "");
      return { ok: true, data: { expression: expr, result: safeEvalArithmetic(expr) } };
    }
    if (pluginId === "builtin-json-formatter" && actionId === "format") {
      const parsed = JSON.parse(String(args.json ?? "")) as unknown;
      return {
        ok: true,
        data: {
          formatted: JSON.stringify(parsed, null, 2),
          type: Array.isArray(parsed) ? "array" : typeof parsed,
          keys: parsed && typeof parsed === "object" && !Array.isArray(parsed) ? Object.keys(parsed) : [],
        },
      };
    }
    if (pluginId === "builtin-url-parser" && actionId === "parse") {
      const u = new URL(String(args.url ?? ""));
      return {
        ok: true,
        data: {
          protocol: u.protocol,
          host: u.host,
          pathname: u.pathname,
          hash: u.hash,
          params: Object.fromEntries(u.searchParams.entries()),
        },
      };
    }
    if (pluginId === "builtin-uuid-generator" && actionId === "generate") {
      const count = Math.min(20, Math.max(1, Math.floor(Number(args.count ?? 1))));
      const uuids = Array.from({ length: count }, () => crypto.randomUUID());
      return { ok: true, data: { count, uuids } };
    }
    if (pluginId === "builtin-base64" && actionId === "transform") {
      const mode = String(args.mode ?? "encode");
      const text = String(args.text ?? "");
      if (mode === "decode") {
        const binary = atob(text);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        return { ok: true, data: { mode, output: new TextDecoder().decode(bytes) } };
      }
      const bytes = new TextEncoder().encode(text);
      let binary = "";
      bytes.forEach((b) => {
        binary += String.fromCharCode(b);
      });
      return { ok: true, data: { mode, output: btoa(binary) } };
    }
    if (pluginId === "builtin-url-codec" && actionId === "transform") {
      const mode = String(args.mode ?? "encode");
      const text = String(args.text ?? "");
      return {
        ok: true,
        data: { mode, output: mode === "decode" ? decodeURIComponent(text) : encodeURIComponent(text) },
      };
    }
    if (pluginId === "builtin-json-csv" && actionId === "convert") {
      const direction = String(args.direction ?? "json-to-csv");
      const data = String(args.data ?? "").trim();
      if (direction === "json-to-csv") {
        const rows = JSON.parse(data) as Record<string, unknown>[];
        if (!Array.isArray(rows) || rows.length === 0) {
          return { ok: false, error: "Provide a non-empty JSON array of objects." };
        }
        const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r ?? {}))));
        const escape = (v: unknown) => {
          const s = v === null || v === undefined ? "" : String(v);
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        const lines = [headers.join(","), ...rows.map((r) => headers.map((h) => escape(r?.[h])).join(","))];
        return { ok: true, data: { output: lines.join("\n"), rowCount: rows.length } };
      }
      const lines = data.split(/\r?\n/).filter(Boolean);
      if (lines.length < 2) return { ok: false, error: "CSV needs a header row and at least one data row." };
      const headers = lines[0]!.split(",").map((h) => h.trim());
      const objects = lines.slice(1).map((line) => {
        const vals = line.split(",").map((v) => v.trim());
        const obj: Record<string, string> = {};
        headers.forEach((h, idx) => {
          obj[h] = vals[idx] ?? "";
        });
        return obj;
      });
      return { ok: true, data: { output: JSON.stringify(objects, null, 2), rowCount: objects.length } };
    }
    if (pluginId === "builtin-date-converter" && actionId === "convert") {
      const raw = String(args.value ?? "").trim();
      const num = Number(raw);
      const date = Number.isFinite(num) && raw !== ""
        ? new Date(raw.length <= 10 ? num * 1000 : num)
        : new Date(raw);
      if (Number.isNaN(date.getTime())) return { ok: false, error: "Unrecognized date or timestamp." };
      return {
        ok: true,
        data: {
          iso: date.toISOString(),
          utc: date.toUTCString(),
          unixSeconds: Math.floor(date.getTime() / 1000),
          unixMs: date.getTime(),
        },
      };
    }
    if (pluginId === "builtin-regex-tester" && actionId === "test") {
      const pattern = String(args.pattern ?? "").slice(0, 120);
      const flags = String(args.flags ?? "gi").replace(/[^gimsuy]/g, "");
      const text = String(args.text ?? "").slice(0, 10_000);
      const regex = new RegExp(pattern, flags.includes("g") ? flags : `${flags}g`);
      const matches = Array.from(text.matchAll(regex)).slice(0, 50).map((m) => m[0]);
      return { ok: true, data: { pattern, flags, count: matches.length, matches } };
    }
    if (pluginId === "builtin-robots-txt" && actionId === "generate") {
      const disallowList = String(args.disallow ?? "/admin,/api")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const sitemapUrl = String(args.sitemapUrl ?? "").trim();
      const lines = ["User-agent: *", ...disallowList.map((p) => `Disallow: ${p.startsWith("/") ? p : `/${p}`}`)];
      if (sitemapUrl) lines.push("", `Sitemap: ${sitemapUrl}`);
      return { ok: true, data: { output: lines.join("\n") } };
    }
    return { ok: false, error: `Unknown built-in action: ${pluginId}/${actionId}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Built-in plugin failed." };
  }
}
