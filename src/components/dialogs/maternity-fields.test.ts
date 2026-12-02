import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { maternityError, MaternityFields } from "./maternity-fields";

const render = (dueDateRequired?: boolean) =>
  renderToStaticMarkup(createElement(MaternityFields, { idPrefix: "t", value: {}, onChange: () => {}, dueDateRequired }));
const dueInput = (html: string) => html.match(/<input[^>]*id="t-due"[^>]*>/)?.[0] ?? "";

describe("maternity fields", () => {
  it("lets a request saved before due dates were asked for be submitted without one", () => {
    // No JS error for a legacy request, and no native `required` to block the form either
    expect(maternityError({ from: "2027-01-11" }, true)).toBeNull();
    expect(dueInput(render(false))).not.toMatch(/required/);
  });

  it("requires the due date on new requests", () => {
    expect(maternityError({ from: "2027-01-11" })).toBe("Enter the expected due date.");
    expect(dueInput(render())).toMatch(/required/);
    expect(dueInput(render(true))).toMatch(/required/);
  });
});
