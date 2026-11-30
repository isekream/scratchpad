import { mount } from "@ui-sdk/core/testing"
import { expect, test } from "vitest"
import { noteList } from "../src/note-list"

const markup = `<root aria-label="Open notes">
  <item value="a"><handle>1</handle>Alpha</item>
  <item value="b"><handle>2</handle>Beta</item>
  <item value="c"><handle>3</handle>Gamma</item>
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
