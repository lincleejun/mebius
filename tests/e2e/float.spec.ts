import { test, expect } from "@playwright/test"
import { rig, configure } from "./rig"
import { floatControls } from "./float-controls"

const host = "[data-rove-translate=float]"
const output = "[data-rove-translate=line]"
test("holding the button on a touchscreen reveals controls without sending text", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.close()
    const t = h.page
    await t.setViewportSize({ width: 390, height: 844 })
    const touch = await h.ctx.newCDPSession(t)
    await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 })
    const f = await floatControls(t)
    const { x, y } = await f.locate()
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
    await expect.poll(f.names).toContain("隐藏悬浮按钮")
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await t.waitForTimeout(380)
    expect(await f.names()).toContain("打开扩展面板")
    expect(h.host.calls).toHaveLength(0)
    for (const name of ["隐藏悬浮按钮", "在本站隐藏"]) {
      const { x, y } = await f.locate(name)
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    }
    await expect(t.locator(host)).toHaveCount(0)
    expect(h.host.calls).toHaveLength(0)
  } finally {
    await h.close()
  }
})
test("slow work is indicated, canceling from the same button prevents any late insertions", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.close()
    h.host.state.delay = 850
    const f = await floatControls(h.page)
    await f.click()
    await expect.poll(() => f.state("恢复原文", "busy"), { intervals: [20, 60, 120] }).toBe("true")
    await f.click()
    await expect.poll(f.names).toContain("翻译网页")
    await h.page.waitForTimeout(960)
    await expect(h.page.locator(output)).toHaveCount(0)
    expect(await f.state("翻译网页", "busy")).not.toBe("true")
    h.host.state.delay = 0
    await f.click()
    await expect(h.page.locator(output)).toHaveCount(6)
    expect(await f.state("恢复原文", "busy")).not.toBe("true")
  } finally {
    await h.close()
  }
})
test("the floating button opens setup, follows popup translation and toggles reading on an ordinary page", async () => {
  const h = await rig()
  try {
    const f = await floatControls(h.page)
    await expect(h.page.locator(host)).toHaveCount(1)
    await expect.poll(f.names).toContain("选择翻译接口")
    expect(h.host.calls.length).toBe(0)
    const [setup] = await Promise.all([h.ctx.waitForEvent("page"), f.click()])
    await expect(setup.getByRole("button", { name: "免费接口" })).toBeVisible()
    expect(setup.url()).toMatch(/\/(popup|settings)\.html/)
    expect(h.host.calls.length).toBe(0)
    if (setup.url().endsWith("settings.html")) {
      await setup.close()
      await h.page.bringToFront()
    }
    const panel = await h.open()
    await configure(panel, h.host.origin + "/v1")
    await panel.locator(".translate-action").click()
    await expect(h.page.locator(output)).toHaveCount(6)
    await panel.close()
    await h.page.bringToFront()
    await expect.poll(f.names).toContain("恢复原文")
    await f.click()
    await expect(h.page.locator(output)).toHaveCount(0)
    await expect.poll(f.names).toContain("翻译网页")
    await f.click()
    await expect(h.page.locator(output)).toHaveCount(6)
    const [again] = await Promise.all([h.ctx.waitForEvent("page"), f.click("打开扩展面板")])
    await expect(again.locator(".translate-action")).toContainText("恢复原文")
    await again.locator(".translate-action").click()
    await expect(h.page.locator(output)).toHaveCount(0)
    await expect.poll(f.names).toContain("翻译网页")
  } finally {
    await h.close()
  }
})

test("a vertical drag never translates and position is remembered and clamped across viewports", async () => {
  const h = await rig("/locked")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.close()
    const t = h.page
    const f = await floatControls(t)
    const first = await f.locate()
    await t.mouse.move(first.x, first.y)
    await t.mouse.down()
    await t.mouse.move(first.x - 90, 690, { steps: 20 })
    await t.mouse.up()
    await expect.poll(async () => Math.round((await f.locate()).y)).toBe(690)
    await expect
      .poll(() =>
        h.worker.evaluate(async () => (await chrome.storage.local.get("float-position"))["float-position"]),
      )
      .toBeGreaterThan(0.8)
    await t.reload()
    expect((await f.locate()).y).toBe(690)
    await t.setViewportSize({ width: 390, height: 430 })
    const smaller = await f.locate()
    expect(smaller.y).toBeGreaterThan(350)
    expect(smaller.right).toBeLessThanOrEqual(394)
    await t.mouse.move(smaller.x, smaller.y)
    await t.mouse.down()
    await t.mouse.move(310, 1, { steps: 12 })
    await t.mouse.up()
    await expect.poll(async () => (await f.locate()).top).toBeGreaterThanOrEqual(4)
    expect((await f.locate()).top).toBeLessThan(20)
    expect(h.host.calls).toHaveLength(0)
    await f.click()
    await expect(t.locator(output)).toHaveCount(6)
    await f.click()
    await expect(t.locator(output)).toHaveCount(0)
    expect(await t.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  } finally {
    await h.close()
  }
})

test("hide affects only this hostname, with toolbar undo, restore all and a global off switch", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.close()
    const f = await floatControls(h.page)
    await f.click("隐藏悬浮按钮")
    await f.click("在本站隐藏")
    await expect(h.page.locator(host)).toHaveCount(0)
    await h.page.reload()
    await h.page.waitForLoadState("networkidle")
    await expect(h.page.locator(host)).toHaveCount(0)
    await h.page.goto(h.host.origin.replace("127.0.0.1", "localhost") + "/")
    await expect(h.page.locator(host)).toHaveCount(1)
    await h.goto("/")
    const q = await h.open()
    await q.getByRole("button", { name: "在本站显示悬浮按钮" }).click()
    await expect(h.page.locator(host)).toHaveCount(1)
    await q.close()
    await f.click("隐藏悬浮按钮")
    await f.click("在本站隐藏")
    await expect(h.page.locator(host)).toHaveCount(0)
    const r = await h.open()
    await r.getByRole("button", { name: "设置", exact: true }).click()
    await r.locator("summary").last().click()
    await r.getByRole("button", { name: "全部恢复" }).click()
    await expect(h.page.locator(host)).toHaveCount(1)
    await r.getByRole("switch", { name: "右侧悬浮按钮" }).click()
    await r.getByRole("button", { name: "保存", exact: true }).click()
    await expect(h.page.locator(host)).toHaveCount(0)
    await h.goto("/input")
    const s = await h.open()
    await s.getByRole("button", { name: "设置", exact: true }).click()
    await s.locator("summary").last().click()
    await expect(s.getByRole("switch", { name: "右侧悬浮按钮" })).toHaveAttribute("aria-checked", "false")
    await expect(h.page.locator(host)).toHaveCount(0)
    await s.getByRole("switch", { name: "右侧悬浮按钮" }).click()
    await s.getByRole("button", { name: "保存", exact: true }).click()
    await expect(h.page.locator(host)).toHaveCount(1)
    expect(h.host.calls.length).toBe(0)
  } finally {
    await h.close()
  }
})

test("hide asks where: a double click is harmless, and all sites turns the button off until Settings", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.close()
    const f = await floatControls(h.page)
    await f.click("隐藏悬浮按钮")
    await expect.poll(f.names).toEqual(expect.arrayContaining(["在本站隐藏", "在所有网站隐藏", "返回"]))
    expect(await f.visible()).toContain("工具栏里的 Mebius")
    await h.page.screenshot({ path: "test-results/hide-choice.png" })
    await f.click("返回")
    await expect.poll(f.names).toContain("隐藏悬浮按钮")
    const { x, y } = await f.locate("隐藏悬浮按钮")
    await h.page.mouse.dblclick(x, y)
    await expect(h.page.locator(host)).toHaveCount(1)
    await expect.poll(f.names).toContain("隐藏悬浮按钮")
    await f.click("隐藏悬浮按钮")
    await f.click("在所有网站隐藏")
    await expect(h.page.locator(host)).toHaveCount(0)
    await h.page.goto(h.host.origin.replace("127.0.0.1", "localhost") + "/")
    await h.page.waitForLoadState("networkidle")
    await expect(h.page.locator(host)).toHaveCount(0)
    const q = await h.open()
    await q.getByRole("button", { name: "设置", exact: true }).click()
    await q.locator("summary").last().click()
    await q.getByRole("switch", { name: "右侧悬浮按钮" }).click()
    await q.getByRole("button", { name: "保存", exact: true }).click()
    await expect(h.page.locator(host)).toHaveCount(1)
  } finally {
    await h.close()
  }
})
test("one button per document, no invisible controls in print, no forged page messages or synthetic clicks", async () => {
  const h = await rig("/embed")
  try {
    const panel = await h.open()
    await configure(panel, h.host.origin + "/v1")
    await panel.close()
    const t = h.page
    const f = await floatControls(t)
    await expect(t.locator(host)).toHaveCount(1)
    await expect(t.frameLocator("iframe").locator(host)).toHaveCount(0)
    expect(await t.locator(host).evaluate((node) => node.shadowRoot === null)).toBe(true)
    await t.locator(host).evaluate((el) => {
      window.postMessage({ kind: "float", intent: { op: "page" } }, "*")
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }))
      document.documentElement.style.setProperty("--accent", "red")
    })
    await t.emulateMedia({ media: "print" })
    await expect(t.locator(host)).toHaveCSS("display", "none")
    await t.emulateMedia({ media: "screen", reducedMotion: "reduce" })
    await expect.poll(f.names).toContain("翻译网页")
    expect(h.host.calls.length).toBe(0)
    await f.click("双语字幕")
    await expect.poll(async () => h.host.calls.flatMap((c) => c.texts)).toContain("Spring is in the air.")
    await expect(t.frameLocator("iframe").locator(".ytp-caption-segment")).toHaveCSS("opacity", "0")
    await t.mouse.move(100, 100)
    await f.click("关闭双语字幕")
    await expect(t.frameLocator("iframe").locator(".ytp-caption-segment")).not.toHaveCSS("opacity", "0")
  } finally {
    await h.close()
  }
})

test("the button is operable with the keyboard and synchronizes embedded captions without enabling audio", async () => {
  const h = await rig("/")
  try {
    const panel = await h.open()
    await configure(panel, h.host.origin + "/v1")
    await panel.close()
    const t = h.page
    const f = await floatControls(t)
    await t.bringToFront()
    const point = await f.locate()
    await t.keyboard.press("Tab")
    await expect.poll(f.names).toContain("打开扩展面板")
    await t.keyboard.press("ArrowDown")
    await expect.poll(async () => (await f.locate()).y).toBeGreaterThan(point.y + 25)
    await t.keyboard.press("Enter")
    await expect(t.locator(output)).toHaveCount(6)
    await t.keyboard.press("Escape")
    await expect.poll(f.names).toEqual(["恢复原文"])
    await t.keyboard.press("Space")
    await expect(t.locator(output)).toHaveCount(0)
    await h.goto("/watch?kind=bare")
    await f.click("双语字幕")
    await expect.poll(f.visible).toContain("等待字幕")
    expect(await h.worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
  } finally {
    await h.close()
  }
})
