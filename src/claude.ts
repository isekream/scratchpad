import { loadNotes } from "./model"
import type { Note } from "./model"

type SessionInfo = {
  id: string
  project: string
  handle: FileSystemFileHandle
  modified: number
  size: number
  cwd?: string
  custom?: string
  ai?: string
  firstPrompt?: string
  title?: string
  metaSize?: number
}

type ToastOpts = { action?: { label: string; fn: () => void }; error?: boolean }

type ClaudeHost = {
  getNotes: () => Note[]
  setNotes: (notes: Note[]) => void
  clearEditingState: () => void
  toast: (message: string, options?: ToastOpts) => void
  isEditing: () => boolean
  view: () => "notes" | "answer"
  setView: (view: "notes" | "answer") => void
  paintChrome: () => void
  answerChanged: (render: boolean) => void
}

type Turn = { prompt: string; ts?: string; texts: string[] }

type JsonLine = {
  isSidechain?: boolean
  isMeta?: boolean
  toolUseResult?: unknown
  type?: string
  timestamp?: string
  customTitle?: string
  aiTitle?: string
  cwd?: string
  message?: { content?: unknown }
}

const LIVE_MS = 10 * 60 * 1000
const POLL_MS = 3000
const SHOWN = 20

const idb = (() => {
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("scratchpad", 1)
      request.onupgradeneeded = () => request.result.createObjectStore("kv")
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  const run = async <T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>) => {
    const db = await open()
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction("kv", mode)
      const request = fn(tx.objectStore("kv"))
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = () => reject(tx.error)
    })
  }
  return {
    get: (key: string) => run<FileSystemDirectoryHandle | undefined>("readonly", (store) => store.get(key)),
    set: (key: string, value: FileSystemDirectoryHandle) =>
      run("readwrite", (store) => store.put(value, key)),
    del: (key: string) => run("readwrite", (store) => store.delete(key)),
  }
})()

function projectName(session: SessionInfo): string {
  if (session.cwd) {
    const parts = session.cwd.split(/[\\/]/).filter(Boolean)
    return parts[parts.length - 1] || "Claude"
  }
  const parts = session.project.split("-").filter(Boolean)
  return parts[parts.length - 1] || "Claude"
}

function ago(ms: number): string {
  const seconds = (Date.now() - ms) / 1000
  if (seconds < 60) return "just now"
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" })
}

function textFromContent(content: unknown): string {
  if (typeof content === "string") return content
  if (!Array.isArray(content) || content.some((block) => (block as { type?: string }).type === "tool_result")) return ""
  return content
    .filter((block) => (block as { type?: string }).type === "text")
    .map((block) => String((block as { text?: string }).text ?? ""))
    .join("\n")
}

function createClaude(host: ClaudeHost) {
  const state = {
    mode: "off" as "unsupported" | "off" | "reconnect" | "on",
    root: null as FileSystemDirectoryHandle | null,
    projects: null as FileSystemDirectoryHandle | null,
    notesDir: null as FileSystemDirectoryHandle | null,
    sessions: [] as SessionInfo[],
    current: null as SessionInfo | null,
    follow: localStorage.getItem("scratchpad.follow") !== "0",
    withNotes: new Set<string>(),
    candidate: null as string | null,
    candidateHits: 0,
    gen: 0,
    timer: 0,
    polling: false,
  }
  const answer = {
    sid: null as string | null,
    offset: 0,
    turns: [] as Turn[],
    idx: -1,
    follow: true,
    unseen: false,
    shownIdx: -1,
  }
  let writeTimer = 0
  let writing = Promise.resolve()
  let dirty = false
  const decoder = new TextDecoder()

  const setSave = (text: string, error = false) => {
    const el = document.getElementById("saveState")
    if (!el) return
    el.textContent = text
    el.hidden = !text || state.mode !== "on"
    el.classList.toggle("error", error)
    el.title = error ? "Couldn't write to .claude/scratchpad. Your notes are still on screen." : ""
  }

  const paint = () => {
    const dismissed = localStorage.getItem("scratchpad.connectDismissed") === "1"
    const bar = document.getElementById("sessionbar")
    const card = document.getElementById("connectCard")
    const title = document.getElementById("connectTitle")
    const sub = document.getElementById("connectSub")
    const connectBtn = document.getElementById("connectBtn")
    const dismiss = document.getElementById("connectDismiss")
    const sessionBtn = document.getElementById("sessionBtn")
    const tabs = document.getElementById("tabs")
    const tip = document.getElementById("tipAnswer")
    if (bar) bar.hidden = state.mode === "unsupported" || (state.mode === "off" && dismissed)
    if (card) card.hidden = state.mode !== "off" && state.mode !== "reconnect"
    if (title) title.textContent = state.mode === "reconnect" ? "Reconnect to your sessions" : "Save notes per Claude session"
    if (sub) sub.textContent = state.mode === "reconnect" ? "The browser needs your OK again" : "Connect your .claude folder once"
    if (connectBtn) connectBtn.textContent = state.mode === "reconnect" ? "Reconnect" : "Connect"
    if (dismiss) dismiss.hidden = state.mode === "reconnect"
    if (sessionBtn) sessionBtn.hidden = state.mode !== "on"
    if (tabs) tabs.hidden = state.mode !== "on"
    if (tip) tip.hidden = state.mode !== "on"
    const session = state.current
    if (state.mode !== "on") {
      setSave("")
      if (host.view() === "answer") host.setView("notes")
      host.paintChrome()
      return
    }
    const dot = document.getElementById("sessDot")
    const proj = document.getElementById("sessProj")
    const sessTitle = document.getElementById("sessTitle")
    const badge = document.getElementById("followBadge")
    dot?.classList.toggle("live", !!session && Date.now() - session.modified < LIVE_MS)
    if (proj) proj.textContent = session ? projectName(session) : "No sessions yet"
    if (sessTitle) sessTitle.textContent = session?.title ?? ""
    if (badge) {
      badge.textContent = state.follow ? "Auto" : "Pinned"
      badge.classList.toggle("auto", state.follow)
      badge.title = state.follow ? "Follows whichever session is active" : "Stays on this session"
    }
    if (sessionBtn && session) {
      sessionBtn.title = `${session.cwd ?? session.project}\nSession ${session.id}\nClick to switch session`
    }
    const follow = document.getElementById("followSwitch") as HTMLElement & { checked?: boolean }
    if (follow) follow.checked = state.follow
    host.paintChrome()
  }

  const paintList = () => {
    const list = document.getElementById("sessList")
    if (!list) return
    const currentId = state.current?.id
    list.replaceChildren(
      ...state.sessions.slice(0, SHOWN).map((session) => {
        const item = document.createElement("ui-listbox-item")
        item.setAttribute("value", session.id)
        item.className = "sess-item"
        const live = Date.now() - session.modified < LIVE_MS
        const hasNotes = state.withNotes.has(session.id) || (session.id === currentId && host.getNotes().length > 0)
        item.innerHTML = `<span class="dot${live ? " live" : ""}"></span><span class="t"></span>${
          hasNotes ? `<span class="badge">notes</span>` : ""
        }<span class="m"></span>`
        const title = item.querySelector(".t")
        const meta = item.querySelector(".m")
        if (title) title.textContent = session.title ?? "Untitled session"
        if (meta) meta.textContent = `${projectName(session)} · ${ago(session.modified)}`
        return item
      }),
    )
    const box = list as HTMLElement & { value?: string | null }
    box.value = currentId ?? null
    if (!state.sessions.length) {
      list.replaceChildren()
      const empty = document.createElement("p")
      empty.className = "hint"
      empty.textContent = "No Claude sessions found yet."
      list.append(empty)
    }
  }

  async function meta(session: SessionInfo) {
    if (session.metaSize === session.size) return
    try {
      const file = await session.handle.getFile()
      const parse = (text: string) =>
        text
          .split("\n")
          .map((line) => {
            try {
              return JSON.parse(line) as JsonLine
            } catch {
              return null
            }
          })
          .filter((line): line is JsonLine => !!line)
      const pick = (list: JsonLine[]) => {
        for (const line of list) {
          if (line.customTitle) session.custom = line.customTitle
          if (line.aiTitle) session.ai = line.aiTitle
          if (line.cwd) session.cwd = line.cwd
        }
      }
      pick(parse(await file.slice(Math.max(0, file.size - 262144)).text()))
      if (!session.custom && !session.ai && !session.firstPrompt) {
        const head = parse(await file.slice(0, 262144).text())
        pick(head)
        const user = head.find((line) => {
          const content = line.message?.content
          return line.type === "user" && !line.isMeta && typeof content === "string" && !content.startsWith("<")
        })
        const content = user?.message?.content
        if (typeof content === "string") session.firstPrompt = content.slice(0, 120).replace(/\s+/g, " ")
      }
      session.title = session.custom || session.ai || session.firstPrompt || "Untitled session"
      session.metaSize = session.size
    } catch {
      session.title ??= "Untitled session"
    }
  }

  async function scan() {
    if (!state.projects) return
    const known = new Map(state.sessions.map((session) => [session.id, session]))
    const found: SessionInfo[] = []
    for await (const [project, handle] of state.projects.entries()) {
      if (handle.kind !== "directory") continue
      for await (const [name, file] of handle.entries()) {
        if (file.kind !== "file" || !name.endsWith(".jsonl")) continue
        const blob = await file.getFile()
        const id = name.slice(0, -6)
        const session = known.get(id) ?? { id, project, handle: file, modified: 0, size: 0 }
        session.handle = file
        session.modified = blob.lastModified
        session.size = blob.size
        session.project = project
        found.push(session)
      }
    }
    found.sort((a, b) => b.modified - a.modified)
    state.sessions = found
    await Promise.all(found.slice(0, SHOWN).map(meta))
    if (state.current) state.current = found.find((session) => session.id === state.current?.id) ?? state.current
  }

  async function readNotes(id: string): Promise<Note[] | null> {
    if (!state.notesDir) return null
    try {
      const handle = await state.notesDir.getFileHandle(`${id}.json`)
      const data = JSON.parse(await (await handle.getFile()).text()) as { notes?: unknown }
      return loadNotes(JSON.stringify(data.notes ?? []))
    } catch {
      return null
    }
  }

  function scheduleWrite() {
    dirty = true
    setSave("Saving…")
    window.clearTimeout(writeTimer)
    writeTimer = window.setTimeout(() => void flush(), 300)
  }

  function flush(): Promise<void> {
    window.clearTimeout(writeTimer)
    if (!dirty || !state.current || state.mode !== "on" || !state.notesDir) return writing
    dirty = false
    const session = state.current
    const notes = host.getNotes()
    if (!notes.length && !state.withNotes.has(session.id)) {
      setSave("")
      return writing
    }
    const data = JSON.stringify(
      {
        sessionId: session.id,
        project: projectName(session),
        cwd: session.cwd ?? null,
        title: session.title ?? null,
        updated: new Date().toISOString(),
        notes,
      },
      null,
      2,
    )
    const dir = state.notesDir
    writing = writing
      .then(async () => {
        const handle = await dir.getFileHandle(`${session.id}.json`, { create: true })
        const writable = await handle.createWritable()
        await writable.write(data)
        await writable.close()
        state.withNotes.add(session.id)
        setSave("Saved")
      })
      .catch(() => setSave("Not saved", true))
    return writing
  }

  async function openSession(session: SessionInfo, opts: { auto?: boolean; migrate?: boolean } = {}) {
    const gen = ++state.gen
    await flush()
    const fromFile = await readNotes(session.id)
    if (gen !== state.gen) return
    state.current = session
    state.candidate = null
    state.candidateHits = 0
    let notes = fromFile ?? []
    const local = loadNotes(localStorage.getItem("scratchpad.notes.v1"))
    host.clearEditingState()
    if (opts.migrate && local.length) {
      const ids = new Set(notes.map((note) => note.id))
      notes = [...notes, ...local.filter((note) => !ids.has(note.id))]
      localStorage.setItem("scratchpad.notes.backup", JSON.stringify(local))
      localStorage.removeItem("scratchpad.notes.v1")
      host.setNotes(notes)
      scheduleWrite()
      host.toast(`Moved ${local.length} note${local.length === 1 ? "" : "s"} into this session`)
    } else {
      host.setNotes(notes)
      if (opts.auto) host.toast(`Switched to ${projectName(session)} · ${session.title ?? "Untitled session"}`)
    }
    paint()
    const changed = await refreshAnswer()
    host.answerChanged(changed || host.view() === "answer")
  }

  async function refreshAnswer(): Promise<boolean> {
    const session = state.current
    if (!session || state.mode !== "on") return false
    if (answer.sid !== session.id) {
      answer.sid = session.id
      answer.offset = 0
      answer.turns = []
      answer.idx = -1
      answer.follow = true
      answer.unseen = false
      answer.shownIdx = -1
    }
    const file = await session.handle.getFile()
    if (file.size < answer.offset) {
      answer.offset = 0
      answer.turns = []
      answer.idx = -1
    }
    if (file.size === answer.offset) return false
    const buf = new Uint8Array(await file.slice(answer.offset).arrayBuffer())
    const newline = buf.lastIndexOf(10)
    if (newline < 0) return false
    answer.offset += newline + 1
    let gotText = false
    let changed = false
    for (const line of decoder.decode(buf.subarray(0, newline)).split("\n")) {
      let parsed: JsonLine
      try {
        parsed = JSON.parse(line) as JsonLine
      } catch {
        continue
      }
      if (parsed.isSidechain) continue
      if (parsed.type === "user" && !parsed.isMeta && !parsed.toolUseResult) {
        const text = textFromContent(parsed.message?.content)
        if (text.trim() && !/^\s*(<|\[Request interrupted)/.test(text)) {
          answer.turns.push({ prompt: text, ts: parsed.timestamp, texts: [] })
          changed = true
        }
      } else if (parsed.type === "assistant") {
        const content = parsed.message?.content
        const texts = Array.isArray(content)
          ? content
              .filter((block) => (block as { type?: string }).type === "text" && String((block as { text?: string }).text ?? "").trim())
              .map((block) => String((block as { text?: string }).text))
          : []
        if (!texts.length) continue
        if (!answer.turns.length) answer.turns.push({ prompt: "", ts: parsed.timestamp, texts: [] })
        const turn = answer.turns[answer.turns.length - 1]
        if (!turn) continue
        turn.texts.push(...texts)
        turn.ts = parsed.timestamp
        gotText = true
        changed = true
      }
    }
    if (!changed) return false
    const latest = lastTextTurn()
    if (answer.follow || answer.idx < 0) answer.idx = latest
    if (gotText && host.view() !== "answer") answer.unseen = true
    return true
  }

  const lastTextTurn = () => {
    for (let i = answer.turns.length - 1; i >= 0; i--) if (answer.turns[i]?.texts.length) return i
    return -1
  }
  const textTurns = () => answer.turns.map((turn, index) => (turn.texts.length ? index : -1)).filter((index) => index >= 0)

  function stepAnswer(dir: number) {
    const list = textTurns()
    const pos = list.indexOf(answer.idx)
    const next = list[pos + dir]
    if (next == null) return
    answer.idx = next
    answer.follow = next === list[list.length - 1]
    host.answerChanged(true)
  }

  async function poll() {
    if (state.mode !== "on" || state.polling) return
    state.polling = true
    const gen = state.gen
    try {
      await scan()
      const top = state.sessions[0]
      if (state.follow && gen === state.gen && top && top.id !== state.current?.id && !host.isEditing()) {
        state.candidateHits = state.candidate === top.id ? state.candidateHits + 1 : 1
        state.candidate = top.id
        if (state.candidateHits >= 2) await openSession(top, { auto: true })
      }
      if (await refreshAnswer()) host.answerChanged(host.view() === "answer")
      paint()
      const pop = document.getElementById("sessionPop")
      if (pop) pop.hidden = state.mode !== "on"
      if (pop && !pop.hidden && (pop.hasAttribute("data-open") || pop.querySelector("[data-open]"))) paintList()
    } catch (error) {
      const name = error instanceof DOMException ? error.name : ""
      if (name === "NotAllowedError" || name === "SecurityError") {
        state.mode = "reconnect"
        window.clearInterval(state.timer)
        paint()
      }
    } finally {
      state.polling = false
    }
  }

  async function attach(dir: FileSystemDirectoryHandle) {
    state.root = dir
    state.projects = await dir.getDirectoryHandle("projects")
    state.notesDir = await dir.getDirectoryHandle("scratchpad", { create: true })
    state.mode = "on"
    for await (const [name] of state.notesDir.entries()) {
      if (name.endsWith(".json")) state.withNotes.add(name.slice(0, -5))
    }
    await scan()
    const first = state.sessions[0]
    if (first) {
      const pinnedId = localStorage.getItem("scratchpad.pinned")
      const pinned = !state.follow && state.sessions.find((session) => session.id === pinnedId)
      await openSession(pinned || first, { migrate: true })
    }
    paint()
    window.clearInterval(state.timer)
    state.timer = window.setInterval(() => void poll(), POLL_MS)
  }

  async function connectFolder() {
    if (!("showDirectoryPicker" in window)) {
      host.toast("This browser can't share a folder. Notes stay in this browser.", { error: true })
      return
    }
    let dir: FileSystemDirectoryHandle
    try {
      dir = await showDirectoryPicker({ id: "claude-folder", mode: "readwrite" })
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "AbortError") {
        host.toast("Couldn't open the folder picker", { error: true })
      }
      return
    }
    if (dir.name === "projects") {
      host.toast("Pick the .claude folder itself, one level up", { error: true })
      return
    }
    try {
      await dir.getDirectoryHandle("projects")
    } catch {
      host.toast("That's not your .claude folder (no projects inside)", { error: true })
      return
    }
    idb.set("root", dir).catch(() => undefined)
    await attach(dir)
  }

  async function reconnect() {
    if (!state.root) return
    if ((await state.root.requestPermission({ mode: "readwrite" })) === "granted") await attach(state.root)
  }

  async function disconnect() {
    await flush()
    window.clearInterval(state.timer)
    idb.del("root").catch(() => undefined)
    state.mode = "off"
    state.root = null
    state.projects = null
    state.notesDir = null
    state.sessions = []
    state.current = null
    host.clearEditingState()
    host.setNotes(loadNotes(localStorage.getItem("scratchpad.notes.v1")))
    host.clearEditingState()
    host.setView("notes")
    paint()
    host.toast("Disconnected. Notes stay in .claude/scratchpad")
  }

  function setFollow(on: boolean) {
    state.follow = on
    localStorage.setItem("scratchpad.follow", on ? "1" : "0")
    paint()
    if (on) void poll()
  }

  async function choose(id: string) {
    setFollow(false)
    localStorage.setItem("scratchpad.pinned", id)
    const session = state.sessions.find((item) => item.id === id)
    if (session && session.id !== state.current?.id) await openSession(session)
    paintList()
  }

  async function init() {
    if (!("showDirectoryPicker" in window)) {
      state.mode = "unsupported"
      paint()
      return
    }
    paint()
    const dir = await Promise.race([
      idb.get("root"),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 1500)),
    ]).catch(() => undefined)
    if (!dir) {
      paint()
      return
    }
    state.root = dir
    const perm = await dir.queryPermission({ mode: "readwrite" }).catch(() => "denied" as PermissionState)
    if (perm === "granted") {
      await attach(dir).catch(() => {
        state.mode = "reconnect"
        paint()
      })
      return
    }
    state.mode = "reconnect"
    paint()
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) void flush()
    else void poll()
  })
  window.addEventListener("pagehide", () => void flush())

  return {
    state,
    answer,
    paint,
    paintList,
    connectFolder,
    reconnect,
    disconnect,
    setFollow,
    choose,
    init,
    scheduleWrite,
    flush,
    stepAnswer,
    refreshAnswer,
    textTurns,
    lastTextTurn,
    projectName,
  }
}

export { LIVE_MS, ago, createClaude, projectName }
export type { ClaudeHost, SessionInfo, Turn }
