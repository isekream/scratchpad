import { expect, test } from "vitest"
import { blockText, escapeHtml, inlineHtml, splitBlocks } from "../src/blocks"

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

test("escapeHtml emits entities for markup characters", () => {
  expect(escapeHtml(`Tom & "Jerry" <b>x</b>`)).toBe("Tom &amp; &quot;Jerry&quot; &lt;b&gt;x&lt;/b&gt;")
})

test("inlineHtml escapes markup before restoring code and bold", () => {
  expect(inlineHtml(`Use <img src=x> and \`a & b\``)).toBe("Use &lt;img src=x&gt; and <code>a &amp; b</code>")
})
