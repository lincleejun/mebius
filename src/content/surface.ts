import tokens from "../ui/tokens.css"
import glass from "../ui/glass.css"
import { mark, strokeIcon, tones } from "../ui/controls"
import { isChinese, localize, themeName, type Preferences } from "../core/model"
import { own } from "./paragraphs"
const base = `
 :host{all:initial!important;position:fixed!important;inset:auto!important;z-index:2147483647!important;padding:0!important;margin:0!important;border:none!important;width:auto!important;height:auto!important;background:transparent!important;overflow:visible!important;pointer-events:none!important}
 *{box-sizing:border-box}
 svg{display:block;flex:none}
 .body{font:var(--fs-body)/1.5 var(--font-sans);color:var(--ink);font-variant-numeric:tabular-nums;letter-spacing:normal;text-align:start;-webkit-font-smoothing:antialiased}
 .card{pointer-events:auto;position:fixed;isolation:isolate;border-radius:var(--radius);overflow-wrap:anywhere}
 .message{display:flex;align-items:center;gap:10px}
 .status{flex:none;color:var(--success)}
 .status.busy{width:16px;height:16px;border:2px solid var(--ray);border-right-color:transparent;border-radius:50%}
 .error{color:var(--error)}
 button{cursor:pointer;background:none;color:var(--mark);font:560 13px/1 var(--font-sans);border:0;border-radius:var(--radius-xs);min-height:32px;min-width:32px;padding-inline:10px;white-space:nowrap}
 button:hover{background:var(--accent-soft)}
 button:focus-visible{outline:2px solid var(--mark);outline-offset:-1px}
 .key,.close{color:var(--muted)}
 .key{min-height:24px;font-weight:500;background:var(--inset)}
 .key:hover,.close:hover{color:var(--ink);background:var(--menu)}
 .close{display:grid;place-items:center;padding:0}
 .toast{left:50%;bottom:max(24px,env(safe-area-inset-bottom));transform:translateX(-50%);width:max-content;max-width:min(440px,calc(100vw - 24px));min-height:48px;padding:8px 18px 8px 15px;border-radius:16px}
 .toast:has(button){padding-right:8px}
 .panel{width:min(340px,calc(100vw - 24px));padding:8px 8px 14px 16px}
 .name{font-size:var(--fs-title);font-weight:620;letter-spacing:-.015em;margin-left:-2px}
 .spacer{flex:1}
 .answer{white-space:pre-wrap;max-height:min(290px,42vh);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;font-size:16px;line-height:1.65;padding:4px 10px 0 0;user-select:text}
 .answer.wait{color:var(--muted);font-size:14px}
 .answer.error{font-size:14px}
 @media (prefers-reduced-motion:no-preference){
   .card{animation:appear .2s var(--curve)}
   .status.busy{animation:turn .8s linear infinite}
   button{transition:background-color .15s,color .15s}
   @keyframes appear{from{opacity:0;translate:0 8px}}
   @keyframes turn{to{rotate:1turn}}
 }
`
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  if (text !== undefined) el.textContent = text
  return el
}
export class Surface {
  readonly host = document.createElement("div")
  readonly body = element("div", "body")
  private root = this.host.attachShadow({ mode: "closed" })
  constructor(prefs: Preferences, extra = "") {
    this.host.setAttribute(own, "ui")
    this.host.translate = false
    this.body.dataset.theme = themeName(prefs.theme)
    this.body.lang = isChinese(prefs.locale) ? "zh-CN" : "en"
    this.body.dir = "ltr"
    this.root.append(this.body)
    const styles = new CSSStyleSheet()
    styles.replaceSync(tokens + glass + base + extra)
    this.root.adoptedStyleSheets = [styles]
    this.mount()
  }
  mount() {
    const parent =
      (document.fullscreenElement instanceof HTMLVideoElement ? null : document.fullscreenElement) ??
      document.documentElement
    if (this.host.matches(":popover-open")) this.host.hidePopover()
    if (this.host.parentElement !== parent) parent.append(this.host)
    if ("showPopover" in this.host && !this.host.matches(":popover-open")) {
      this.host.popover = "manual"
      try {
        this.host.showPopover()
      } catch {}
    }
  }
  remove() {
    this.host.remove()
  }
}
interface Notice {
  error?: boolean
  action?: string
  click?: () => void
  duration?: number
  busy?: boolean
  cancel?: () => void
}
let previous: (() => void) | undefined
export function dismiss() {
  previous?.()
}
export function toast(
  prefs: Preferences,
  message: string,
  { error, action, click, duration = 3000, busy, cancel }: Notice = {},
) {
  dismiss()
  const ui = new Surface(prefs)
  const panel = element("div", "card glass toast message")
  const dot = element("span", "status" + (error ? " error" : busy ? " busy" : ""))
  dot.ariaHidden = "true"
  if (!busy) dot.append(strokeIcon(tones[error ? "error" : "pass"], 20))
  panel.setAttribute("role", error ? "alert" : "status")
  panel.append(dot, element("span", "", message))
  const lifecycle = new AbortController()
  const timer = duration ? setTimeout(close, duration) : undefined
  function close() {
    if (previous !== close) return
    previous = undefined
    clearTimeout(timer)
    lifecycle.abort()
    ui.remove()
  }
  if (action && click) {
    const button = element("button", "", action)
    button.onpointerdown = (e) => e.preventDefault()
    button.onclick = () => {
      close()
      click()
    }
    panel.append(button)
  }
  if (cancel) {
    const button = element("button", "key", "Esc")
    button.title = localize(prefs.locale)("取消", "Cancel")
    button.onpointerdown = (e) => e.preventDefault()
    button.onclick = () => {
      close()
      cancel()
    }
    panel.append(button)
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          close()
          cancel()
        }
      },
      { capture: true, signal: lifecycle.signal },
    )
  }
  ui.body.append(panel)
  previous = close
  return close
}

export function selectionCard(
  prefs: Preferences,
  rect: DOMRect | undefined,
  result: Promise<string>,
  controller: AbortController,
) {
  dismiss()
  const tr = localize(prefs.locale)
  const ui = new Surface(prefs)
  const box = element("div", "card glass panel")
  box.setAttribute("role", "dialog")
  box.ariaLabel = tr("划词翻译", "Selection")
  const head = element("div", "message")
  const copy = element("button", "", tr("复制", "Copy"))
  copy.hidden = true
  const close = element("button", "close")
  close.append(strokeIcon("M7 7l10 10M7 17 17 7", 18))
  close.ariaLabel = tr("关闭", "Close")
  head.append(mark(20), element("span", "name", "Mebius"), element("span", "spacer"), copy, close)
  const body = element("div", "answer wait", tr("翻译中…", "Translating…"))
  body.dir = "auto"
  body.setAttribute("aria-live", "polite")
  box.append(head, body)
  ui.body.append(box)
  function place() {
    const w = box.offsetWidth,
      h = box.offsetHeight
    const x = rect?.left ?? innerWidth / 2 - w / 2
    let y = rect ? rect.bottom + 8 : innerHeight / 2 - h / 2
    if (rect && y + h + 10 > innerHeight) y = rect.top - 8 - h
    box.style.left = Math.max(12, Math.min(innerWidth - w - 12, x)) + "px"
    box.style.top = Math.max(12, Math.min(innerHeight - h - 12, y)) + "px"
  }
  place()
  const { signal } = controller
  function finish() {
    if (previous === finish) previous = undefined
    controller.abort()
    ui.remove()
  }
  previous = finish
  close.onclick = finish
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.composedPath().includes(ui.host)) finish()
    },
    { capture: true, signal },
  )
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") finish()
    },
    { capture: true, signal },
  )
  window.addEventListener("resize", place, { signal })
  window.addEventListener("scroll", finish, { signal, once: true })
  void result.then(
    (text) => {
      if (signal.aborted) return
      body.className = "answer"
      body.textContent = text
      copy.hidden = false
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(text)
          copy.textContent = tr("已复制", "Copied")
        } catch {
          const range = document.createRange()
          range.selectNodeContents(body)
          const s = ui.body.ownerDocument.getSelection()
          s?.removeAllRanges()
          s?.addRange(range)
        }
      }
      place()
    },
    (e) => {
      if (signal.aborted) return
      body.className = "answer error"
      body.textContent = e.message
      place()
    },
  )
}
