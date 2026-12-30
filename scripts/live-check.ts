import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { expect } from "@playwright/test"
import { localService } from "../src/core/model"
import { configure, rig, shot } from "../tests/e2e/rig"
const output = ".local/live"
mkdirSync(output, { recursive: true })
if (!existsSync(".local/voice.wav")) {
  execFileSync("say", [
    "-v",
    "Samantha",
    "-o",
    ".local/voice.aiff",
    "-r",
    "145",
    "The early train crosses the river at sunrise.",
  ])
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-y",
    "-i",
    ".local/voice.aiff",
    "-ar",
    "16000",
    "-ac",
    "1",
    "-c:a",
    "pcm_s16le",
    ".local/voice.wav",
  ])
}
const speech = "http://127.0.0.1:7887/v1/audio/transcriptions"
const h = await rig("/watch?kind=bare", true)
const results: Record<string, unknown> = {
  date: new Date().toISOString(),
  version: h.ctx.browser()?.version(),
  model: localService.model,
}
const record = (k: string, v: unknown) => {
  results[k] = v
  console.log(k, v)
  writeFileSync(output + "/results.json", JSON.stringify(results, null, 2) + "\n")
}
try {
  const p = await h.open()
  await configure(p, localService.url, { model: localService.model, speech })
  await p.getByRole("button", { name: "视频字幕", exact: true }).click()
  await p.getByRole("button", { name: "转写本页音频" }).click()
  await expect(p.getByRole("button", { name: "停止转写" })).toBeVisible({ timeout: 7000 })
  const t = Date.now()
  await h.page.locator("video").evaluate((v) => (v as HTMLVideoElement).play())
  const cdp = await h.ctx.newCDPSession(h.page)
  const spoken = async () =>
    (await cdp.send("Accessibility.getFullAXTree")).nodes
      .filter((n) => n.role?.value === "StaticText")
      .map((n) => n.name?.value ?? "")
      .join("\n")
  await expect.poll(spoken, { timeout: 17500, intervals: [230, 330, 420] }).toMatch(/train|sunrise/i)
  const originalMS = Date.now() - t
  await expect.poll(spoken, { timeout: 16000, intervals: [90, 160, 200] }).toMatch(/列车|火车|河|日出|清晨/)
  const transcript = (await spoken())
    .split("\n")
    .filter((s) => /train|sunrise|列车|火车|河|日出|清晨/.test(s))
  expect(transcript.join(" ")).toMatch(/[\u4e00-\u9fa5]/)
  record("speech", { originalMS, time: Date.now() - t, transcript })
  await shot(h.page, "speech", output)
  await p.getByRole("button", { name: "停止转写" }).click()
  await expect.poll(() => h.worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
  await h.goto("/watch?kind=native")
  const c = await h.open()
  const ccTime = Date.now()
  await c.getByRole("switch", { name: "视频字幕" }).click()
  await expect.poll(spoken, { timeout: 20000 }).toMatch(/春/)
  record("native", {
    time: Date.now() - ccTime,
    caption: (await spoken()).split("\n").filter((s) => s.includes("春")),
  })
  await shot(h.page, "captions", output)
  await c.getByRole("switch", { name: "视频字幕" }).click()
  await h.goto("/input")
  const field = h.page.locator("textarea")
  await field.fill("我明天一早坐火车去河边。")
  const input = Date.now()
  for (let i = 0; i < 3; i++) await field.press("Space")
  await expect(field).toHaveValue(/train/i, { timeout: 25000 })
  record("input", { time: Date.now() - input, result: await field.inputValue() })
  await shot(h.page, "input", output)
  await h.goto("/")
  const b = await h.open()
  await shot(b, "popup", output)
  const page = Date.now()
  await b.locator(".translate-action").click()
  await expect(h.page.locator("[data-rove-translate=line]")).toHaveCount(6, { timeout: 28000 })
  const text = await h.page.locator("[data-rove-translate=line]").allTextContents()
  expect(text.every((s) => /\p{Script=Han}/u.test(s))).toBe(true)
  record("page", { time: Date.now() - page, text })
  await shot(h.page, "page", output)
  await b.locator(".translate-action").click()
  const opened = h.ctx.waitForEvent("page")
  await b.getByRole("button", { name: "双页 PDF" }).click()
  const view = await opened
  await view.setViewportSize({ width: 1440, height: 1024 })
  await view.locator(".empty h1").waitFor()
  const pdf = Date.now()
  await view
    .locator("#file")
    .setInputFiles({ name: "Railway.pdf", mimeType: "application/pdf", buffer: h.host.pdf })
  const sheet = view.locator('[data-n="1"]')
  await expect(sheet).toHaveAttribute("data-translated", /\d+/, { timeout: 44000 })
  const blocks = await sheet.locator(".text-block").allTextContents()
  record("pdf", { time: Date.now() - pdf, blocks })
  expect(blocks.join("")).toMatch(/火车|列车/)
  await shot(view, "pdf", output)
  record("errors", h.errors)
} catch (e) {
  const p = h.ctx.pages().find((page) => page.url().endsWith("popup.html"))
  console.log("failure", e instanceof Error ? e.message.slice(0, 500) : "unknown")
  for (const page of h.ctx.pages())
    if (page.url().includes("/pdf.html"))
      console.log("pdf", (await page.locator("body").innerText()).slice(0, 300))
  console.log("page", (await h.page.locator("body").ariaSnapshot()).slice(-600))
  if (p) console.log("popup", await p.locator(".notice").allTextContents())
  await shot(h.page, "failure", output)
  process.exitCode = 1
} finally {
  await h.close()
}
