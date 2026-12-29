import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { vi } from "vitest";
import { initialState, StoreContext, type AppState } from "@/state/store";

export function renderBotRow(row: ReactElement, showToolCalls = true) {
  const state = { ...initialState, config: { features: { showToolCalls } } } as AppState;
  const value = { state, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return renderToStaticMarkup(createElement(StoreContext.Provider, { value }, row));
}
