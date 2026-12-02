import { loadBrand } from "../brand.ts";
import type { RouteContext } from "./table.ts";

export function publicStatus({ method, path, res, json }: Pick<RouteContext, "method" | "path" | "res" | "json">): boolean {
  if (method !== "GET") return false;
  if (path === "/api/health") {
    json(res, 200, { app: "ai-bot" });
    return true;
  }
  if (path === "/api/brand") {
    json(res, 200, loadBrand());
    return true;
  }
  return false;
}
