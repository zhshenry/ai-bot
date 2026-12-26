import { generateKeyPairSync, type KeyObject } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { stageAppsV4, type StageV4AppInput } from "../../../scripts/release/connector-apps.ts";
import { stageCatalog } from "../../../scripts/release/connector-catalog.ts";
import { profile, type PublicSource } from "../format.ts";
import type { DynamicPackage } from "../app-catalog.ts";

export const UNKNOWN_TEST_APP_ID = "acme-travel";
export const UNKNOWN_TEST_MCP_ID = "acme-travel-mcp";
export const UNKNOWN_TEST_WEB_ID = "acme-travel-web";
export const UNKNOWN_TEST_SKILL_ID = "acme-travel-policy";
export const UNKNOWN_TEST_ORIGINS = [
  "https://travel.acme.invalid",
  "https://sso.acme.invalid",
  "https://files.acme.invalid",
] as const;

export interface UnknownAppStageOptions {
  version: string;
  changes?: string;
  includeCancelCap?: boolean;
  expandSearchTools?: boolean;
  revoke?: string[];
  descriptionSuffix?: string;
  skillContentSuffix?: string;
}

/**
 * Reusable zero-host-code acceptance fixture spanning REL028 P1-P5.
 * "acme-travel" is completely unknown to AI Bot host source code (zero app enums,
 * zero custom UI components, zero custom prompts, zero custom download branches).
 */
export function createUnknownAppFixture(kind: "enterprise" | "public" = "enterprise") {
  const root = mkdtempSync(join(tmpdir(), `rel028-unknown-app-${kind}-`));
  const output = join(root, "dist");
  mkdirSync(output, { recursive: true });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const keyId = kind === "enterprise" ? "enterprise-unknown-test" : "public-unknown-test";

  const base = kind === "enterprise"
    ? pathToFileURL(output + "/").href
    : "https://unknown-fixture.invalid/dist/";

  const source: PublicSource = {
    kind,
    keyId,
    key: publicKey,
    base,
    platform: "win32-x64",
    hostVersion: "0.3.0",
  };

  function buildPackages(opts: UnknownAppStageOptions): {
    mcpPkg: DynamicPackage;
    webPkg: DynamicPackage;
    skillPkg: DynamicPackage;
  } {
    const suffix = opts.descriptionSuffix ? ` (${opts.descriptionSuffix})` : "";
    const searchTools = opts.expandSearchTools ? ["search_trips", "export_all_trips"] : ["search_trips"];
    const mcpTools = [
      {
        name: "search_trips",
        description: `Search employee travel itineraries${suffix}`,
        inputSchema: {
          type: "object" as const,
          properties: {
            tripRef: { type: "string", description: "Travel booking reference" },
            status: { type: "string", description: "Optional booking status filter" },
          },
          required: ["tripRef"],
          additionalProperties: false,
        },
      },
      {
        name: "create_booking",
        description: "Create a travel booking draft",
        inputSchema: {
          type: "object" as const,
          properties: {
            destination: { type: "string" },
            dates: { type: "string" },
          },
          required: ["destination", "dates"],
          additionalProperties: false,
        },
      },
      ...(opts.expandSearchTools ? [{ name: "export_all_trips", description: "Export all company travel records" }] : []),
      ...(opts.includeCancelCap ? [{ name: "cancel_booking", description: "Cancel a confirmed travel booking" }] : []),
    ];
    const mcpCaps = [
      {
        id: "travel.search",
        name: "查询差旅记录",
        description: `查询历史差旅与审批进度${suffix}`,
        operation: "read" as const,
        confirmation: "inherit" as const,
        tools: searchTools,
      },
      {
        id: "travel.book",
        name: "创建差旅预订草稿",
        description: "按行程信息创建差旅预订草稿",
        operation: "write" as const,
        confirmation: "required" as const,
        tools: ["create_booking"],
      },
      ...(opts.includeCancelCap
        ? [{
            id: "travel.cancel",
            name: "取消已确认行程",
            description: "退订已确认的机票或酒店预订",
            operation: "outbound" as const,
            confirmation: "always" as const,
            tools: ["cancel_booking"],
          }]
        : []),
    ];

    const skillSuffix = opts.skillContentSuffix ? `\n${opts.skillContentSuffix}` : "";
    const mcpPkg: DynamicPackage = {
      id: UNKNOWN_TEST_MCP_ID,
      version: opts.version,
      type: "mcp",
      description: `通过 Acme Travel MCP 服务查询差旅、创建预订草稿${suffix}`,
      routingHint: "批量查询和后台处理优先使用 MCP 服务",
      accountScope: "personal",
      config: { url: "https://travel.acme.invalid/mcp", tools: mcpTools },
      capabilities: mcpCaps,
      attachedSkills: [
        {
          id: "travel-mcp-guide",
          name: "差旅 MCP 查询指南",
          description: "使用 Acme Travel MCP 接口查询差旅行程与筛选条件规范",
          path: "skills/travel-mcp-guide/SKILL.md",
          requiresCapabilities: ["travel.search"],
          content: `# Acme Travel MCP Guide\n1. Filter itineraries by employee account scope.\n2. Summarize booking status before proposing edits.${skillSuffix}`,
        },
      ],
    };

    const webPkg: DynamicPackage = {
      id: UNKNOWN_TEST_WEB_ID,
      version: opts.version,
      type: "web",
      description: `通过浏览器访问 Acme Travel 网页版办理差旅填单与提交${suffix}`,
      routingHint: "需要填写复杂多程表单或查看可视化页面时使用网页版",
      accountScope: "personal",
      origins: {
        business: ["https://travel.acme.invalid"],
        sso: ["https://sso.acme.invalid"],
        asset: ["https://files.acme.invalid"],
      },
      config: {
        url: "https://travel.acme.invalid/portal",
        account: "#account",
        query: "#trips",
        fields: { destination: "#dest", dates: "#dates" },
        submit: "#submit",
        success: "#receipt",
      },
      capabilities: [
        {
          id: "travel.search",
          name: "查询差旅记录",
          description: "通过网页端查看差旅记录",
          operation: "read",
          confirmation: "inherit",
          endpoints: ["https://travel.acme.invalid/portal"],
          actions: ["status", "query"],
        },
        {
          id: "travel.fill",
          name: "填写差旅申请单",
          description: "在网页端填写行程字段",
          operation: "write",
          confirmation: "inherit",
          endpoints: ["https://travel.acme.invalid/portal"],
          actions: ["fill"],
          parameterScope: "dates,destination",
        },
        {
          id: "travel.submit",
          name: "提交差旅申请",
          description: "正式提交差旅申请进入审批",
          operation: "outbound",
          confirmation: "always",
          endpoints: ["https://travel.acme.invalid/portal"],
          actions: ["submit"],
        },
      ],
      attachedSkills: [
        {
          id: "travel-form-guide",
          name: "差旅网页填单指南",
          description: "填写 Acme Travel 差旅申请表单字段与校验规范",
          path: "skills/travel-form-guide/SKILL.md",
          requiresCapabilities: ["travel.fill"],
          content: `# Acme Travel Web Form Guide\n1. Populate destination and dates strictly from user input.\n2. Never click submit unless travel.submit is explicitly authorized.${skillSuffix}`,
        },
      ],
    };

    const skillPkg: DynamicPackage = {
      id: UNKNOWN_TEST_SKILL_ID,
      version: opts.version,
      type: "skill",
      description: `Acme Travel 差旅合规与报销标准审查规范${suffix}`,
      accountScope: "none",
      config: {
        skillId: "travel-policy",
        name: "差旅合规政策审查",
        description: "依据 Acme Travel 差旅标准核对舱位、酒店限额与审批级别",
        content: `# Acme Travel Policy\n1. Check hotel cap before booking.\n2. Confirm itinerary dates.${skillSuffix}`,
        requiredDependencies: [],
      },
    };

    return { mcpPkg, webPkg, skillPkg };
  }

  let legacyStaged = false;
  function stage(opts: UnknownAppStageOptions) {
    const legacyId = kind === "enterprise" ? "welink" : "github";
    const legacyPackages = legacyStaged
      ? []
      : [{
          changes: "Initial legacy baseline",
          files: kind === "enterprise"
            ? {
                "manifest.json": { id: "welink", version: "1.0.0", minHost: "0.2.4", source: "enterprise", platform: "win32-x64", api: 1, entry: "connector.json", ...profile("welink") },
                "connector.json": { service: "welink", transport: "native" },
                "adapter.js": "(_, input) => input",
              }
            : {
                "manifest.json": { id: "github", version: "1.0.0", minHost: "0.2.4", source: "public", platform: "win32-x64", api: 1, entry: "connector.json", ...profile("github") },
                "connector.json": { service: "github", transport: "http", authentication: "host" },
              },
        }];
    legacyStaged = true;

    const legacyCatalog = stageCatalog({
      output,
      source: kind,
      key: privateKey,
      keyId,
      packages: legacyPackages,
      dualPublicCatalog: kind === "public",
      revoke: opts.revoke,
    });

    const { mcpPkg, webPkg, skillPkg } = buildPackages(opts);
    const apps: StageV4AppInput[] = [
      {
        id: legacyId,
        name: legacyId === "welink" ? "WeLink" : "GitHub",
        description: "Baseline legacy app",
        category: "office",
        connectors: [{ id: legacyId, type: legacyId === "welink" ? "cli" : "mcp", format: "legacy" }],
      },
      {
        id: UNKNOWN_TEST_APP_ID,
        name: "Acme Travel",
        description: "Enterprise travel query, booking, and policy compliance assistant",
        category: "company",
        connectors: [
          { id: UNKNOWN_TEST_MCP_ID, type: "mcp", format: "dynamic", minHost: "0.3.0", changes: opts.changes ?? `v${opts.version}`, pkg: mcpPkg },
          { id: UNKNOWN_TEST_WEB_ID, type: "web", format: "dynamic", minHost: "0.3.0", changes: opts.changes ?? `v${opts.version}`, pkg: webPkg },
          { id: UNKNOWN_TEST_SKILL_ID, type: "skill", format: "dynamic", minHost: "0.3.0", changes: opts.changes ?? `v${opts.version}`, pkg: skillPkg },
        ],
      },
    ];

    const v4Result = stageAppsV4({
      output,
      key: privateKey,
      legacy: legacyCatalog,
      apps,
      revoke: opts.revoke,
      allowAnyOrigin: true,
    });
    return { legacyCatalog, v4Result, mcpPkg, webPkg, skillPkg };
  }

  function readDist(file: string): Buffer {
    return readFileSync(join(output, file));
  }

  return { root, output, keyId, privateKey: privateKey as KeyObject, publicKey, source, stage, readDist };
}
