import { createContext } from "react";

export const BotDetailsContext = createContext<(() => void) | null>(null);
