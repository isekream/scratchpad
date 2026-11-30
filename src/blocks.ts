type Block =
  | { kind: "h"; text: string }
  | { kind: "p"; text: string }
  | { kind: "li"; text: string; marker: string; depth: number }
  | { kind: "code"; text: string }
  | { kind: "th"; cells: string[] }
  | { kind: "tr"; cells: string[] }

function splitBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r/g, "").split("\n")
  const out: Block[] = []
  let para: string[] = []
  const flushPara = () => {
    if (!para.length) return
    const text = para.join("\n")
    out.push(
      /^\*\*[^*]+\*\*:?$/.test(text.trim())
        ? { kind: "h", text: text.trim().replace(/^\*\*|\*\*:?$/g, "") }
        : { kind: "p", text },
    )
    para = []
  }
  const isItem = (line: string) => /^\s*([-*+•]|\d+[.)])\s+/.test(line)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    if (/^\s*```/.test(line)) {
      flushPara()
      const code = [line]
      while (++i < lines.length && !/^\s*```/.test(lines[i] ?? "")) code.push(lines[i] ?? "")
      code.push(lines[i] ?? "```")
      out.push({ kind: "code", text: code.join("\n") })
      continue
    }
    if (!line.trim() || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushPara()
      continue
    }
    const heading = line.match(/^\s{0,3}#{1,6}\s+(.*)/)
    if (heading) {
      flushPara()
      out.push({ kind: "h", text: heading[1] ?? "" })
      continue
    }
    if (/^\s*\|/.test(line)) {
      flushPara()
      if (/^\s*\|?\s*:?-{2,}/.test(line)) continue
      const cells = line
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((cell) => cell.trim())
      const next = lines[i + 1] ?? ""
      out.push({ kind: /^\s*\|?\s*:?-{2,}/.test(next) ? "th" : "tr", cells })
      continue
    }
    const item = line.match(/^(\s*)([-*+•]|\d+[.)])\s+(.*)/)
    if (item) {
      flushPara()
      const bits = [item[3] ?? ""]
      while (
        i + 1 < lines.length &&
        (lines[i + 1] ?? "").trim() &&
        !isItem(lines[i + 1] ?? "") &&
        /^\s+/.test(lines[i + 1] ?? "")
      ) {
        bits.push((lines[++i] ?? "").trim())
      }
      out.push({
        kind: "li",
        text: bits.join("\n"),
        marker: /\d/.test(item[2] ?? "") ? (item[2] ?? "•") : "•",
        depth: Math.min(3, Math.floor((item[1] ?? "").length / 2)),
      })
      continue
    }
    para.push(line)
  }
  flushPara()
  return out
}

function plain(source: string): string {
  return source
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/(^|[\s(])\*(?!\s)([^*]+?)\*(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label: string, url: string) =>
      label === url ? label : `${label} (${url})`,
    )
    .trim()
}

function escapeHtml(source: string): string {
  return source.replace(/[&<>"]/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;"
      case "<":
        return "&lt;"
      case ">":
        return "&gt;"
      case '"':
        return "&quot;"
      default: {
        const unreachable: never = char as never
        return unreachable
      }
    }
  })
}

function inlineHtml(source: string): string {
  return escapeHtml(source)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
}

function blockText(block: Block): string {
  switch (block.kind) {
    case "tr":
      return block.cells.map(plain).filter(Boolean).join(" · ")
    case "code":
      return block.text
    case "h":
    case "p":
    case "li":
      return plain(block.text)
    case "th":
      return block.cells.map(plain).join(" · ")
    default: {
      const unreachable: never = block
      return unreachable
    }
  }
}

export { blockText, escapeHtml, inlineHtml, plain, splitBlocks }
export type { Block }
