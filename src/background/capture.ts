import { send } from "../core/bridge"
import { fail } from "../core/errors"
import { localBase, type Action, type Mood } from "../core/model"
import { allowed, settings } from "./store"

interface Capture {
  tabId: number
  frameId: number
  token: string
}
let session: Capture | undefined
let closing: Promise<void> | undefined
const initialized = chrome.storage.session.get("audio").then((value) => {
  session = value.audio as Capture | undefined
})
async function active(): Promise<Capture | undefined> {
  await initialized
  return session
}
async function deliver(session: Capture, action: Action) {
  const { tabId, frameId } = session
  return chrome.tabs.sendMessage(tabId, { kind: "perform", action }, { frameId })
}
export async function stopCapture(tabId?: number, reason?: string, frameId?: number) {
  const ctx = await active()
  if (
    !ctx ||
    (tabId !== undefined && ctx.tabId !== tabId) ||
    (frameId !== undefined && ctx.frameId !== frameId)
  )
    return
  if (session !== ctx) return
  session = undefined
  closing = shutdown(ctx, reason).finally(() => {
    closing = undefined
  })
  await closing
}
async function shutdown(ctx: Capture, reason?: string) {
  await chrome.storage.session.remove("audio")
  await Promise.allSettled([
    chrome.runtime.sendMessage({ to: "offscreen", cmd: "stop", token: ctx.token }),
    chrome.action.setBadgeText({ tabId: ctx.tabId, text: "" }),
    chrome.tabs.sendMessage(
      ctx.tabId,
      { kind: "float-activity", activity: { captions: false, audio: false } },
      { frameId: 0 },
    ),
    deliver(ctx, { op: "audio", on: false }),
  ])
  if (reason) await deliver(ctx, { op: "problem", error: reason }).catch(() => {})
  if (!session && (await chrome.offscreen.hasDocument()))
    await chrome.offscreen.closeDocument().catch(() => {})
}
export async function resetCapture(tabId: number, frameId?: number) {
  const ctx = await active()
  if (!ctx || ctx.tabId !== tabId || ctx.frameId !== frameId) return
  await send({ to: "offscreen", cmd: "reset", token: ctx.token })
}
type Heard = { token: string } & (
  | { kind: "speech-line"; id: number; text: string; translated?: string; failed?: boolean }
  | { kind: "speech-mood"; mood: Mood }
  | { kind: "speech-ended"; error?: string }
)
export async function acceptLine(msg: Heard) {
  const ctx = await active()
  if (!ctx || ctx.token !== msg.token) return
  if (msg.kind === "speech-ended") {
    await stopCapture(ctx.tabId, msg.error)
    return
  }
  try {
    if (msg.kind === "speech-mood") await deliver(ctx, { op: "mood", mood: msg.mood })
    else {
      const { id, text, translated, failed } = msg
      await deliver(ctx, { op: "spoken", id, text, translated, failed })
    }
  } catch {
    await stopCapture(ctx.tabId)
  }
}
let starting = false
export async function startCapture(tabId: number, frameId: number) {
  if (starting) fail("audioBusy")
  starting = true
  try {
    const { speech, prefs, service } = await settings()
    if (!service) fail("config")
    if (!speech) fail("noSpeech")
    await allowed(speech)
    await allowed(service)
    if (await active()) fail("audioBusy")
    if (closing) await closing
    if (speech.url === localBase + "/v1/audio/transcriptions" && !speech.key) {
      try {
        const r = await fetch(localBase + "/health", {
          credentials: "omit",
          redirect: "error",
          cache: "no-store",
          signal: AbortSignal.timeout(1500),
        })
        await r.body?.cancel()
      } catch {
        fail("speechOffline")
      }
    }
    const { active: isActive } = await chrome.tabs.get(tabId)
    if (!isActive) fail("capture")
    const ctx = { tabId, frameId, token: crypto.randomUUID() }
    session = ctx
    try {
      await chrome.storage.session.set({ audio: ctx })
      if (!(await chrome.offscreen.hasDocument()))
        await chrome.offscreen.createDocument({
          url: "offscreen.html",
          reasons: [chrome.offscreen.Reason.USER_MEDIA],
          justification:
            "Translate the active tab’s audio only while the user has turned on live transcription.",
        })
      const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId })
      await send({
        to: "offscreen",
        cmd: "start",
        streamId,
        token: ctx.token,
        speech,
        pair: { from: prefs.from, to: prefs.to, revision: prefs.revision },
      })
      if ((await active())?.token !== ctx.token) fail("canceled")
      const applied = await deliver(ctx, { op: "audio", on: true })
      if (!applied?.ok) fail("capture")
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#0a5bc4" })
      await chrome.action.setBadgeText({ tabId, text: "●" })
    } catch {
      await stopCapture(tabId)
      fail("capture")
    }
  } finally {
    starting = false
  }
}
chrome.tabs.onRemoved.addListener((tabId) => {
  void stopCapture(tabId)
})
chrome.tabs.onUpdated.addListener((tabId, delta) => {
  if (delta.status === "loading" || delta.url) void stopCapture(tabId)
})
chrome.tabCapture.onStatusChanged.addListener((info) => {
  if (info.status === "stopped" || info.status === "error")
    void stopCapture(info.tabId, info.status === "error" ? "capture" : undefined)
})
