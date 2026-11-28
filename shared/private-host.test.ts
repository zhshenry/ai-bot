import { expect, it } from "vitest";

import { isPrivateHost } from "./private-host";

it("public: everything else, including look-alikes just outside each range", () => {
  for (const host of ["203.0.113.9", "8.8.8.8", "172.15.0.1", "172.32.0.1", "100.63.255.255", "100.128.0.1", "192.169.0.1", "11.0.0.1",
    "2001:db8::1", "maus.example.com", "ts.net.example.com", "local.example.com", "999.1.1.1", ""]) {
    expect(isPrivateHost(host), host).toBe(false);
  }
});
