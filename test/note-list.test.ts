import { mount } from "@ui-sdk/core/testing"
import { expect, test } from "vitest"
import { noteList } from "../src/note-list"

const markup = `<root aria-label="Open notes">
  <item value="a"><handle>1</handle><span class="text">Alpha</span></item>
  <item value="b"><handle>2</handle><span class="text">Beta</span></item>
  <item value="c"><handle>3</handle><span class="text">Gamma</span></item>
</root>`

test("arrow keys move one tab stop and space toggles the focused note", async () => {
  const view = mount(noteList, { defaultValue: ["a", "b", "c"] }, markup)
  try {
    expect(view.root.getAttribute("aria-multiselectable")).toBe("true")
    expect(view.root.querySelectorAll("[tabindex='0']")).toHaveLength(1)
    view.part("item", "a")?.focus()
    view.api.focusItem("a")
    await view.keys("ArrowDown", " ")
    expect(view.state.selected).toEqual(["b"])
    expect(view.part("item", "b")?.getAttribute("aria-selected")).toBe("true")
    expect(view.part("item", "a")?.getAttribute("aria-selected")).toBe("false")
  } finally {
    view.unmount()
  }
})

test("shift-click and ctrl-click on note text change the selection", async () => {
  const view = mount(noteList, { defaultValue: ["a", "b", "c"] }, markup)
  try {
    view.part("item", "a")?.focus()
    view.api.focusItem("a")
    await view.keys(" ")
    const text = view.part("item", "c")?.querySelector(".text")
    expect(text).toBeTruthy()
    text?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: true }))
    expect(view.state.selected).toEqual(["a", "b", "c"])
    view.part("item", "b")?.querySelector(".text")?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }),
    )
    expect(view.state.selected).toEqual(["a", "c"])
  } finally {
    view.unmount()
  }
})

test("alt+arrow and moveItem both reorder the list", async () => {
  const view = mount(noteList, { defaultValue: ["a", "b", "c"] }, markup)
  try {
    view.part("item", "a")?.focus()
    view.api.focusItem("a")
    await view.keys("Alt+ArrowDown")
    expect(view.state.value).toEqual(["b", "a", "c"])
    expect(view.part("item", "b")?.querySelector("[data-slot='note-list-handle']")).toBeTruthy()
    expect(view.api.moveItem("b", 2)).toBe(true)
    expect(view.state.value).toEqual(["a", "c", "b"])
  } finally {
    view.unmount()
  }
})
