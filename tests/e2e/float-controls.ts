import { expect, type Page } from "@playwright/test"

// Use Chrome's accessibility tree and real pointer input to exercise the closed shadow root.
export async function floatControls(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  const tree = async () => (await cdp.send("Accessibility.getFullAXTree")).nodes
  async function buttons() {
    const nodes = await tree()
    const group = nodes.find((n) => n.role?.value === "group" && n.name?.value === "Mebius")
    if (!group) return []
    const ids = new Set([group.nodeId])
    for (const node of nodes) {
      if (node.parentId && ids.has(node.parentId)) ids.add(node.nodeId)
    }
    return nodes.filter((n) => ids.has(n.nodeId) && n.role?.value === "button")
  }
  const names = async () => (await buttons()).map((n) => String(n.name?.value))
  async function locate(label?: string) {
    const find = async () => {
      const items = await buttons()
      return label ? items.find((n) => n.name?.value === label) : items[0]
    }
    await expect.poll(find).toBeTruthy()
    const node = (await find())!
    const { model } = await cdp.send("DOM.getBoxModel", { backendNodeId: node.backendDOMNodeId })
    const [left, top, right, , , bottom] = model.border
    return {
      x: Math.round(label ? (left + right) / 2 : right - 18),
      y: Math.round((top + bottom) / 2),
      left,
      right,
      top,
      bottom,
    }
  }
  async function hover() {
    const { x, y } = await locate()
    await page.mouse.move(x, y)
    await expect.poll(async () => (await buttons()).length).toBe(4)
  }
  async function click(name?: string) {
    if (name && !(await names()).includes(name)) await hover()
    if (name) {
      let prev = Infinity
      await expect
        .poll(
          async () => {
            const { left } = await locate(name)
            const change = Math.abs(left - prev)
            prev = left
            return change
          },
          { intervals: [55, 70] },
        )
        .toBeLessThan(0.1)
    }
    const { x, y } = await locate(name)
    await page.mouse.click(x, y)
  }
  async function state(label: string, property: string) {
    const n = (await buttons()).find((v) => v.name?.value === label)
    const raw = n?.properties?.find((p) => p.name === property)?.value
    return raw?.type === "boolean" ? String(Boolean(raw.value)) : String(raw?.value)
  }
  const visible = async () =>
    (await tree())
      .filter((n) => n.role?.value === "StaticText")
      .map((n) => n.name?.value || "")
      .join("\n")
  return { names, locate, click, hover, state, visible }
}
