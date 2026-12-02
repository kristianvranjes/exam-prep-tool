import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RichText } from "../src/components/rich-text";
import { hasFormatting, parseRichText } from "../src/lib/rich-text";

const text = (value: string, flags: { bold?: true; italic?: true } = {}) => ({ kind: "text", text: value, ...flags });

describe("emphasis", () => {
  it("marks bold and italic text on one line", () => {
    expect(parseRichText("To je **važno** i *dodatno*.")).toEqual([
      text("To je "), text("važno", { bold: true }), text(" i "), text("dodatno", { italic: true }), text("."),
    ]);
  });

  it("leaves asterisks that are not emphasis as written", () => {
    for (const source of ["2*3*4", "a * b * c", "A* i B*", "int *p = &x;", "samo * jedna", "**otvoreno", "***tri***"]) {
      expect(parseRichText(source)).toEqual([text(source)]);
    }
  });

  it("keeps formulas and code inside emphasis, and writes an escaped asterisk", () => {
    expect(parseRichText("**$x$ i `a*b`**")).toEqual([
      { kind: "math", tex: "x", display: false, source: "$x$" },
      text(" i ", { bold: true }),
      { kind: "code", code: "a*b" },
    ]);
    expect(parseRichText("a \\* b")).toEqual([text("a * b")]);
  });

  it("does not run across lines", () => {
    expect(parseRichText("**prvi\ndrugi**")).toEqual([text("**prvi\ndrugi**")]);
  });
});

describe("tables", () => {
  const source = ["| A | B | F |", "|---|:-:|--:|", "| 0 | $x$ | `1` |", "| 1 | 0 | 0 |"].join("\n");

  it("reads the header, the alignments and rows whose cells hold formulas and code", () => {
    const [table] = parseRichText(source);
    expect(table).toMatchObject({ kind: "table", align: [null, "center", "right"] });
    if (table.kind !== "table") throw new Error("not a table");
    expect(table.header).toEqual([[text("A")], [text("B")], [text("F")]]);
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0][1]).toEqual([{ kind: "math", tex: "x", display: false, source: "$x$" }]);
    expect(table.rows[0][2]).toEqual([{ kind: "code", code: "1" }]);
  });

  it("keeps the text around a table and an escaped pipe in a cell", () => {
    const segments = parseRichText("Zadano:\n| a \\| b | c |\n|---|---|\n| 1 | 2 |\nKraj");
    expect(segments.map(segment => segment.kind)).toEqual(["text", "table", "text"]);
    expect(segments[0]).toEqual(text("Zadano:"));
    expect(segments[2]).toEqual(text("Kraj"));
    const table = segments[1];
    if (table.kind !== "table") throw new Error("not a table");
    expect(table.header[0]).toEqual([text("a | b")]);
  });

  it("pads a short row and keeps what is not a table as text", () => {
    const [table] = parseRichText("| a | b |\n|---|---|\n| 1 |");
    if (table.kind !== "table") throw new Error("not a table");
    expect(table.rows[0]).toEqual([[text("1")], []]);
    for (const plain of ["| samo redak |", "| a | b |\nbez pravila", "| a | b |\n|---|\n| 1 | 2 |", "|x| = 5"]) {
      expect(parseRichText(plain).every(segment => segment.kind === "text")).toBe(true);
    }
    const wide = Array.from({ length: 13 }, (_, index) => `c${index}`);
    const tooWide = [`| ${wide.join(" | ")} |`, `|${wide.map(() => "---").join("|")}|`].join("\n");
    expect(parseRichText(tooWide).every(segment => segment.kind === "text")).toBe(true);
  });

  it("is text only: markup in a cell stays text", () => {
    const { container } = render(<RichText text={"| <img src=x onerror=alert(1)> | b |\n|---|---|\n| 1 | 2 |"} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("columnheader", { name: "<img src=x onerror=alert(1)>" })).toBeInTheDocument();
  });
});

describe("lists", () => {
  it("reads bullet and numbered lists of at least two items", () => {
    expect(parseRichText("- prvi\n- drugi *važno*")).toEqual([
      { kind: "list", ordered: false, start: 1, items: [[text("prvi")], [text("drugi "), text("važno", { italic: true })]] },
    ]);
    expect(parseRichText("Koraci:\n3. treći\n4. četvrti")).toEqual([
      text("Koraci:"),
      { kind: "list", ordered: true, start: 3, items: [[text("treći")], [text("četvrti")]] },
    ]);
  });

  it("leaves one line, a minus sign and mixed markers alone", () => {
    expect(parseRichText("1. Što je token?")).toEqual([text("1. Što je token?")]);
    expect(parseRichText("-5 + 3 = -2")).toEqual([text("-5 + 3 = -2")]);
    const mixed = parseRichText("- a\n- b\n* c\n* d");
    expect(mixed.map(segment => segment.kind)).toEqual(["list", "list"]);
  });
});

describe("rendering", () => {
  it("shows a table with roles, inside a paragraph, and a list with its items", () => {
    render(<p><RichText text={"Tablica:\n| A | F |\n|---|--:|\n| 0 | 1 |\n\n- prvi\n- drugi"} /></p>);
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader").map(cell => cell.textContent)).toEqual(["A", "F"]);
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getAllByRole("cell").map(cell => cell.textContent)).toEqual(["0", "1"]);
    expect(within(screen.getByRole("list")).getAllByRole("listitem").map(item => item.textContent)).toEqual(["•prvi", "•drugi"]);
  });

  it("renders bold and italic as such and treats them as formatting", () => {
    const { container } = render(<RichText text="To je **važno** i *dodatno*." />);
    expect(container.querySelector("strong")?.textContent).toBe("važno");
    expect(container.querySelector("em")?.textContent).toBe("dodatno");
    expect(hasFormatting(parseRichText("**a**"))).toBe(true);
    expect(hasFormatting(parseRichText("a * b"))).toBe(false);
  });
});
