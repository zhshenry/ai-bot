import { describe, expect, it } from "vitest";

import { sentinelServicePlan, sentinelSystemdService, sentinelSystemdTimer, serviceCommand, servicePlan, systemdUnit, unstableInstallWarning, type ServiceSpec,
} from "./service-unit.ts";

const spec: ServiceSpec = {
  node: "/usr/bin/node",
  script: "/usr/lib/node_modules/ai-bot/cli.js",
  serveArgs: ["--port", "8799", "--data-dir", "/home/maus/.ai-bot", "--domain", "maus.example.com", "--no-pair"],
  dataDir: "/home/maus/.ai-bot",
  user: "maus",
  home: "/home/maus",
  bindsLowPorts: true,
  label: "agentada",
};

describe("service units", () => {
  it("runs the same serve command, with strip-types only for a checkout", () => {
    expect(serviceCommand(spec)).toEqual(["/usr/bin/node", "/usr/lib/node_modules/ai-bot/cli.js", "serve", ...spec.serveArgs]);
    expect(serviceCommand({ ...spec, script: "/srv/AI Bot/server/ai-bot.ts" })[1]).toBe("--experimental-strip-types");
  });

  it("renders a systemd unit that restarts, runs as the user, and grants low ports only for --domain", () => {
    const unit = systemdUnit(spec);
    expect(unit).toContain("Description=AI Bot (agentada)");
    expect(unit).toContain("User=maus");
    expect(unit).toContain("Environment=AI_BOT_DATA_DIR=/home/maus/.ai-bot");
    expect(unit).toContain("ExecStart=/usr/bin/node /usr/lib/node_modules/ai-bot/cli.js serve --port 8799 --data-dir /home/maus/.ai-bot --domain maus.example.com --no-pair");
    expect(unit).toContain("Restart=always");
    expect(unit).toContain("AmbientCapabilities=CAP_NET_BIND_SERVICE");
    expect(unit).toContain("WantedBy=multi-user.target");
    const local = systemdUnit({ ...spec, bindsLowPorts: false, serveArgs: ["--port", "8799", "--data-dir", "/home/maus/.ai-bot"] });
    expect(local).not.toContain("CAP_NET_BIND_SERVICE");
    expect(systemdUnit({ ...spec, dataDir: "/home/maus/My Data", serveArgs: ["--data-dir", "/home/maus/My Data"] })).toContain('ExecStart=/usr/bin/node /usr/lib/node_modules/ai-bot/cli.js serve --data-dir "/home/maus/My Data"');
  });

  it("refuses to point a service at an npx cache, and knows where each platform's file goes", () => {
    expect(unstableInstallWarning("/home/maus/.npm/_npx/abc123/node_modules/ai-bot/cli.js")).toMatch(/permanent local AI Bot installation/);
    expect(unstableInstallWarning("/usr/lib/node_modules/ai-bot/cli.js")).toBeNull();
    const linux = servicePlan("linux", "/home/maus/.ai-bot");
    expect(linux?.installed).toBe("/etc/systemd/system/ai-bot.service");
    expect(linux?.activate.join("\n")).toContain("systemctl enable --now ai-bot");
    expect(servicePlan("win32", "C:\\x")).toBeNull();
  });

  it("renders Sentinel as a systemd user timer, with no root", () => {
    const sentinel = { node: "/usr/bin/node", script: "/usr/lib/node_modules/ai-bot/cli.js", dataDir: "/home/maus/My Data", home: "/home/maus", out: "/home/maus/.local/state/ai-bot-sentinel" };
    const unit = sentinelSystemdService(sentinel);
    expect(unit).toContain("Type=oneshot");
    expect(unit).toContain('ExecStart=/usr/bin/node /usr/lib/node_modules/ai-bot/cli.js sentinel --once --data-dir "/home/maus/My Data" --out /home/maus/.local/state/ai-bot-sentinel');
    expect(unit).not.toContain("User=");
    expect(sentinelSystemdTimer()).toContain("OnUnitActiveSec=120s");
    expect(sentinelSystemdTimer()).toContain("WantedBy=timers.target");
    const linux = sentinelServicePlan("linux", sentinel.out, "/home/maus");
    expect(linux?.files.map((file) => file.installed)).toEqual(["/home/maus/.config/systemd/user/ai-bot-sentinel.service", "/home/maus/.config/systemd/user/ai-bot-sentinel.timer"]);
    expect(linux?.activate[0]).toContain("cp /home/maus/.local/state/ai-bot-sentinel/ai-bot-sentinel.service");
    expect(linux?.activate.join("\n")).toContain("systemctl --user enable --now ai-bot-sentinel.timer");
    expect(linux?.activate.join("\n")).not.toContain("sudo");
    expect(sentinelServicePlan("win32", "C:\\x")).toBeNull();
  });
});
