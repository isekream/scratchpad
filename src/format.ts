import { GROUP_TITLES, TYPE_ORDER } from "./model"
import type { CopyFormat, Note } from "./model"

function indent(text: string, pad: string): string {
  return text.replace(/\n/g, `\n${pad}`)
}

function formatNotes(picked: Note[], format: CopyFormat, intro: string): string {
  const typed = picked.some((note) => note.type)
  const groups = typed
    ? TYPE_ORDER.map((type) => ({
        title: GROUP_TITLES[type],
        items: picked.filter((note) => note.type === type),
      })).filter((group) => group.items.length)
    : [{ title: "", items: picked }]
  const textOf = (note: Note) => note.text.trim()
  let number = 0
  let body: string
  switch (format) {
    case "semi":
      body = groups
        .map((group) => (group.title ? `${group.title}: ` : "") + group.items.map(textOf).join("; "))
        .join(" | ")
      break
    case "bullets":
      body = groups
        .map(
          (group) =>
            (group.title ? `${group.title}:\n` : "") +
            group.items.map((note) => `- ${indent(textOf(note), "  ")}`).join("\n"),
        )
        .join("\n\n")
      break
    case "numbered":
      body = groups
        .map(
          (group) =>
            (group.title ? `${group.title}:\n` : "") +
            group.items.map((note) => `${++number}. ${indent(textOf(note), "   ")}`).join("\n"),
        )
        .join("\n\n")
      break
    case "markdown":
      body = groups
        .map(
          (group) =>
            (group.title ? `**${group.title}**\n` : "") +
            group.items
              .map((note) => `${note.type === "todo" ? "- [ ] " : "- "}${indent(textOf(note), "  ")}`)
              .join("\n"),
        )
        .join("\n\n")
      break
    default: {
      const unreachable: never = format
      return unreachable
    }
  }
  const lead = intro.trim()
  if (!lead) return body
  return format === "semi" ? `${lead} ${body}` : `${lead}\n${body}`
}

export { formatNotes }
