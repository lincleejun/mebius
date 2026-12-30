import { send } from "../core/bridge"
import type { FloatConfig, FloatActivity, FloatIntent } from "../core/float"
import { isChinese, localize, themeName, type PublicSettings } from "../core/model"
import { explainSurfaceError } from "../core/errors"
import { compactPaths, div, el, mark, span, strokeIcon } from "../ui/controls"
import tokens from "../ui/tokens.css"
import glass from "../ui/glass.css"
import styles from "./float.css"
import { playerBar, waitingForCaptions } from "./player-bar"
import { observeReading } from "./reading-state"

const request = <T = void>(intent: FloatIntent) => send<T>({ kind: "float", intent })

// The idle script is top-frame only. It never imports the reader or touches the page's text.
function install() {
  let config: FloatConfig | undefined
  let activity: FloatActivity = {}
  let ui: ReturnType<typeof create> | undefined
  let stale = false,
    version = 0
  let pending = false
  observeReading((busy) => {
    pending = busy
    ui?.progress(busy)
  })
  const bar = playerBar((next) => {
    activity = { ...activity, ...next }
    render()
  })
  function render() {
    if (config) bar?.(config, activity)
    if (
      !config?.enabled ||
      config.hidden ||
      document.fullscreenElement ||
      document.designMode === "on" ||
      document.body?.isContentEditable
    ) {
      ui?.destroy()
      ui = undefined
      return
    }
    ui ??= create()
    ui.render(config, activity)
    ui.progress(pending)
  }
  async function refresh() {
    if (document.visibilityState !== "visible") {
      stale = true
      return
    }
    stale = false
    const seq = ++version
    try {
      const next = await request<FloatConfig>({ op: "init" })
      if (seq !== version) return
      config = next
      render()
    } catch {
      if (seq === version && !chrome.runtime?.id) ui?.destroy()
    }
  }
  function sync(data: PublicSettings, reset = false) {
    if (reset) activity = {}
    if (!config) {
      void refresh()
      return
    }
    config = {
      ...config,
      enabled: data.prefs.floating,
      theme: data.prefs.theme,
      locale: data.prefs.locale,
      ready: data.ready,
    }
    render()
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (!chrome.runtime.id || sender.id !== chrome.runtime.id) return
    if (message.kind === "perform" && message.action.op === "prefs")
      sync(message.action.settings, message.action.reset)
    if (message.kind === "float-activity") {
      activity = { ...activity, ...message.activity }
      render()
    }
    if (message.kind === "float-refresh") void refresh()
    if (message.kind === "float-site") {
      if (message.show) {
        void request({ op: "show" }).then(
          () => {
            if (config) config.hidden = false
            render()
            respond({ hidden: false })
          },
          () => respond({ hidden: true }),
        )
        return true
      }
      respond({ hidden: !!config?.hidden })
    }
  })
  document.addEventListener("fullscreenchange", render)
  const contrast = matchMedia("(prefers-color-scheme: dark)")
  contrast.addEventListener("change", () => {
    if (config?.theme === "system") render()
  })
  document.addEventListener("visibilitychange", () => {
    if (stale) void refresh()
  })
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) void refresh()
  })
  void refresh()

  function create() {
    const host = document.createElement("div")
    host.setAttribute("data-rove-translate", "float")
    host.translate = false
    const root = host.attachShadow({ mode: "closed" })
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(tokens + glass + styles)
    root.adoptedStyleSheets = [sheet]
    const word = span("word")
    const trigger = el("button", "trigger glass", mark(24), word)
    trigger.type = "button"
    const control = (glyph: keyof typeof compactPaths, f: (e: MouseEvent) => void) => {
      const b = el("button", "", strokeIcon(compactPaths[glyph], 20), span("word"))
      b.type = "button"
      b.onclick = (e) => {
        if (e.isTrusted) f(e)
      }
      return b
    }
    const cc = control("captions", () => void act("captions"))
    const panel = control("settings", () => void act("panel"))
    const hide = control("eyeOff", (e) => choose(true, e))
    const site = control("page", () => void act("hide"))
    const everywhere = control("globe", () => void act("hide-all"))
    // It takes the place of Hide under the pointer, so a double click changes nothing.
    const back = control("back", (e) => choose(false, e))
    const tray = div("tray glass", cc, panel, hide, site, everywhere, back)
    const tip = div("tip glass")
    tip.role = "status"
    const rail = div("rail", trigger, tray, tip)
    rail.role = "group"
    rail.ariaLabel = "Mebius"
    root.append(rail)
    document.documentElement.append(host)
    for (const b of [site, everywhere, back]) b.hidden = true

    let dragging: { id: number; start: number; pos: number; moved: boolean } | undefined
    let stopClick = false,
      busy = false
    let tipTimer: ReturnType<typeof setTimeout> | undefined
    let closeTimer: ReturnType<typeof setTimeout> | undefined
    let longPress: ReturnType<typeof setTimeout> | undefined
    let tr = localize(config!.locale)
    function position(value: number) {
      rail.style.setProperty("--y", value * 100 + "dvh")
      rail.toggleAttribute("data-bottom", value > 0.65)
    }
    function choose(on: boolean, from?: MouseEvent) {
      const usual = [cc, panel, hide],
        places = [site, everywhere, back]
      for (const b of on ? places : usual) b.hidden = false
      // Hiding the button that has focus would send focus out of the rail and close it.
      if (from) (on ? site : hide).focus({ preventScroll: true })
      for (const b of on ? usual : places) b.hidden = true
      clearTimeout(tipTimer)
      tip.textContent = on
        ? tr(
            "想找回来：点浏览器工具栏里的 Mebius，在面板或设置里打开。",
            "To bring it back, click Mebius in the browser toolbar, then use the panel or Settings.",
          )
        : ""
      if ((from as PointerEvent | undefined)?.pointerType === "touch") deferClose(4600)
    }
    function open() {
      clearTimeout(closeTimer)
      if (!rail.hasAttribute("data-open") && !site.hidden) choose(false)
      if (!dragging?.moved) rail.setAttribute("data-open", "")
    }
    function close() {
      clearTimeout(closeTimer)
      rail.removeAttribute("data-open")
      if (!site.hidden) tip.textContent = ""
    }
    function message(s: string) {
      clearTimeout(tipTimer)
      tip.textContent = s
      tipTimer = setTimeout(() => (tip.textContent = ""), 3800)
    }
    function deferClose(delay = 170) {
      clearTimeout(closeTimer)
      closeTimer = setTimeout(() => {
        if (!rail.matches(":focus-visible") && !root.activeElement?.matches(":focus-visible")) close()
      }, delay)
    }
    rail.addEventListener("focusin", (e) => {
      if (!dragging?.moved && (e.target as Element).matches(":focus-visible")) open()
    })
    rail.onpointerenter = (e) => {
      if (e.isTrusted && e.pointerType !== "touch") open()
    }
    rail.onpointermove = (e) => {
      if (!dragging && e.isTrusted && e.pointerType === "mouse" && !rail.hasAttribute("data-open")) open()
    }
    rail.onpointerleave = (e) => {
      if (e.pointerType !== "touch") deferClose()
    }
    rail.addEventListener("focusout", (e) => {
      if (!(e.relatedTarget instanceof Node) || !rail.contains(e.relatedTarget)) deferClose(0)
    })
    rail.oncontextmenu = (e) => {
      if (!e.isTrusted) return
      e.preventDefault()
      open()
      deferClose(4600)
    }
    rail.onkeydown = (e) => {
      if (!e.isTrusted) return
      if (e.key === "Escape") {
        e.preventDefault()
        trigger.focus({ preventScroll: true })
        close()
      } else if (e.target === trigger && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault()
        const next = Math.max(0, Math.min(1, config!.position + (e.key === "ArrowUp" ? -0.05 : 0.05)))
        if (next !== config!.position) move(next)
      }
      e.stopPropagation()
    }
    function move(y: number) {
      config!.position = y
      position(y)
      void request({ op: "move", position: y }).catch((e) => message(explainSurfaceError(e, config!.locale)))
    }
    trigger.onpointerdown = (e) => {
      if (!e.isTrusted || !e.isPrimary || e.button !== 0) return
      if (e.pointerType === "mouse") open()
      stopClick = false
      const box = rail.getBoundingClientRect()
      dragging = { id: e.pointerId, start: e.clientY, pos: box.top + box.height / 2, moved: false }
      trigger.setPointerCapture(e.pointerId)
      if (e.pointerType === "touch") {
        longPress = setTimeout(() => {
          stopClick = true
          open()
          deferClose(4600)
        }, 470)
      }
    }
    trigger.onpointermove = (e) => {
      if (!e.isTrusted || !dragging || dragging.id !== e.pointerId) return
      const delta = e.clientY - dragging.start
      if (!dragging.moved && Math.abs(delta) < 5) return
      if (!dragging.moved) {
        clearTimeout(longPress)
        dragging.moved = true
        stopClick = true
        rail.setAttribute("data-drag", "")
        close()
      }
      position(Math.max(0, Math.min(1, (dragging.pos + delta) / Math.max(1, innerHeight))))
    }
    function end(e: PointerEvent) {
      if (!dragging || dragging.id !== e.pointerId) return
      clearTimeout(longPress)
      const d = dragging
      dragging = undefined
      rail.removeAttribute("data-drag")
      if (e.pointerType === "touch" && !d.moved && stopClick) deferClose(4600)
      if (!d.moved) return
      if (e.type === "pointerup")
        move(Math.max(0, Math.min(1, (d.pos + e.clientY - d.start) / Math.max(1, innerHeight))))
      else position(config!.position)
    }
    trigger.onpointerup = end
    trigger.onlostpointercapture = end
    trigger.onpointercancel = end
    trigger.onclick = (e) => {
      if (!e.isTrusted) return
      if (stopClick && e.detail) {
        stopClick = false
        return
      }
      void act("page")
    }

    async function act(op: "page" | "captions" | "panel" | "hide" | "hide-all") {
      if (busy) return
      busy = true
      clearTimeout(tipTimer)
      tip.textContent = ""
      rail.ariaBusy = "true"
      try {
        const result = await request<(FloatActivity & { waiting?: boolean }) | undefined>({ op })
        if (op === "hide" || op === "hide-all") {
          if (op === "hide") config!.hidden = true
          else config!.enabled = false
          render()
          return
        }
        if (result) {
          activity = { ...activity, ...result }
          render()
          if (result.waiting) message(waitingForCaptions(tr))
        }
        if (
          op === "panel" ||
          !result ||
          (!rail.matches(":hover") && !root.activeElement?.matches(":focus-visible"))
        )
          close()
      } catch (e) {
        message(explainSurfaceError(e, config!.locale))
      } finally {
        busy = false
        rail.ariaBusy = "false"
      }
    }
    return {
      progress(active: boolean) {
        trigger.ariaBusy = String(active)
        rail.toggleAttribute("data-working", active)
      },
      render(c: FloatConfig, a: FloatActivity) {
        if (!host.isConnected) document.documentElement.append(host)
        tr = localize(c.locale)
        rail.lang = isChinese(c.locale) ? "zh-CN" : "en"
        rail.dataset.theme = themeName(c.theme)
        if (!dragging) position(c.position)
        rail.toggleAttribute("data-video", !!a.captions)
        const label = !c.ready
          ? tr("选择翻译接口", "Choose service")
          : a.page
            ? tr("恢复原文", "Show original")
            : tr("翻译网页", "Translate page")
        const short = a.page && c.ready ? tr("原文", "Original") : tr("翻译", "Translate")
        if (word.textContent !== short) word.textContent = short
        trigger.ariaLabel = label
        trigger.ariaDescription = tr(
          "上下拖动或按方向键调整位置，长按展开。",
          "Drag or use arrow keys to move. Hold to expand.",
        )
        trigger.ariaPressed = String(!!a.page)
        cc.ariaPressed = String(!!a.captions)
        cc.ariaLabel = a.audio
          ? tr("停止转写", "Stop transcription")
          : a.captions
            ? tr("关闭双语字幕", "Turn off captions")
            : tr("双语字幕", "Bilingual captions")
        panel.ariaLabel = tr("打开扩展面板", "Open extension panel")
        hide.ariaLabel = tr("隐藏悬浮按钮", "Hide this button")
        site.ariaLabel = tr("在本站隐藏", "Hide on this site")
        everywhere.ariaLabel = tr("在所有网站隐藏", "Hide on all sites")
        back.ariaLabel = back.lastChild!.textContent = tr("返回", "Back")
        site.lastChild!.textContent = tr("本站", "This site")
        everywhere.lastChild!.textContent = tr("所有网站", "All sites")
        cc.lastChild!.textContent = tr("字幕", "Captions")
        panel.lastChild!.textContent = tr("面板", "Panel")
        hide.lastChild!.textContent = tr("隐藏", "Hide")
      },
      destroy() {
        clearTimeout(tipTimer)
        clearTimeout(longPress)
        clearTimeout(closeTimer)
        host.remove()
      },
    }
  }
}

const world = globalThis as typeof globalThis & { roveFloatInstalled?: boolean }
if (
  window.top === window &&
  document.contentType === "text/html" &&
  document.documentElement &&
  !world.roveFloatInstalled
) {
  world.roveFloatInstalled = true
  install()
}
