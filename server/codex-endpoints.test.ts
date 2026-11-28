import { workspaceCredentials } from "./credential-store.ts";
import { DATA_DIR } from "./config.ts";
import { codexEndpointToken } from "./drivers/codex-endpoint-config.ts";
import { describe, expect, it } from "vitest";
import { codexEndpointSchema, newCodexEndpoint, updateCodexEndpoint, withCodexEndpointInfo } from "./codex-endpoints.ts";

const fields = { displayName: "Gateway", baseUrl: "https://gateway.example/v1", token: "fixture-secret", model: "custom-model" };

describe("Codex direct API endpoints", () => {
  it("creates isolated instances without changing existing accounts or returning the key", () => {
    const original = { driver: "codex", config: { cli: "/fixture/codex" } };
    const { instanceId, instances } = newCodexEndpoint({ instances: { codex: original } } as never, fields);
    expect(instances.codex).toEqual(original);
    expect(instances[instanceId]).toMatchObject({ driver: "codex", access: "custom", config: { cli: "/fixture/codex", endpoint: { url: fields.baseUrl, models: ["custom-model"] } }, environment: { AI_BOT_CODEX_API_KEY: "fixture-secret" } });
    expect(instances[instanceId].environment?.CODEX_HOME).toContain(instanceId);
    const info = withCodexEndpointInfo([{ instanceId }], instances);
    expect(info).toEqual([{ instanceId, url: fields.baseUrl, codexEndpoint: { baseUrl: fields.baseUrl, models: ["custom-model"], tokenSaved: true } }]);
    expect(JSON.stringify(info)).not.toContain("fixture-secret");
  });

  it("requires a new key when changing hosts and preserves it on a model edit", () => {
    const { instanceId, instances } = newCodexEndpoint({ instances: {} } as never, fields);
    expect(() => updateCodexEndpoint({ instances } as never, instanceId, { baseUrl: "https://other.example/v1" })).toThrow(/token again/);
    const updated = updateCodexEndpoint({ instances } as never, instanceId, { model: "another-model" }).instances[instanceId];
    expect(updated.environment?.AI_BOT_CODEX_API_KEY).toBe("fixture-secret");
    expect(updated.config).toMatchObject({ endpoint: { models: ["another-model"] } });
    expect(() => updateCodexEndpoint({ instances: { codex: { driver: "codex" } } } as never, "codex", { model: "m" })).toThrow();
  });

  it("preserves a legacy encrypted field binding until a replacement key is entered", () => {
    const { instanceId, instances } = newCodexEndpoint({ instances: {} } as never, fields);
    instances[instanceId].environment = { CODEX_HOME: "/fixture/codex", OPENMAUSBOT_CODEX_API_KEY: "legacy-private" };
    const sealed = workspaceCredentials(DATA_DIR).protectConfig({ instances });
    const edited = updateCodexEndpoint(sealed as never, instanceId, { model: "another-model" }).instances[instanceId];
    expect(edited.environment).toEqual(sealed.instances[instanceId].environment);
    expect(workspaceCredentials(DATA_DIR).resolveInstance(instanceId, edited).environment?.OPENMAUSBOT_CODEX_API_KEY).toBe("legacy-private");
    const replaced = updateCodexEndpoint(sealed as never, instanceId, { token: "new-secret" }).instances[instanceId];
    expect(replaced.environment).toEqual({ CODEX_HOME: "/fixture/codex", AI_BOT_CODEX_API_KEY: "new-secret" });
    expect(codexEndpointToken({ OPENMAUSBOT_CODEX_API_KEY: "legacy" })).toBe("legacy");
    expect(codexEndpointToken({ AI_BOT_CODEX_API_KEY: "current", OPENMAUSBOT_CODEX_API_KEY: "legacy" })).toBe("current");
  });

  it.each(["http://gateway.example/v1", "https://user:password@gateway.example/v1", "https://gateway.example/v1?key=secret", "file:///tmp/socket"])("rejects unsafe URLs (%s)", baseUrl => {
    expect(codexEndpointSchema.safeParse({ ...fields, baseUrl }).success).toBe(false);
  });
});
