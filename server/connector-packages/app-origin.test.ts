import { expect, it } from "vitest";
import { permittedOrigin, publicAddress } from "./app-origin.ts";

it("keeps the enterprise origin ceiling even when an administrator supplies an exact list", () => {
  const corp = "http://intranet.huawei.com:8181";
  expect(permittedOrigin(corp, "enterprise")).toBe(true);
  expect(permittedOrigin(corp, "enterprise", "https://other.huawei.com")).toBe(false);
  expect(permittedOrigin(corp, "enterprise", corp)).toBe(true);
  for (const o of ["https://huawei.com.invalid", "https://not-huawei.com", "file://huawei.com", "http://a:b@huawei.com"])
    expect(permittedOrigin(o, "enterprise", o)).toBe(false);
  const ip = "https://10.0.0.3";
  expect(permittedOrigin(ip, "enterprise")).toBe(false);
  expect(permittedOrigin(ip, "enterprise", ip)).toBe(true);
});

it("public ceilings cannot admit private IPs, local names or enterprise domains", () => {
  for (const name of ["localhost", "foo.local", "test.internal.", "a.huawei.com", "huawei.com.",
    "127.0.1.5", "10.0.0.1", "169.254.169.254", "192.168.1.1", "172.16.0.1", "[::1]", "[fc00::1]", "[::ffff:7f00:1]"]) {
    const o = "https://" + name;
    expect(permittedOrigin(o, "public", o), name).toBe(false);
  }
  expect(publicAddress("::ffff:192.168.1.1")).toBe(false);
  expect(permittedOrigin("https://public.example", "public")).toBe(true);
  expect(permittedOrigin("https://public.example", "public", "https://other.example")).toBe(false);
});
