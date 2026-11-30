import { createAgent, registerTools } from "@ui-sdk/web/agent"
import "@ui-sdk/web/button"
import "@ui-sdk/web/collapsible"
import "@ui-sdk/web/command"
import "@ui-sdk/web/dialog"
import "@ui-sdk/web/field"
import "@ui-sdk/web/input"
import "@ui-sdk/web/listbox"
import "@ui-sdk/web/popover"
import "@ui-sdk/web/radio"
import "@ui-sdk/web/switch"
import "@ui-sdk/web/tabs"
import "@ui-sdk/web/textarea"
import { createToaster } from "@ui-sdk/web/toast"
import "@ui-sdk/web/toast"
import "@ui-sdk/web/toggle"
import "@ui-sdk/web/toolbar"
import { blockText, escapeHtml, inlineHtml, splitBlocks } from "./blocks"
import type { Block } from "./blocks"
import { createClaude } from "./claude"
import type { ClaudeHost } from "./claude"
import { formatNotes } from "./format"
import { icon, paintIcons } from "./icons"
import {
  FORMATS,
  TYPE_LABEL,
  UndoStack,
  isCopyFormat,
  isNoteType,
  loadNotes,
  parseType,
  plural,
  snippet,
  uid,
} from "./model"
import type { CopyFormat, Note, NoteType } from "./model"
import { listsEqual } from "./note-list"
import type { Boundary } from "./note-list"
import "./note-list"

const KEY = "scratchpad.notes.v1"
const DRAFT_KEY = "scratchpad.draft"

type ListEl = HTMLElement & {
  value: string[]
  selected: string[]
  api?: { focusItem: (key: string) => void }
}
type ValueEl<T> = HTMLElement & { value: T }
type OpenEl = HTMLElement & { open: boolean }
type CheckedEl = HTMLElement & { checked: boolean }
type PressedEl = HTMLElement & { pressed: boolean }

function required<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id)
  if (!el) throw new Error(`Missing #${id}`)
  return el as T
}

function asStrings(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String)
  if (typeof value === "string" && value) return value.split(",")
  return []
}

function detail<T>(event: Event): T {
  return (event as CustomEvent<{ value: T }>).detail.value
}

const page = document.documentElement
const openList = required<ListEl>("openList")
const doneList = required<ListEl>("doneList")
const input = required<HTMLTextAreaElement>("input")
const tabs = required<ValueEl<string>>("views")
const typeGroup = required<ValueEl<string | string[]>>("typeGroup")
const copyFormat = required<ValueEl<string>>("copyFormat")
const introInput = required<HTMLInputElement>("intro")
const presentToggle = required<PressedEl>("present")
const followSwitch = required<CheckedEl>("followSwitch")
const doneGroup = required<OpenEl>("doneGroup")
const keysDialog = required<OpenEl>("keysDialog")
const commandDialog = required<OpenEl>("commandDialog")
const ansBlocks = required<ValueEl<string[]>>("ansBlocks")
const ansProgressBlocks = required<ValueEl<string[]>>("ansProgressBlocks")
const toaster = createToaster({ duration: 1800 })

let notes = loadNotes(localStorage.getItem(KEY))
const selected = new Set<string>()
const undoStack = new UndoStack()
let fresh = new Set<string>()
let flashing = new Set<string>()
let doneCollapsed = page.dataset.done === "closed"
let composeType: NoteType = ""
let fmt: CopyFormat = isCopyFormat(localStorage.getItem("scratchpad.copyFormat"))
  ? (localStorage.getItem("scratchpad.copyFormat") as CopyFormat)
  : "semi"
let intro = localStorage.getItem("scratchpad.copyIntro") || ""
let editingId: string | null = null
let syncing = false
let armTimer = 0
const ansSel = new Set<string>()
const ansItems = new Map<string, string>()
let ansOrder: string[] = []
let ansHighlight = ""
let ansPending = false

const view = (): "notes" | "answer" => (tabs.value === "answer" ? "answer" : "notes")
const openNotes = () => notes.filter((note) => !note.copied)
const doneNotes = () => notes.filter((note) => note.copied)
const visibleNotes = () => (doneCollapsed ? openNotes() : [...openNotes(), ...doneNotes()])
const visibleIds = () => visibleNotes().map((note) => note.id)

function save() {
  if (claude.state.mode === "on" && claude.state.current) claude.scheduleWrite()
  else localStorage.setItem(KEY, JSON.stringify(notes))
}

function toast(message: string, options?: { action?: { label: string; fn: () => void }; error?: boolean }) {
  toaster(message, {
    type: options?.error ? "error" : "success",
    duration: options?.action ? 6000 : 2200,
    action: options?.action
      ? { label: options.action.label, onAction: () => options.action?.fn() }
      : undefined,
  })
}

function writeSelection() {
  syncing = true
  const openIds = openNotes().map((note) => note.id)
  const doneIds = doneCollapsed ? [] : doneNotes().map((note) => note.id)
  openList.selected = openIds.filter((id) => selected.has(id))
  doneList.selected = doneIds.filter((id) => selected.has(id))
  syncing = false
}

function writeOrder() {
  syncing = true
  openList.value = openNotes().map((note) => note.id)
  doneList.value = doneCollapsed ? [] : doneNotes().map((note) => note.id)
  syncing = false
}

function noteElement(note: Note): HTMLElement {
  const el = document.createElement("sp-note")
  el.setAttribute("value", note.id)
  el.dataset.id = note.id
  if (note.copied) el.setAttribute("copied", "")
  const label = snippet(note.text) || "Empty note"
  const type = note.type ? TYPE_LABEL[note.type] : ""
  const chip = note.type
    ? `<button type="button" class="chip ${note.type}" data-act="type" aria-label="Change type of ${escapeHtml(label)}">${icon(note.type)}<span class="lbl">${type}</span></button>`
    : ""
  const tag = note.type
    ? ""
    : `<ui-button><button type="button" class="icon-btn sm" data-act="type" data-icon="tag" aria-label="Set type of ${escapeHtml(label)}"></button></ui-button>`
  el.innerHTML = `
    <span class="check" aria-hidden="true">${icon("check")}</span>
    <sp-note-handle class="idx" aria-label="Reorder ${escapeHtml(label)}"><span class="num"></span><span class="grip">${icon("grip")}</span></sp-note-handle>
    <div class="body">${chip}<div class="text" id="text-${note.id}"></div></div>
    <div class="side">
      <div class="actions">
        ${tag}
        <ui-button><button type="button" class="icon-btn sm" data-act="copy" data-icon="copy" aria-label="Copy ${escapeHtml(label)}"></button></ui-button>
        <ui-button><button type="button" class="icon-btn sm danger" data-act="delete" data-icon="trash" aria-label="Delete ${escapeHtml(label)}" data-agent-confirm="Deletes this note. You can undo this."></button></ui-button>
      </div>
      ${
        note.copied
          ? `<button type="button" class="pill" data-act="unmark" aria-label="Mark ${escapeHtml(label)} as not copied">${icon("check")}<span class="on">Copied</span><span class="off">Unmark</span></button>`
          : ""
      }
    </div>`
  const text = el.querySelector(".text")
  if (text) text.textContent = note.text
  if (fresh.has(note.id)) el.classList.add("fresh")
  if (flashing.has(note.id)) el.classList.add("flash")
  paintIcons(el)
  return el
}

function pruneSelection(): boolean {
  const visible = new Set(visibleIds())
  let changed = false
  for (const id of [...selected]) {
    if (!visible.has(id)) {
      selected.delete(id)
      changed = true
    }
  }
  return changed
}

function restoreFocus(previous: string | null, previousIndex: number) {
  if (!previous) return
  const visible = visibleIds()
  if (!visible.length) return
  const fallback = visible[Math.max(0, Math.min(previousIndex < 0 ? 0 : previousIndex, visible.length - 1))]
  const target = visible.includes(previous) ? previous : fallback
  if (!target) return
  const note = notes.find((item) => item.id === target)
  const list = note?.copied ? doneList : openList
  list.api?.focusItem(target)
}

function render() {
  if (editingId) return
  const previous = focusedNote()
  const previousIndex = previous ? visibleIds().indexOf(previous) : -1
  const open = openNotes()
  const done = doneNotes()
  openList.replaceChildren(...open.map(noteElement))
  doneList.replaceChildren(...(doneCollapsed ? [] : done.map(noteElement)))
  pruneSelection()
  writeOrder()
  writeSelection()
  const allDone = required("allDone")
  const doneToggle = required("doneToggle")
  const empty = required("empty")
  allDone.hidden = open.length > 0 || done.length === 0
  doneToggle.hidden = done.length === 0
  required("doneLabel").textContent = `Copied (${done.length})`
  doneList.hidden = doneCollapsed || done.length === 0
  empty.hidden = notes.length > 0
  fresh = new Set()
  flashing = new Set()
  paint()
  restoreFocus(previous, previousIndex)
}

function paint() {
  if (pruneSelection()) writeSelection()
  const count = selected.size
  const total = notes.length
  const copied = doneNotes().length
  const summary = required("summary")
  summary.innerHTML = count
    ? `<b>${count}</b> of ${total} selected`
    : `${plural(total, "note")}${copied ? ` · <span class="ok">${copied} copied</span>` : ""}`
  required("selToggle").textContent = total && count === visibleIds().length ? "Deselect all" : "Select all"
  const copyBtn = required<HTMLButtonElement>("copySel")
  copyBtn.disabled = count === 0
  const copyCount = required("copyCount")
  copyCount.hidden = count === 0
  copyCount.textContent = String(count)
  copyBtn.title = `Copy selected notes as ${FORMATS[fmt].toLowerCase()} (Ctrl+C)`
  required("toolbar").hidden = total === 0
  required("footbar").hidden = total === 0
  const clearCopied = required<HTMLButtonElement>("clearCopied")
  clearCopied.hidden = copied === 0
  clearCopied.textContent = `Clear ${copied} copied`
  const delSel = required<HTMLButtonElement>("delSel")
  delSel.hidden = count === 0
  delSel.textContent = `Delete ${count} selected`
  required("tabNotesN").textContent = total ? String(total) : ""
  document.title = total ? `Scratchpad (${total})` : "Scratchpad"
  paintPreview()
}

function paintPreview() {
  const picked = notes.filter((note) => selected.has(note.id))
  const sample = picked.length ? picked : notes.slice(0, 3)
  const demo = sample.length ? sample : [{ id: "a", text: "First point", copied: false, type: "" as const }, { id: "b", text: "Second point", copied: false, type: "" as const }]
  required("fmtPreview").textContent = formatNotes(demo.slice(0, 6), fmt, intro)
}

function applyOrder(groupCopied: boolean, order: string[]) {
  const group = notes.filter((note) => note.copied === groupCopied)
  if (listsEqual(group.map((note) => note.id), order)) return
  const slots = order
    .map((id) => notes.findIndex((note) => note.id === id))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)
  const byId = new Map(notes.map((note) => [note.id, note]))
  slots.forEach((slot, index) => {
    const note = byId.get(order[index] ?? "")
    if (note) notes[slot] = note
  })
  save()
}

function takeSelection(groupCopied: boolean, ids: string[]) {
  const mine = new Set(notes.filter((note) => note.copied === groupCopied).map((note) => note.id))
  for (const id of mine) selected.delete(id)
  for (const id of ids) selected.add(id)
  paint()
}

function onBoundary(fromCopied: boolean, edge: Boundary) {
  const forward = edge.dir === "down"
  if (!fromCopied && forward) {
    const ids = doneNotes().map((note) => note.id)
    if (!doneCollapsed && ids[0]) focusAcross("done", ids[0], edge)
    else input.focus()
    return
  }
  if (fromCopied && !forward) {
    const ids = openNotes().map((note) => note.id)
    const last = ids[ids.length - 1]
    if (last) focusAcross("open", last, edge)
    return
  }
  if (fromCopied && forward) input.focus()
}

function focusAcross(which: "open" | "done", id: string, edge: Boundary) {
  const list = which === "open" ? openList : doneList
  list.api?.focusItem(id)
  if (!edge.shift) return
  selected.add(edge.from)
  selected.add(id)
  writeSelection()
  paint()
}

function findNote(id: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>("sp-note")].find((el) => el.dataset.id === id || el.getAttribute("value") === id)
}

function startEdit(id: string, point?: { x?: number; y?: number }) {
  const note = notes.find((item) => item.id === id)
  const el = findNote(id)
  const text = el?.querySelector<HTMLElement>(".text")
  if (!note || !el || !text || el.classList.contains("editing")) return
  editingId = id
  el.classList.add("editing")
  text.contentEditable = "plaintext-only"
  if (text.contentEditable !== "plaintext-only") text.contentEditable = "true"
  text.focus()
  const range = document.createRange()
  const fromPoint = point?.x != null ? document.caretPositionFromPoint?.(point.x, point.y ?? 0) : null
  const fromRange = point?.x != null && !fromPoint ? document.caretRangeFromPoint?.(point.x, point.y ?? 0) : null
  const node = fromPoint?.offsetNode ?? fromRange?.startContainer
  if (node && text.contains(node)) range.setStart(node, fromPoint ? fromPoint.offset : (fromRange?.startOffset ?? 0))
  else {
    range.selectNodeContents(text)
    range.collapse(false)
  }
  const selection = getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  const finish = (commit: boolean) => {
    text.removeEventListener("keydown", onKey)
    text.removeEventListener("blur", onBlur)
    const value = text.innerText.replace(/\n+$/, "")
    text.contentEditable = "false"
    editingId = null
    el.classList.remove("editing")
    if (commit && !value.trim()) {
      removeIds([id])
      return
    }
    if (commit && value !== note.text) {
      note.text = value
      note.copied = false
      save()
      render()
      return
    }
    text.textContent = note.text
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      finish(false)
    } else if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      finish(true)
    }
  }
  const onBlur = () => finish(true)
  text.addEventListener("keydown", onKey)
  text.addEventListener("blur", onBlur)
}

function addNotes(texts: string[], type: NoteType = "") {
  const items = texts.map((text) => text.replace(/\s+$/, "")).filter((text) => text.trim())
  if (!items.length) return 0
  for (const raw of items) {
    const parsed = parseType(raw)
    const note: Note = { id: uid(), text: parsed.text, copied: false, type: parsed.type || type }
    notes.push(note)
    fresh.add(note.id)
  }
  save()
  render()
  required("list").scrollTop = required("list").scrollHeight
  return items.length
}

function addFromComposer(split: boolean) {
  const type = composeType
  const count = split
    ? addNotes(
        input.value.split(/\r?\n/).map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim()),
        type,
      )
    : addNotes([input.value], type)
  input.value = ""
  localStorage.removeItem(DRAFT_KEY)
  autosize()
  setComposeType("")
  input.focus()
  if (split && count > 1) toast(`Added ${count} notes`)
  else if (!split && count && view() !== "notes") toast("Added to your notes", { action: { label: "View", fn: () => setView("notes") } })
}

function removeIds(ids: string[], label?: string) {
  const gone = new Set(ids)
  const removed = notes.map((note, index) => ({ note, index })).filter((entry) => gone.has(entry.note.id))
  if (!removed.length) return
  undoStack.push(removed)
  notes = notes.filter((note) => !gone.has(note.id))
  for (const id of gone) selected.delete(id)
  save()
  render()
  toast(label ?? (removed.length > 1 ? `Deleted ${removed.length} notes` : "Note deleted"), {
    action: { label: "Undo", fn: undo },
  })
}

function undo() {
  const gone = undoStack.pop()
  if (!gone) return
  for (const { note, index } of gone) {
    notes.splice(Math.min(index, notes.length), 0, note)
    fresh.add(note.id)
  }
  save()
  render()
  toast(`Restored ${plural(gone.length, "note")}`)
}

function cycleType(note: Note) {
  const order: NoteType[] = ["q", "todo", "risk", ""]
  note.type = order[(order.indexOf(note.type) + 1) % order.length] ?? ""
  save()
  render()
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const previous = document.activeElement
    const area = document.createElement("textarea")
    area.value = text
    area.style.cssText = "position:fixed;opacity:0"
    document.body.append(area)
    area.select()
    let ok = false
    try {
      ok = document.execCommand("copy")
    } catch {
      ok = false
    }
    area.remove()
    if (previous instanceof HTMLElement) previous.focus()
    return ok
  }
}

async function copyIds(ids: string[], clear = true) {
  const order = new Map(visibleIds().map((id, index) => [id, index]))
  const picked = notes
    .filter((note) => ids.includes(note.id))
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  if (!picked.length) return
  if (!(await copyText(formatNotes(picked, fmt, intro)))) {
    toast("Couldn't reach the clipboard. Try again.", { error: true })
    return
  }
  for (const note of picked) {
    note.copied = true
    flashing.add(note.id)
  }
  if (clear) selected.clear()
  save()
  render()
  toast(picked.length > 1 ? `Copied ${picked.length} notes · ${FORMATS[fmt].toLowerCase()}` : "Copied")
}

function selectVisible(on: boolean) {
  selected.clear()
  if (on) for (const id of visibleIds()) selected.add(id)
  writeSelection()
  paint()
}

function setComposeType(type: NoteType) {
  composeType = type
  syncing = true
  typeGroup.value = type ? [type] : []
  syncing = false
  input.placeholder = type ? `Write a ${TYPE_LABEL[type].toLowerCase()}…` : "Write a note…"
}

function setTheme(theme: "light" | "dark") {
  page.dataset.theme = theme
  localStorage.setItem("scratchpad.theme", theme)
  const button = required("theme")
  button.innerHTML = icon(theme === "dark" ? "sun" : "moon")
  button.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode")
}

function setPresent(on: boolean) {
  page.dataset.present = on ? "on" : "off"
  localStorage.setItem("scratchpad.present", on ? "1" : "0")
  syncing = true
  presentToggle.pressed = on
  syncing = false
  autosize()
}

function setView(next: "notes" | "answer") {
  if (next === "answer" && required("tabs").hidden) next = "notes"
  if (tabs.value !== next) tabs.value = next
  if (next === "answer") {
    claude.answer.unseen = false
    required("ansDot").hidden = true
    void claude.refreshAnswer().then(() => renderAnswer())
  }
  placeToast()
}

function autosize() {
  input.style.height = "auto"
  input.style.height = `${Math.min(input.scrollHeight + 4, innerHeight * 0.4)}px`
  placeToast()
}

function placeToast() {
  const composer = required("composer")
  const foot = required("footbar")
  page.style.setProperty("--composer-h", `${composer.offsetHeight + (foot.hidden ? 0 : foot.offsetHeight)}px`)
}

function focusedNote(): string | null {
  const current = document.activeElement
  if (!(current instanceof Element)) return null
  return current.closest("sp-note")?.getAttribute("value") ?? null
}

function handleKey(event: KeyboardEvent) {
  if (event.defaultPrevented) return
  const target = event.target instanceof Element ? event.target : null
  const inField = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || !!target?.closest("ui-command, ui-dialog-content")
  const editing = !!target?.closest("[contenteditable='true'], [contenteditable='plaintext-only']")
  const key = event.key
  const mod = event.ctrlKey || event.metaKey
  if (event.altKey && !mod && key.toLowerCase() === "p") {
    event.preventDefault()
    setPresent(page.dataset.present !== "on")
    return
  }
  if (event.altKey && !mod && key.toLowerCase() === "t") {
    event.preventDefault()
    setTheme(page.dataset.theme === "dark" ? "light" : "dark")
    return
  }
  if (event.altKey && !mod && (key === "1" || key === "2") && !required("tabs").hidden) {
    event.preventDefault()
    setView(key === "1" ? "notes" : "answer")
    return
  }
  if (mod && key.toLowerCase() === "k") {
    event.preventDefault()
    openCommands()
    return
  }
  if (editing) return
  if (key === "Escape") {
    if (view() === "answer" && ansSel.size) {
      ansSel.clear()
      writeAnswerSelection()
      paintAnswer()
      return
    }
    if (selected.size && view() === "notes") {
      selected.clear()
      writeSelection()
      paint()
    }
    return
  }
  if (mod && key.toLowerCase() === "c" && view() === "notes") {
    if (target === input && input.selectionStart !== input.selectionEnd) return
    if (target !== input && getSelection()?.toString()) return
    const ids = selected.size ? [...selected] : focusedNote() ? [focusedNote() as string] : []
    if (ids.length) {
      event.preventDefault()
      void copyIds(ids)
    }
    return
  }
  if (inField) {
    if (target === input && key === "ArrowUp" && !input.value && view() === "notes" && visibleIds().length) {
      event.preventDefault()
      openList.api?.focusItem(visibleIds()[visibleIds().length - 1] ?? "")
    }
    return
  }
  if (key === "?") {
    event.preventDefault()
    keysDialog.open = true
    return
  }
  if (view() === "answer") {
    if (key === "ArrowLeft") {
      event.preventDefault()
      claude.stepAnswer(-1)
      return
    }
    if (key === "ArrowRight") {
      event.preventDefault()
      claude.stepAnswer(1)
      return
    }
    if (mod && key.toLowerCase() === "a") {
      event.preventDefault()
      ansOrder.forEach((id) => ansSel.add(id))
      writeAnswerSelection()
      paintAnswer()
      return
    }
    if (key === "Enter" && !event.shiftKey && !input.value.trim() && (ansSel.size || ansHighlight)) {
      event.preventDefault()
      addFromAnswer()
    }
    return
  }
  if (mod && key.toLowerCase() === "a") {
    if (notes.length) {
      event.preventDefault()
      event.stopPropagation()
      selectVisible(true)
    }
    return
  }
  if (mod && key.toLowerCase() === "z" && !event.shiftKey) {
    event.preventDefault()
    undo()
    return
  }
  if (key === "Delete" || key === "Backspace") {
    const ids = selected.size ? [...selected] : focusedNote() ? [focusedNote() as string] : []
    if (ids.length) {
      event.preventDefault()
      removeIds(ids)
    }
    return
  }
  if (key === "Enter" && input.value.trim() && !event.shiftKey) {
    event.preventDefault()
    addFromComposer(false)
    return
  }
  if (key.length === 1 && !mod && !event.altKey) input.focus()
}

function rowAction(event: Event) {
  const target = event.target
  if (!(target instanceof Element)) return
  const button = target.closest<HTMLElement>("button[data-act]")
  if (!button) return
  const host = button.closest("sp-note")
  const id = host?.getAttribute("value")
  const note = notes.find((item) => item.id === id)
  if (!id || !note) return
  event.preventDefault()
  event.stopPropagation()
  const act = button.dataset.act
  if (act === "copy") void copyIds([id], false)
  else if (act === "delete") removeIds([id])
  else if (act === "unmark") {
    note.copied = false
    save()
    render()
  } else if (act === "type") cycleType(note)
}

function listenList(list: ListEl, copied: boolean) {
  list.addEventListener("valuechange", (event) => {
    if (syncing) return
    const order = asStrings(detail<unknown>(event))
    applyOrder(copied, order)
    syncing = true
    list.value = order
    syncing = false
  })
  list.addEventListener("selectedchange", (event) => {
    if (syncing) return
    const ids = asStrings(detail<unknown>(event))
    takeSelection(copied, ids)
    syncing = true
    list.selected = ids
    syncing = false
  })
  list.addEventListener("edit", (event) => {
    const request = detail<{ id: string; x?: number; y?: number }>(event)
    startEdit(request.id, request)
  })
  list.addEventListener("boundary", (event) => onBoundary(copied, detail<Boundary>(event)))
  list.addEventListener("click", rowAction, true)
}

function renderBlocks(list: HTMLElement, blocks: Block[], prefix: string) {
  ansOrder = ansOrder.filter((key) => !key.startsWith(prefix))
  for (const key of [...ansItems.keys()]) if (key.startsWith(prefix)) ansItems.delete(key)
  const fragment = document.createDocumentFragment()
  let group: HTMLElement | null = null
  const ensure = () => {
    if (!group) {
      group = document.createElement("ui-listbox-group")
      fragment.append(group)
    }
    return group
  }
  blocks.forEach((block, index) => {
    if (block.kind === "h" || block.kind === "th") {
      group = document.createElement("ui-listbox-group")
      const label = document.createElement("ui-listbox-group-label")
      label.className = "blk label"
      label.innerHTML = block.kind === "th" ? rowCells(block.cells) : inlineHtml(block.text)
      group.append(label)
      fragment.append(group)
      return
    }
    const key = `${prefix}${index}`
    const text = blockText(block)
    ansOrder.push(key)
    ansItems.set(key, text)
    const item = document.createElement("ui-listbox-item")
    item.className = "blk"
    item.setAttribute("value", key)
    const body =
      block.kind === "li"
        ? `<div class="content li" style="padding-left:${block.depth * 14}px"><span class="mk">${escapeHtml(block.marker)}</span><span>${inlineHtml(block.text)}</span></div>`
        : block.kind === "tr"
          ? `<div class="content tr">${rowCells(block.cells)}</div>`
          : block.kind === "code"
            ? `<div class="content code">${escapeHtml(block.text.replace(/^\s*```[^\n]*\n?|\n?\s*```\s*$/g, ""))}</div>`
            : `<div class="content">${inlineHtml(block.text)}</div>`
    item.innerHTML = `<span class="check" aria-hidden="true">${icon("check")}</span>${body}<ui-button><button type="button" class="icon-btn sm add1" data-act="add1" data-icon="plus" aria-label="Add this point as a note"></button></ui-button>`
    ensure().append(item)
    paintIcons(item)
  })
  list.replaceChildren(fragment)
}

function rowCells(cells: string[]) {
  return cells.map((cell) => `<span>${inlineHtml(cell)}</span>`).join("")
}

function renderAnswer() {
  const turns = claude.textTurns()
  const turn = claude.answer.turns[claude.answer.idx]
  const working = claude.answer.turns.length > 0 && !claude.answer.turns.at(-1)?.texts.length && claude.answer.idx === turns.at(-1)
  required("ansWorking").hidden = !working
  required("ansEmpty").hidden = !!turn
  required("ansPrompt").hidden = !turn
  ansBlocks.hidden = !turn
  required("ansProgress").hidden = true
  const pos = turns.indexOf(claude.answer.idx)
  required<HTMLButtonElement>("ansPrev").disabled = pos <= 0
  required<HTMLButtonElement>("ansNext").disabled = pos < 0 || pos >= turns.length - 1
  if (claude.answer.shownIdx !== claude.answer.idx) {
    ansSel.clear()
    claude.answer.shownIdx = claude.answer.idx
  }
  ansOrder = []
  ansItems.clear()
  if (!turn) {
    required("ansMeta").textContent = ""
    paintAnswer()
    return
  }
  const when = turn.ts ? new Date(turn.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""
  required("ansMeta").textContent = `Answer ${pos + 1} of ${turns.length}${when ? ` · ${when}` : ""}${pos === turns.length - 1 ? " · latest" : ""}`
  required("ansPrompt").innerHTML = turn.prompt ? `<b>You asked:</b> ${escapeHtml(turn.prompt.replace(/\s+/g, " ").slice(0, 220))}` : ""
  const finalText = turn.texts.at(-1) ?? ""
  const progress = turn.texts.slice(0, -1)
  renderBlocks(ansBlocks, splitBlocks(finalText), "f")
  if (progress.length) {
    const blocks = progress.flatMap((text, index) => splitBlocks(text).map((block) => ({ block, index })))
    const flat = blocks.map((entry) => entry.block)
    renderBlocks(ansProgressBlocks, flat, "p")
    required("ansProgressLabel").textContent = `Progress notes while Claude worked (${progress.length})`
    required("ansProgress").hidden = false
  }
  for (const key of [...ansSel]) if (!ansItems.has(key)) ansSel.delete(key)
  writeAnswerSelection()
  paintAnswer()
}

function paintAnswer() {
  const noted = new Set(notes.map((note) => note.text.trim()))
  for (const el of document.querySelectorAll<HTMLElement>("#answerView ui-listbox-item[value]")) {
    const key = el.getAttribute("value") ?? ""
    const text = ansItems.get(key) ?? ""
    el.classList.toggle("noted", noted.has(text))
    el.title = noted.has(text) ? "Already in your notes" : ""
  }
  const count = ansSel.size
  const add = required<HTMLButtonElement>("ansAdd")
  add.disabled = count === 0 && !ansHighlight
  required("ansAddLabel").textContent = ansHighlight && !count ? "Add highlighted text" : count ? `Add ${count} as ${count === 1 ? "note" : "notes"}` : "Add as notes"
}

function writeAnswerSelection() {
  const finalKeys = ansOrder.filter((key) => key.startsWith("f") && ansSel.has(key))
  const progressKeys = ansOrder.filter((key) => key.startsWith("p") && ansSel.has(key))
  syncing = true
  ansBlocks.value = finalKeys
  ansProgressBlocks.value = progressKeys
  syncing = false
}

function takeAnswer(prefix: string, ids: string[]) {
  for (const key of [...ansSel]) if (key.startsWith(prefix)) ansSel.delete(key)
  for (const id of ids) ansSel.add(id)
  paintAnswer()
}

function addFromAnswer(keys?: string[]) {
  let texts: string[] = []
  if (keys) texts = keys.map((key) => ansItems.get(key) ?? "").filter(Boolean)
  else if (ansSel.size) texts = ansOrder.filter((key) => ansSel.has(key)).map((key) => ansItems.get(key) ?? "")
  else if (ansHighlight) {
    texts = [ansHighlight]
    getSelection()?.removeAllRanges()
    ansHighlight = ""
  } else return
  const count = addNotes(texts)
  if (!keys) ansSel.clear()
  writeAnswerSelection()
  paintAnswer()
  if (count) toast(`Added ${plural(count, "note")}`, { action: { label: "View", fn: () => setView("notes") } })
}

function openCommands() {
  const list = required("commandList")
  const tabsHidden = required("tabs").hidden
  const items: { group: string; value: string; label: string; shortcut?: string; disabled?: boolean; confirm?: string }[] = [
    { group: "Notes", value: "copy", label: "Copy selected notes", shortcut: "Ctrl+C", disabled: selected.size === 0 },
    { group: "Notes", value: "all", label: "Select all notes", shortcut: "Ctrl+A", disabled: notes.length === 0 },
    { group: "Notes", value: "clear-selection", label: "Clear selection", shortcut: "Esc", disabled: selected.size === 0 },
    { group: "Notes", value: "delete", label: "Delete selected notes", disabled: selected.size === 0, confirm: "Deletes the selected notes. You can undo this." },
    { group: "Notes", value: "undo", label: "Undo delete", shortcut: "Ctrl+Z" },
    { group: "Notes", value: "compose", label: "Write a note" },
    { group: "View", value: "notes", label: "Show notes", shortcut: "Alt+1" },
    { group: "View", value: "answer", label: "Show Claude's answer", shortcut: "Alt+2", disabled: Boolean(tabsHidden) },
    { group: "View", value: "theme", label: page.dataset.theme === "dark" ? "Switch to light" : "Switch to dark", shortcut: "Alt+T" },
    { group: "View", value: "present", label: "Toggle presentation mode", shortcut: "Alt+P" },
    { group: "View", value: "help", label: "Keyboard shortcuts", shortcut: "?" },
  ]
  list.replaceChildren()
  let current = ""
  for (const item of items) {
    if (item.group !== current) {
      current = item.group
      const group = document.createElement("ui-command-group")
      const label = document.createElement("ui-command-group-label")
      label.textContent = item.group
      group.append(label)
      list.append(group)
    }
    const group = list.lastElementChild
    const row = document.createElement("ui-command-item")
    row.setAttribute("value", item.value)
    if (item.disabled) row.setAttribute("disabled", "")
    if (item.shortcut) row.setAttribute("shortcut", item.shortcut)
    if (item.confirm) row.dataset.agentConfirm = item.confirm
    row.innerHTML = `<span>${escapeHtml(item.label)}</span>${item.shortcut ? `<ui-command-shortcut></ui-command-shortcut>` : ""}`
    group?.append(row)
  }
  commandDialog.open = true
}

function runCommand(value: string) {
  commandDialog.open = false
  switch (value) {
    case "copy":
      void copyIds([...selected])
      break
    case "all":
      selectVisible(true)
      break
    case "clear-selection":
      selectVisible(false)
      break
    case "delete":
      removeIds([...selected])
      break
    case "undo":
      undo()
      break
    case "compose":
      input.focus()
      break
    case "notes":
      setView("notes")
      break
    case "answer":
      setView("answer")
      break
    case "theme":
      setTheme(page.dataset.theme === "dark" ? "light" : "dark")
      break
    case "present":
      setPresent(page.dataset.present !== "on")
      break
    case "help":
      keysDialog.open = true
      break
    default:
      break
  }
}

const host: ClaudeHost = {
  getNotes: () => notes,
  setNotes: (next) => {
    notes = next
    selected.clear()
    render()
  },
  clearEditingState: () => {
    editingId = null
    selected.clear()
    undoStack.clear()
  },
  toast,
  isEditing: () => editingId !== null,
  view,
  setView,
  paintChrome: paint,
  answerChanged: (shouldRender) => {
    required("ansDot").hidden = view() === "answer" || !claude.answer.unseen
    if (view() !== "answer" || !shouldRender) return
    if (ansHighlight) ansPending = true
    else renderAnswer()
  },
}

const claude = createClaude(host)

function bind() {
  required<HTMLElement & { toaster: typeof toaster }>("toasts").toaster = toaster
  paintIcons()
  setTheme(page.dataset.theme === "dark" ? "dark" : "light")
  setPresent(page.dataset.present === "on")
  setComposeType("")
  copyFormat.value = fmt
  introInput.value = intro
  doneGroup.open = !doneCollapsed
  input.value = localStorage.getItem(DRAFT_KEY) || ""
  autosize()
  listenList(openList, false)
  listenList(doneList, true)
  render()

  required("copySel").addEventListener("click", () => void copyIds([...selected]))
  required("selToggle").addEventListener("click", () => selectVisible(selected.size !== visibleIds().length))
  required("delSel").addEventListener("click", () => removeIds([...selected]))
  required("clearCopied").addEventListener("click", () => removeIds(doneNotes().map((note) => note.id), "Cleared copied notes"))
  required("clearAll").addEventListener("click", () => {
    const button = required("clearAll")
    if (!armTimer) {
      button.classList.add("armed")
      button.textContent = "Click again to clear all"
      armTimer = window.setTimeout(() => {
        armTimer = 0
        button.classList.remove("armed")
        button.textContent = "Clear all"
      }, 3000)
      return
    }
    window.clearTimeout(armTimer)
    armTimer = 0
    button.classList.remove("armed")
    button.textContent = "Clear all"
    removeIds(notes.map((note) => note.id), "Cleared all notes")
  })
  required("add").addEventListener("click", () => addFromComposer(false))
  input.addEventListener("input", () => {
    autosize()
    localStorage.setItem(DRAFT_KEY, input.value)
  })
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      addFromComposer(event.ctrlKey || event.metaKey)
    }
  })
  typeGroup.addEventListener("valuechange", (event) => {
    if (syncing) return
    const value = asStrings(detail<unknown>(event))[0] ?? ""
    const type = isNoteType(value) ? value : ""
    composeType = type
    input.placeholder = type ? `Write a ${TYPE_LABEL[type].toLowerCase()}…` : "Write a note…"
  })
  copyFormat.addEventListener("valuechange", (event) => {
    const value = detail<unknown>(event)
    const next = typeof value === "string" ? value : asStrings(value)[0]
    if (!isCopyFormat(next)) return
    fmt = next
    localStorage.setItem("scratchpad.copyFormat", fmt)
    paint()
  })
  introInput.addEventListener("input", () => {
    intro = introInput.value
    localStorage.setItem("scratchpad.copyIntro", intro)
    paintPreview()
  })
  required("theme").addEventListener("click", () => setTheme(page.dataset.theme === "dark" ? "light" : "dark"))
  presentToggle.addEventListener("pressedchange", (event) => {
    if (syncing) return
    setPresent(Boolean(detail<unknown>(event)))
  })
  required("help").addEventListener("click", () => {
    keysDialog.open = true
  })
  required("commandsBtn").addEventListener("click", () => openCommands())
  required("command").addEventListener("action", (event) => runCommand(String(detail<unknown>(event))))
  tabs.addEventListener("valuechange", (event) => {
    const next = detail<unknown>(event) === "answer" ? "answer" : "notes"
    if (next === "answer") {
      claude.answer.unseen = false
      required("ansDot").hidden = true
      void claude.refreshAnswer().then(() => renderAnswer())
    }
  })
  doneGroup.addEventListener("openchange", (event) => {
    doneCollapsed = !detail<boolean>(event)
    page.dataset.done = doneCollapsed ? "closed" : "open"
    localStorage.setItem("scratchpad.doneCollapsed", doneCollapsed ? "1" : "0")
    render()
  })
  document.addEventListener("keydown", handleKey)
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a" && view() === "notes") {
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return
      if (notes.length) {
        event.preventDefault()
        event.stopPropagation()
        selectVisible(true)
      }
    }
  }, true)
  window.addEventListener("storage", (event) => {
    if (claude.state.mode === "on" || event.key !== KEY || editingId) return
    notes = loadNotes(event.newValue)
    selected.clear()
    render()
  })
  required("connectBtn").addEventListener("click", () => {
    if (claude.state.mode === "reconnect") void claude.reconnect()
    else void claude.connectFolder()
  })
  required("connectDismiss").addEventListener("click", () => {
    localStorage.setItem("scratchpad.connectDismissed", "1")
    claude.paint()
  })
  required("disconnectBtn").addEventListener("click", () => void claude.disconnect())
  followSwitch.addEventListener("checkedchange", (event) => claude.setFollow(Boolean(detail<unknown>(event))))
  required("sessionPop").addEventListener("openchange", (event) => {
    if (detail<boolean>(event)) claude.paintList()
  })
  required("sessList").addEventListener("valuechange", (event) => {
    const id = String(detail<unknown>(event) ?? "")
    if (!id || id === claude.state.current?.id) return
    void claude.choose(id).then(() => {
      required<OpenEl>("sessionPop").open = false
    })
  })
  ansBlocks.addEventListener("valuechange", (event) => {
    if (syncing) return
    takeAnswer("f", asStrings(detail<unknown>(event)))
  })
  ansProgressBlocks.addEventListener("valuechange", (event) => {
    if (syncing) return
    takeAnswer("p", asStrings(detail<unknown>(event)))
  })
  required("answerList").addEventListener("click", (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const button = target.closest("button[data-act='add1']")
    const item = button?.closest("ui-listbox-item")
    const key = item?.getAttribute("value")
    if (!key) return
    event.preventDefault()
    event.stopPropagation()
    addFromAnswer([key])
  }, true)
  required("ansAdd").addEventListener("mousedown", (event) => event.preventDefault())
  required("ansAdd").addEventListener("click", () => addFromAnswer())
  required("ansPrev").addEventListener("click", () => claude.stepAnswer(-1))
  required("ansNext").addEventListener("click", () => claude.stepAnswer(1))
  document.addEventListener("selectionchange", () => {
    const selection = getSelection()
    const node = selection?.anchorNode
    const inside = !!node && required("answerList").contains(node.nodeType === 1 ? node : node.parentNode)
    const text = inside ? selection?.toString().trim() ?? "" : ""
    if (text === ansHighlight) return
    ansHighlight = text
    if (!text && ansPending) {
      ansPending = false
      renderAnswer()
    } else paintAnswer()
  })
  new ResizeObserver(placeToast).observe(required("composer"))
  const agent = createAgent({
    allow: (step) => (step.confirm ? window.confirm(step.confirm) : true),
  })
  try {
    registerTools(agent, { allow: () => true })
  } catch {
    /* Browsers without WebMCP ignore the bridge. */
  }
  void claude.init()
}

bind()
