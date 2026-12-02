import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ItemRow } from "./DetailsTab";

const spans = (markup: string) => [...markup.matchAll(/<span class="([^"]*)"/g)].map((match) => match[1].split(" "));

describe("Details tab item row", () => {
  it("keeps the icon and trailing value visible while the label can truncate", () => {
    const markup = renderToStaticMarkup(createElement(ItemRow, {
      item: { key: "model", label: "Model", icon: null, onSelect: () => undefined, trailing: createElement("span", null, "Current model") },
    }));
    const [, label, trailing] = spans(markup);
    expect(label).toContain("truncate");
    expect(label).toEqual(expect.arrayContaining(["min-w-0", "flex-1"]));
    expect(trailing).toContain("shrink-0");
    expect(trailing).not.toContain("flex-1");
    expect(spans(markup)[0]).toContain("shrink-0");
  });

  it("keeps other trailing values at their full width and lets the label truncate instead", () => {
    const markup = renderToStaticMarkup(createElement(ItemRow, {
      item: { key: "activity", label: "Activity", icon: null, onSelect: () => undefined, trailing: createElement("span", null, "Open") },
    }));
    const [, label, trailing] = spans(markup);
    expect(label).toEqual(expect.arrayContaining(["min-w-0", "flex-1", "truncate"]));
    expect(trailing).toContain("shrink-0");
    expect(trailing).not.toContain("flex-1");
  });
});
