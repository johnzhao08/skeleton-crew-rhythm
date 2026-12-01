import { describe, expect, it } from "vitest";
import { readoutCells } from "../src/readout.ts";

describe("readoutCells", () => {
  it("puts every digit in its own fixed-width cell so the readout keeps its width as the time changes", () => {
    expect(readoutCells("13.157 s")).toEqual([
      { text: "1", digit: true },
      { text: "3", digit: true },
      { text: ".", digit: false },
      { text: "1", digit: true },
      { text: "5", digit: true },
      { text: "7", digit: true },
      { text: " s", digit: false },
    ]);
  });

  it("gives 1.111 s and 8.888 s the same cell layout", () => {
    const shape = (t: string) => readoutCells(t).map((c) => (c.digit ? "d" : c.text));
    expect(shape("1.111 s")).toEqual(shape("8.888 s"));
  });
});
