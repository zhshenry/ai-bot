import { migrateClientStorage } from "../../shared/storage-identity.mjs";

for (const name of ["localStorage", "sessionStorage"] as const) {
  try { migrateClientStorage(window[name]); } catch {}
}
