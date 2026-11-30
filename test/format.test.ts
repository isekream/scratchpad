import { describe, expect, test } from "vitest"
import { formatNotes } from "../src/format"
import { parseType } from "../src/model"
import type { Note } from "../src/model"

const notes: Note[] = [
  { id: "1", text: "Why this?", copied: false, type: "q" },
  { id: "2", text: "Ship it", copied: false, type: "todo" },
  { id: "3", text: "Plain", copied: false, type: "" },
]

describe("formatNotes", () => {
  test("joins untyped notes on one line", () => {
    const plain = notes.map((note) => ({ ...note, type: "" as const }))
    expect(formatNotes(plain, "semi", "")).toBe("Why this?; Ship it; Plain")
  })

  test("groups typed notes and prefixes an intro", () => {
    expect(formatNotes(notes, "semi", "Follow up:")).toBe(
      "Follow up: Questions: Why this? | To-dos: Ship it | Notes: Plain",
    )
  })

  test("numbers across groups and keeps line breaks indented", () => {
    const multiline: Note[] = [{ id: "1", text: "First\nline", copied: false, type: "" }]
    expect(formatNotes(multiline, "numbered", "")).toBe("1. First\n   line")
  })

  test("renders markdown todos as checkboxes", () => {
    expect(formatNotes(notes, "markdown", "")).toBe("**Questions**\n- Why this?\n\n**To-dos**\n- [ ] Ship it\n\n**Notes**\n- Plain")
  })
})

describe("parseType", () => {
  test("reads the leading marker and keeps the rest", () => {
    expect(parseType("? Why")).toEqual({ text: "Why", type: "q" })
    expect(parseType("! Careful")).toEqual({ text: "Careful", type: "risk" })
    expect(parseType("[] Ship")).toEqual({ text: "Ship", type: "todo" })
    expect(parseType("todo: Ship")).toEqual({ text: "Ship", type: "todo" })
    expect(parseType("Just a note")).toEqual({ text: "Just a note", type: "" })
  })
})
