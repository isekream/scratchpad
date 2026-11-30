import {
  createChange,
  createReorder,
  createRovingFocus,
  createSelection,
  definePrimitive,
  labelOf,
} from "@ui-sdk/core"
import type { ReorderDraft } from "@ui-sdk/core"
import { createParts } from "@ui-sdk/web"

type Boundary = { dir: "up" | "down"; shift: boolean; from: string }

type NoteListOptions = {
  value?: string[]
  defaultValue?: string[]
  selected?: string[]
  defaultSelected?: string[]
  onValueChange?: (value: string[], details: { reason: string; event?: Event }) => void
  onSelectedChange?: (value: string[], details: { reason: string; event?: Event }) => void
  onEdit?: (request: { id: string; x?: number; y?: number }) => void
  onBoundary?: (edge: Boundary) => void
}

type NoteListState = {
  value: string[]
  selected: string[]
  stop: string | null
  moving: ReorderDraft | null
}

type ItemProps = { value?: string; copied?: boolean }

function listsEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index])
}

const noteList = definePrimitive({
  name: "note-list",
  options: {
    value: "list",
    defaultValue: "list",
    selected: "list",
    defaultSelected: "list",
    onValueChange: "callback",
    onSelectedChange: "callback",
    onEdit: "callback",
    onBoundary: "callback",
  },
  controlled: ["value", "selected"],
  state: (options: NoteListOptions): NoteListState => ({
    value: options.value ?? options.defaultValue ?? [],
    selected: options.selected ?? options.defaultSelected ?? [],
    stop: null,
    moving: null,
  }),
  sync: (options: NoteListOptions) => ({
    ...(options.value === undefined ? {} : { value: options.value }),
    ...(options.selected === undefined ? {} : { selected: options.selected }),
  }),
  agent: {
    actions: ["focusItem", "moveItem", "selectAll", "clearSelection"],
  },
  api: (context) => {
    const change = createChange(context)
    const reorder = createReorder(context, {
      slot: "item",
      key: "value",
      draft: "moving",
      set: (value, details) => change("value", value, details),
      label: (key) => {
        const el = context.element("item", key)
        return el ? labelOf(el) : undefined
      },
    })
    const roving = createRovingFocus<NoteListState, ItemProps>(context, {
      slot: "item",
      key: "stop",
      move: (event, { from, items }) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return undefined
        const keys = items.map((item) => item.key)
        const index = keys.indexOf(from.key)
        if (index < 0) return undefined
        let next = index
        if (event.key === "ArrowDown") next = index + 1
        else if (event.key === "ArrowUp") next = index - 1
        else if (event.key === "Home") next = 0
        else if (event.key === "End") next = keys.length - 1
        else return undefined
        if (next < 0 || next >= keys.length) return undefined
        return keys[next]
      },
    })
    const selection = createSelection(context, {
      key: "selected",
      set: (value, details) => change("selected", value, details),
      order: () => context.store.get().value,
      multiple: () => true,
    })

    const itemFrom = (event: Event) => {
      const target = event.target
      if (!(target instanceof Node)) return undefined
      return roving.items().find((item) => item.el === target || item.el.contains(target))
    }

    const nudge = (key: string, dir: -1 | 1) => {
      const order = reorder.order(context.store.get())
      const index = order.indexOf(key)
      const dest = index + dir
      if (index < 0 || dest < 0 || dest >= order.length) return false
      return reorder.move(key, dir > 0 ? index + 1 : index - 1)
    }

    return {
      reorder,
      roving,
      selection,
      items: () =>
        roving.items().map((item) => ({
          value: item.key,
          label: labelOf(item.el),
        })),
      focusItem: (key: string) => {
        roving.focus(key)
      },
      moveItem: (key: string, index: number) => reorder.move(key, index),
      selectAll: () => {
        change("selected", [...context.store.get().value], { reason: "all" })
      },
      clearSelection: () => {
        change("selected", [], { reason: "clear" })
      },
      onKeyDown: (event: KeyboardEvent) => {
        const item = itemFrom(event)
        if (!item) return
        const target = event.target instanceof Element ? event.target : null
        const editing = !!target?.closest("[contenteditable='true'], [contenteditable='plaintext-only']")
        if (editing) return
        const key = item.key
        if (event.altKey && !event.ctrlKey && !event.metaKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
          event.preventDefault()
          nudge(key, event.key === "ArrowUp" ? -1 : 1)
          return
        }
        const inButton = !!target?.closest("button, sp-note-handle, [data-slot='note-list-handle']")
        if (inButton && (event.key === " " || event.key === "Enter")) return
        if (event.key === "F2" || (event.key === "Enter" && !event.shiftKey)) {
          event.preventDefault()
          context.options().onEdit?.({ id: key })
          return
        }
        if (event.key === " " && !event.ctrlKey && !event.metaKey) {
          event.preventDefault()
          if (event.shiftKey) selection.extend(key, { reason: "extend", event, additive: true })
          else selection.toggle(key, { reason: "toggle", event })
          return
        }
        const moved = roving.keydown(event, item.el)
        if (moved?.shift && moved.key !== moved.from) {
          selection.extend(moved.key, { reason: "extend", event, from: moved.from, additive: true })
        } else if (
          !moved &&
          !event.defaultPrevented &&
          (event.key === "ArrowDown" || event.key === "ArrowUp") &&
          !event.altKey
        ) {
          context.options().onBoundary?.({
            dir: event.key === "ArrowDown" ? "down" : "up",
            shift: event.shiftKey,
            from: key,
          })
        }
      },
      onPress: (key: string, event?: Event) => {
        const target = event?.target instanceof Element ? event.target : null
        if (target?.closest("button, a, sp-note-handle, [data-slot='note-list-handle']")) return
        const shift = !!event && "shiftKey" in event && !!event.shiftKey
        const mod =
          !!event && (("ctrlKey" in event && !!event.ctrlKey) || ("metaKey" in event && !!event.metaKey))
        if (event instanceof KeyboardEvent && event.key === "Enter") {
          context.options().onEdit?.({ id: key })
          return
        }
        if (shift) {
          selection.extend(key, { reason: "extend", event, additive: true })
          return
        }
        if (mod) {
          selection.toggle(key, { reason: "toggle", event })
          return
        }
        if (target?.closest(".text")) {
          const chosen = target.ownerDocument.getSelection()?.toString()
          if (chosen) return
          const point = event instanceof MouseEvent ? { x: event.clientX, y: event.clientY } : {}
          context.options().onEdit?.({ id: key, ...point })
          return
        }
        selection.toggle(key, { reason: "toggle", event })
      },
    }
  },
  slots: (slot) => ({
    root: slot({
      role: "listbox",
      keys: () => ["ArrowUp", "ArrowDown", "Home", "End", "Enter", " ", "F2", "alt+ArrowUp", "alt+ArrowDown"],
      attrs: (state) => ({
        "aria-multiselectable": "true",
        "aria-orientation": "vertical",
        tabindex: "-1",
        "data-grabbed": state.moving?.pointer ? "" : undefined,
      }),
      on: {
        keydown: (event, { api }) => api.onKeyDown(event),
        focusin: (event, { api, el }) => {
          if (event.target === el) api.roving.focus()
        },
      },
      bind: (el, part) => {
        let previous = ""
        return part.store.subscribe(() => {
          const order = part.api.reorder.order(part.store.get())
          const signature = order.join("\0")
          if (signature === previous) return
          previous = signature
          const byKey = new Map(part.api.roving.items().map((item) => [item.key, item.el]))
          for (const key of order) {
            const node = byKey.get(key)
            if (node?.parentElement === el) el.append(node)
          }
        })
      },
    }),
    item: slot<ItemProps>({
      props: { value: "key", copied: "boolean" },
      role: "option",
      focus: "roving",
      press: ({ api, key }, event) => api.onPress(key, event),
      attrs: (state, part) => ({
        "aria-selected": part.api.selection.isSelected(part.key) ? "true" : "false",
        tabindex: part.api.roving.tabIndex(state, part),
        "data-copied": part.props.copied ? "true" : "false",
        "data-grabbed": part.api.reorder.dragging(state, part.key) ? "" : undefined,
        "data-moving": part.api.reorder.moving(state, part.key) ? "" : undefined,
        "aria-keyshortcuts": "Alt+ArrowUp Alt+ArrowDown",
        "aria-roledescription": "sortable note",
      }),
      on: {
        pointerdown: (event, { api, key }) => {
          const target = event.target instanceof Element ? event.target : null
          if (target?.closest("sp-note-handle, [data-slot='note-list-handle']")) api.reorder.pointerdown(event, key)
          if (event.shiftKey || event.ctrlKey || event.metaKey) event.preventDefault()
        },
      },
      bind: (el, part) => {
        const unbindFocus = part.api.roving.bind(el, part)
        const unbindOrder = part.api.reorder.bind(el, part)
        return () => {
          unbindFocus()
          unbindOrder()
        }
      },
    }),
    handle: slot({
      on: {
        pointerdown: (event, { api, key }) => {
          if (event.button !== 0) return
          api.reorder.pointerdown(event, key)
        },
      },
    }),
  }),
})

const noteListParts = createParts(noteList, {
  root: { tag: "sp-note-list", display: "block", api: ["focusItem", "moveItem", "selectAll", "clearSelection"] },
  item: { tag: "sp-note", display: "block" },
  handle: { tag: "sp-note-handle", display: "block" },
})

export { listsEqual, noteList, noteListParts }
export type { Boundary, NoteListOptions }
