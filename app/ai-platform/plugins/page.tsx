"use client";

import { useState } from "react";
import { Play, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAiPlatform } from "@/components/providers/AiPlatformProvider";
import {
  PLUGIN_COLLECTION_INDEX,
  runBuiltinPluginAction,
} from "@/lib/plugins/catalog";
import type {
  EcosystemPluginCategory,
  PluginAuthType,
  PluginHttpMethod,
  PluginManifest,
} from "@/lib/plugins/manifest";

export default function PluginManagerPage() {
  const {
    plugins,
    customPlugins,
    upsertPluginManifest,
    togglePluginEnabled,
    removeCustomPlugin,
    logPluginExecution,
  } = useAiPlatform();

  const [showBuilder, setShowBuilder] = useState(false);
  const [name, setName] = useState("");
  const [pluginId, setPluginId] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<EcosystemPluginCategory>("custom");
  const [baseUrl, setBaseUrl] = useState("https://api.github.com");
  const [endpoint, setEndpoint] = useState("/users/{{username}}");
  const [method, setMethod] = useState<PluginHttpMethod>("GET");
  const [authType, setAuthType] = useState<PluginAuthType>("none");
  const [headerName, setHeaderName] = useState("X-API-Key");
  const [inputSchemaJson, setInputSchemaJson] = useState(
    '{\n  "type": "object",\n  "properties": {\n    "username": { "type": "string", "description": "Username" }\n  },\n  "required": ["username"]\n}',
  );
  const [responseMappingJson, setResponseMappingJson] = useState(
    '{\n  "login": "login",\n  "publicRepos": "public_repos"\n}',
  );
  const [testArgsJson, setTestArgsJson] = useState('{"username": "vercel"}');
  const [testOutput, setTestOutput] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const buildCandidateManifest = (): PluginManifest | null => {
    try {
      const slug = (pluginId.trim() || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")).slice(0, 48);
      const inputSchema = JSON.parse(inputSchemaJson) as PluginManifest["actions"][0]["inputSchema"];
      const responseMapping = responseMappingJson.trim()
        ? (JSON.parse(responseMappingJson) as Record<string, string>)
        : undefined;
      const isWrite = method !== "GET";
      return {
        id: slug || "custom-plugin",
        name: name.trim() || "Custom REST Plugin",
        version: "1.0.0",
        description: description.trim() || "Custom REST API integration.",
        type: "rest-api",
        category,
        enabled: true,
        baseUrl: baseUrl.trim(),
        authentication: {
          type: authType,
          ...(authType === "api_key_header" ? { headerName: headerName.trim() || "X-API-Key" } : {}),
        },
        permissions: isWrite
          ? ["network:read", "network:write", "ai:tool-call"]
          : ["network:read", "ai:tool-call"],
        actions: [
          {
            id: "run",
            name: `${method} ${endpoint.trim() || "/"}`,
            description: description.trim() || "Execute custom REST endpoint.",
            method,
            endpoint: endpoint.trim().startsWith("/") ? endpoint.trim() : `/${endpoint.trim()}`,
            inputSchema,
            responseMapping,
            sensitive: isWrite,
          },
        ],
      };
    } catch {
      toast.error("Check your Input Schema or Response Mapping JSON syntax.");
      return null;
    }
  };

  const handleTest = async () => {
    const manifest = buildCandidateManifest();
    if (!manifest) return;
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(testArgsJson) as Record<string, unknown>;
    } catch {
      toast.error("Test arguments must be valid JSON.");
      return;
    }

    setTesting(true);
    setTestOutput(null);
    try {
      const res = await fetch(`/api/plugins/${encodeURIComponent(manifest.id)}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          manifest,
          actionId: "run",
          args,
          approved: method === "GET" ? false : true,
        }),
      });
      const json = (await res.json()) as { ok: boolean; durationMs?: number; error?: string; data?: unknown };
      setTestOutput(JSON.stringify(json, null, 2));
      await logPluginExecution({
        pluginId: manifest.id,
        pluginName: manifest.name,
        actionId: "run",
        method,
        status: json.ok ? "success" : "error",
        durationMs: json.durationMs ?? 0,
        sanitizedError: json.ok ? undefined : json.error,
      });
      if (json.ok) toast.success("Plugin test succeeded.");
      else toast.error(json.error ?? "Plugin test failed.");
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    const manifest = buildCandidateManifest();
    if (!manifest) return;
    setSaving(true);
    try {
      const res = await fetch("/api/plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(manifest),
      });
      const json = (await res.json()) as { ok: boolean; plugin?: PluginManifest; error?: string };
      if (!json.ok || !json.plugin) {
        toast.error(json.error ?? "Manifest validation failed.");
        return;
      }
      await upsertPluginManifest(json.plugin);
      toast.success(`Saved plugin "${json.plugin.name}".`);
      setShowBuilder(false);
      setName("");
      setPluginId("");
      setDescription("");
      setTestOutput(null);
    } finally {
      setSaving(false);
    }
  };

  const runQuickBuiltin = async (p: PluginManifest) => {
    const action = p.actions[0];
    if (!action) return;
    const sampleArgs: Record<string, unknown> =
      p.id === "builtin-calculator"
        ? { expression: "(14 + 6) * 2.5" }
        : p.id === "builtin-uuid-generator"
          ? { count: 2 }
          : p.id === "builtin-json-formatter"
            ? { json: '{"balu":true,"ecosystem":"ai"}' }
            : p.id === "builtin-url-parser"
              ? { url: "https://balutools.app/ai-platform?tab=plugins" }
              : {};
    const res = runBuiltinPluginAction(p.id, action.id, sampleArgs);
    await logPluginExecution({
      pluginId: p.id,
      pluginName: p.name,
      actionId: action.id,
      method: action.method,
      status: res.ok ? "success" : "error",
      durationMs: 1,
      sanitizedError: res.ok ? undefined : res.error,
    });
    if (res.ok) toast.success(`${p.name} executed locally.`);
    else toast.error(res.error);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Plugin Manager</h1>
          <p className="mt-1 text-sm text-ink-2">
            Build validated REST API plugins without touching source code, or toggle built-in browser-native plugins. Arbitrary JS/TS uploads are disabled for safety.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowBuilder((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600"
        >
          <Plus className="h-4 w-4" />
          Add Custom Plugin
        </button>
      </div>

      {showBuilder ? (
        <section className="rounded-xl border border-brand-500/30 bg-surface p-5">
          <div className="flex items-center justify-between border-b border-line pb-3">
            <h2 className="text-base font-semibold text-ink">Custom REST API Plugin Builder</h2>
            <button
              type="button"
              onClick={() => setShowBuilder(false)}
              className="text-xs text-ink-3 hover:text-ink"
            >
              Cancel
            </button>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-ink-2">Plugin Name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="GitHub User Check"
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-ink-2">Plugin ID (slug)</span>
              <input
                value={pluginId}
                onChange={(e) => setPluginId(e.target.value)}
                placeholder="github-user-check"
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-sm text-ink focus:border-brand-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs sm:col-span-2">
              <span className="font-medium text-ink-2">Description</span>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what this plugin does and when AI should call it."
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-ink-2">Base URL (HTTPS only)</span>
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-sm text-ink focus:border-brand-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-ink-2">Endpoint Path</span>
              <input
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-sm text-ink focus:border-brand-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-ink-2">HTTP Method</span>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as PluginHttpMethod)}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
              >
                <option value="GET">GET (read-only)</option>
                <option value="POST">POST (approval required)</option>
                <option value="PUT">PUT (approval required)</option>
                <option value="PATCH">PATCH (approval required)</option>
                <option value="DELETE">DELETE (approval required)</option>
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-ink-2">Category</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as EcosystemPluginCategory)}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
              >
                <option value="custom">Custom</option>
                <option value="developer">Developer</option>
                <option value="document">Document</option>
                <option value="utility">Utility</option>
                <option value="web">Web</option>
                <option value="ai">AI</option>
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-ink-2">Auth Type</span>
              <select
                value={authType}
                onChange={(e) => setAuthType(e.target.value as PluginAuthType)}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
              >
                <option value="none">None</option>
                <option value="bearer">Bearer Token (per-request)</option>
                <option value="api_key_header">API Key Header</option>
                <option value="basic">Basic Auth</option>
              </select>
            </label>
            {authType === "api_key_header" ? (
              <label className="space-y-1 text-xs">
                <span className="font-medium text-ink-2">Header Name</span>
                <input
                  value={headerName}
                  onChange={(e) => setHeaderName(e.target.value)}
                  className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-sm text-ink focus:border-brand-500 focus:outline-none"
                />
              </label>
            ) : null}
            <label className="space-y-1 text-xs">
              <span className="font-medium text-ink-2">Input Schema (JSON)</span>
              <textarea
                rows={4}
                value={inputSchemaJson}
                onChange={(e) => setInputSchemaJson(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface-2 p-2.5 font-mono text-xs text-ink focus:border-brand-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-ink-2">Response Mapping (JSON dot-paths)</span>
              <textarea
                rows={4}
                value={responseMappingJson}
                onChange={(e) => setResponseMappingJson(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface-2 p-2.5 font-mono text-xs text-ink focus:border-brand-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs sm:col-span-2">
              <span className="font-medium text-ink-2">Test Arguments (JSON)</span>
              <input
                value={testArgsJson}
                onChange={(e) => setTestArgsJson(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-xs text-ink focus:border-brand-500 focus:outline-none"
              />
            </label>
          </div>

          {testOutput ? (
            <pre className="mt-4 max-h-56 overflow-auto rounded-lg border border-line bg-surface-2/60 p-3 font-mono text-[11px] text-ink-2">
              {testOutput}
            </pre>
          ) : null}

          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => void handleTest()}
              disabled={testing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3.5 py-2 text-sm font-medium text-ink hover:border-line-strong disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              {testing ? "Testing…" : "Test Plugin"}
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save Plugin"}
            </button>
          </div>
        </section>
      ) : null}

      {/* Custom & Built-in Active Plugins */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-ink">
          Registered Plugins ({plugins.length})
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          {plugins.map((p) => {
            const isCustom = customPlugins.some((c) => c.id === p.id);
            return (
              <div
                key={p.id}
                className="flex flex-col justify-between rounded-xl border border-line bg-surface p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-ink">{p.name}</h3>
                      <p className="text-[11px] capitalize text-ink-3">
                        {p.type} · {p.category} · v{p.version}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void togglePluginEnabled(p.id)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                        p.enabled
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                          : "border-line bg-surface-2 text-ink-3"
                      }`}
                    >
                      {p.enabled ? "Enabled" : "Disabled"}
                    </button>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-ink-2">{p.description}</p>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5 text-[11px] text-ink-3">
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {p.permissions.join(", ")}
                  </span>
                  <div className="flex items-center gap-2">
                    {p.type === "builtin" ? (
                      <button
                        type="button"
                        onClick={() => void runQuickBuiltin(p)}
                        className="text-brand-400 hover:underline"
                      >
                        Quick Test
                      </button>
                    ) : null}
                    {isCustom ? (
                      <button
                        type="button"
                        onClick={() => {
                          void removeCustomPlugin(p.id);
                          toast.success("Custom plugin deleted.");
                        }}
                        className="text-red-400 hover:underline"
                        aria-label={`Delete ${p.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Initial Plugin Collection Index */}
      <section className="rounded-xl border border-line bg-surface p-5">
        <h2 className="text-sm font-semibold text-ink">Ecosystem Plugin Collection Roadmap</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PLUGIN_COLLECTION_INDEX.map((group) => (
            <div key={group.category} className="rounded-lg border border-line bg-surface-2/30 p-3.5">
              <h3 className="text-xs font-semibold text-ink">{group.label}</h3>
              <ul className="mt-2 space-y-1 text-xs text-ink-2">
                {group.items.map((item) => (
                  <li key={item}>• {item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
