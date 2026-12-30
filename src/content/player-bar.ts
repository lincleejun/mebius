import { send } from "../core/bridge"
import { explainSurfaceError } from "../core/errors"
import type { FloatActivity, FloatConfig } from "../core/float"
import { isChinese, localize } from "../core/model"
import { el, mark, span } from "../ui/controls"

export const waitingForCaptions = (tr: ReturnType<typeof localize>) =>
  tr(
    "等待字幕。可在扩展面板导入字幕或开启转写。",
    "Waiting for captions. Import a file or start transcription in the panel.",
  )
const styles = `
:host{display:block!important;position:relative;flex:none;width:48px;height:auto;font:500 13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
button{all:unset;box-sizing:border-box;position:relative;display:grid;place-items:center;width:100%;height:100%;min-height:36px;color:#fff;--ray:#fff;cursor:pointer}
button[aria-pressed=true]{--ray:#69b4ff}
button::after{content:"";position:absolute;left:12px;right:12px;bottom:3px;height:3px;border-radius:2px;background:#69b4ff;transform:scaleX(0);transform-origin:left}
button[aria-pressed=true]::after{transform:none}
button:focus-visible{outline:2px solid #fff;outline-offset:-3px;border-radius:12px}
[role=status]{position:absolute;right:-60px;bottom:calc(100% + 22px);width:max-content;max-width:250px;padding:6px 10px;border-radius:8px;background:rgb(8 16 25/.9);color:#fff;text-align:left;white-space:normal;pointer-events:none;opacity:0}
[role=status]:not(:empty),button:is(:hover,:focus-visible)+[role=status]{opacity:1}
[role=status]:empty::before{content:attr(data-label)}
@media (prefers-reduced-motion:no-preference){button::after,[role=status]{transition:transform .2s,opacity .12s}button[aria-busy=true]::after{animation:write 1.1s ease-in-out infinite}@keyframes write{0%{transform:scaleX(0)}60%,100%{transform:none}}}
@media (prefers-reduced-motion:reduce){button[aria-busy=true]::after{transform:none;opacity:.6}}
`
// A captions switch among YouTube's own controls. Unlike the floating button it is still there in full screen.
export function playerBar(changed: (a: FloatActivity) => void) {
  if (!/(^|\.)youtube\.com$/.test(location.hostname)) return
  const host = document.createElement("div")
  host.setAttribute("data-rove-translate", "bar")
  host.translate = false
  const root = host.attachShadow({ mode: "closed" })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(styles)
  root.adoptedStyleSheets = [sheet]
  const toggle = el("button", "", mark(24))
  toggle.type = "button"
  const tip = span("")
  tip.role = "status"
  root.append(toggle, tip)
  let config: FloatConfig | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  // The player also listens on its controls: Space would pause and a double click would leave full screen.
  for (const type of ["click", "dblclick", "keydown", "keyup", "mousedown", "pointerdown"])
    host.addEventListener(type, (e) => e.stopPropagation())
  function say(text: string) {
    clearTimeout(timer)
    tip.textContent = text
    timer = setTimeout(() => (tip.textContent = ""), 3800)
  }
  toggle.onclick = async (e) => {
    if (!e.isTrusted || toggle.ariaBusy === "true" || !config) return
    toggle.ariaBusy = "true"
    tip.textContent = ""
    try {
      const result = await send<(FloatActivity & { waiting?: boolean }) | undefined>({
        kind: "float",
        intent: { op: "captions" },
      })
      if (result) changed(result)
      if (result?.waiting) say(waitingForCaptions(localize(config.locale)))
    } catch (error) {
      say(explainSurfaceError(error, config.locale))
    } finally {
      toggle.ariaBusy = "false"
    }
  }
  function place() {
    if (!config?.enabled || config.hidden) return host.remove()
    const controls = document.querySelector("#movie_player .ytp-right-controls")
    if (!controls || controls.contains(host)) return
    const cc = controls.querySelector(".ytp-subtitles-button")
    if (cc) cc.before(host)
    else controls.prepend(host)
  }
  // ponytail: one lookup a second. YouTube builds its controls late and rebuilds them between videos.
  setInterval(place, 1000)
  return (next: FloatConfig, activity: FloatActivity) => {
    config = next
    const tr = localize(next.locale)
    host.lang = isChinese(next.locale) ? "zh-CN" : "en"
    toggle.ariaPressed = String(!!activity.captions)
    toggle.ariaLabel = activity.audio
      ? tr("停止转写", "Stop transcription")
      : activity.captions
        ? tr("关闭双语字幕", "Turn off captions")
        : tr("双语字幕", "Bilingual captions")
    tip.dataset.label = "Mebius · " + toggle.ariaLabel
    place()
  }
}
