import { expect, test } from "vitest"
import { blockText, splitBlocks } from "../src/blocks"

test("splits headings, lists, code, and tables into points", () => {
  const blocks = splitBlocks(["# Title", "", "A paragraph.", "", "- one", "  continued", "", "```ts", "const n = 1", "```", "", "| A | B |", "| --- | --- |", "| 1 | 2 |"].join("\n"))
  expect(blocks.map((block) => block.kind)).toEqual(["h", "p", "li", "code", "th", "tr"])
  const item = blocks[2]
  expect(item && item.kind === "li" && item.text).toBe("one\ncontinued")
  const row = blocks[5]
  expect(row && row.kind === "tr" && blockText(row)).toBe("1 · 2")
})

test("turns emphasis and links into plain note text", () => {
  const blocks = splitBlocks("See **this** and [docs](https://example.com).")
  expect(blockText(blocks[0]!)).toBe("See this and docs (https://example.com).")
})
