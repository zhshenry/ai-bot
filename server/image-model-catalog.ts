import { keySafeUrl } from "./provider-key-check.ts";

export interface OpenRouterModelList {
  source: "openrouter" | "builtin";
  models: Array<{ id: string; name: string; group: "recommended" | "more"; api: "image" }>;
}

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function createOpenRouterModelCatalog(deps: {
  fetch?: typeof fetch;
  now?: () => number;
  output: "image";
  curated: ReadonlyArray<{ id: string; name: string }>;
}) {
  const now = deps.now ?? Date.now;
  const fallback = (): OpenRouterModelList => ({ source: "builtin", models: deps.curated.map(model => ({ ...model, group: "recommended", api: "image" })) });
  const cache = new Map<string, { until: number; value: OpenRouterModelList }>();
  return {
    async load(baseUrl?: string | null): Promise<OpenRouterModelList> {
      const endpoint = keySafeUrl(baseUrl?.trim() || "https://openrouter.ai/api/v1", "models");
      if (!endpoint) return fallback();
      endpoint.searchParams.set("output_modalities", "image");
      const cached = cache.get(endpoint.href);
      if (cached && cached.until > now()) return cached.value;
      let value = fallback();
      try {
        const response = await (deps.fetch ?? fetch)(endpoint, {
          headers: { accept: "application/json" }, signal: AbortSignal.timeout(3_000), redirect: "error",
        });
        if (response.ok) {
          const body: unknown = await response.json();
          const found = new Map<string, string>();
          for (const item of record(body) && Array.isArray(body.data) ? body.data : []) {
            if (!record(item) || typeof item.id !== "string" || item.id.length > 128 || !/^[A-Za-z0-9][\w.-]*\/[\w.:-]+$/.test(item.id) || item.id.startsWith("openrouter/")) continue;
            if (!record(item.architecture) || !Array.isArray(item.architecture.output_modalities) || !item.architecture.output_modalities.includes("image")) continue;
            found.set(item.id, typeof item.name === "string" && item.name.trim() ? item.name.trim() : item.id);
          }
          const recommended = deps.curated.filter(model => found.has(model.id)).map(model => ({ id: model.id, name: found.get(model.id)!, group: "recommended" as const, api: "image" as const }));
          if (recommended.length) {
            const ids = new Set(deps.curated.map(model => model.id));
            const more = [...found].filter(([id]) => !ids.has(id)).map(([id, name]) => ({ id, name, group: "more" as const, api: "image" as const }))
              .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 100);
            value = { source: "openrouter", models: [...recommended, ...more] };
          }
        } else await response.body?.cancel().catch(() => undefined);
      } catch {}
      cache.set(endpoint.href, { until: now() + (value.source === "openrouter" ? 3_600_000 : 60_000), value });
      return value;
    },
  };
}
