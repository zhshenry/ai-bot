import { createContext } from "react";

export const LegacyConnectionsContext = createContext<ReadonlySet<string>>(new Set());
