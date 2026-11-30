type NoteType = "" | "q" | "todo" | "risk"

type Note = {
  id: string
  text: string
  copied: boolean
  type: NoteType
}

type CopyFormat = "semi" | "bullets" | "numbered" | "markdown"

const TYPE_LABEL: Record<Exclude<NoteType, "">, string> = {
  q: "Question",
  todo: "To-do",
  risk: "Concern",
}

const TYPE_ORDER: NoteType[] = ["q", "todo", "risk", ""]

const GROUP_TITLES: Record<NoteType, string> = {
  q: "Questions",
  todo: "To-dos",
  risk: "Concerns",
  "": "Notes",
}

const FORMATS: Record<CopyFormat, string> = {
  semi: "One line",
  bullets: "Bullet list",
  numbered: "Numbered list",
  markdown: "Markdown",
}

function isNoteType(value: unknown): value is NoteType {
  return value === "" || value === "q" || value === "todo" || value === "risk"
}

function isCopyFormat(value: unknown): value is CopyFormat {
  return value === "semi" || value === "bullets" || value === "numbered" || value === "markdown"
}

function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

function loadNotes(raw: string | null): Note[] {
  try {
    const parsed: unknown = JSON.parse(raw || "[]")
    if (!Array.isArray(parsed)) return []
    return parsed.map((item) => {
      const note = item as Partial<Note>
      return {
        id: String(note.id),
        text: String(note.text ?? ""),
        copied: !!note.copied,
        type: isNoteType(note.type) ? note.type : "",
      }
    })
  } catch {
    return []
  }
}

function parseType(text: string): { text: string; type: NoteType } {
  const match = text.match(/^\s*(\?|!|\[\s?\]|todo:)\s+/i)
  if (!match) return { text, type: "" }
  const token = match[1] ?? ""
  const type: NoteType = token === "?" ? "q" : token === "!" ? "risk" : "todo"
  return { text: text.slice(match[0].length), type }
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`
}

type UndoEntry = { note: Note; index: number }

class UndoStack {
  private entries: UndoEntry[][] = []

  push(gone: UndoEntry[]): void {
    this.entries.push(gone)
    if (this.entries.length > 30) this.entries.shift()
  }

  pop(): UndoEntry[] | undefined {
    return this.entries.pop()
  }

  clear(): void {
    this.entries = []
  }
}

function snippet(text: string, max = 72): string {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

export {
  FORMATS,
  GROUP_TITLES,
  TYPE_LABEL,
  TYPE_ORDER,
  UndoStack,
  isCopyFormat,
  isNoteType,
  loadNotes,
  parseType,
  plural,
  snippet,
  uid,
}
export type { CopyFormat, Note, NoteType, UndoEntry }
