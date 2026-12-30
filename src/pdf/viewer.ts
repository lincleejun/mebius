import {
  getDocument,
  GlobalWorkerOptions,
  PasswordResponses,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
} from "pdfjs-dist"
import type { ScanBlock } from "./scans"
import { send } from "../core/bridge"
import { explain, fail } from "../core/errors"
import { localize, sameEndpoint, type Settings, type Language } from "../core/model"
import { apertiumSources } from "../core/free"
import {
  applyTheme,
  button,
  div,
  el,
  iconBtn,
  langOptions,
  pick,
  segmented,
  span,
  strokeIcon,
  wordmark,
} from "../ui/controls"
import { mountSheet } from "./sheet"

const asset = (s: string) => chrome.runtime.getURL("pdfjs/" + s)
GlobalWorkerOptions.workerSrc = asset("pdf.worker.min.mjs")
GlobalWorkerOptions.rendererSrc = asset("pdf.renderer.min.mjs")
const bar = document.querySelector<HTMLElement>("#toolbar")!
const viewer = document.querySelector<HTMLElement>("#viewport")!
const file = document.querySelector<HTMLInputElement>("#file")!
const detail = document.querySelector<HTMLDialogElement>("#detail")!
const small = matchMedia("(max-width: 740px)")
let key = 0
let loading: PDFDocumentLoadingTask | undefined
let doc: PDFDocumentProxy | undefined
let info = await send<Settings>({ kind: "settings" })
let tr = localize(info.prefs.locale)
let title = ""
let zoom = 1
let baseWidth = 595,
  baseHeight = 842
let pageNumber = 1
let tracker: IntersectionObserver | undefined
let scrollFrame = 0
let mounts = new Map<number, AbortController>()
let pages: HTMLElement[] = []
let pageInput: HTMLInputElement
let percent: HTMLButtonElement
const gutter = 44 // Room between the two sheets for the bent line that joins a pair.
let pane = "translated"
let target = info.prefs.to
let acceptedService = info.prefs.revision
const scans = new Map<number, ScanBlock[]>()

function openSettings() {
  void chrome.runtime.openOptionsPage()
}
function openFile() {
  file.click()
}
function header() {
  applyTheme(info.prefs)
  tr = localize(info.prefs.locale)
  const left = div("items left-head", wordmark())
  const middle = div("items page-head")
  const right = div("items right-head")
  if (doc) {
    const filename = span("ellipsis file-name", title)
    filename.title = title
    left.append(span("separator"), filename)
    pageInput = el("input", "number")
    pageInput.type = "text"
    pageInput.inputMode = "numeric"
    pageInput.value = String(pageNumber)
    pageInput.ariaLabel = tr("页码", "Page number")
    pageInput.onchange = () => {
      jump(Math.round(Number(pageInput.value)))
      pageInput.value = String(pageNumber)
    }
    pageInput.onkeydown = (e) => {
      if (e.key === "Enter") pageInput.blur()
    }
    pageInput.onfocus = () => pageInput.select()
    percent = button(Math.round(zoom * 100) + "%", "zoom", () => zoomTo(1))
    percent.title = tr("适合宽度", "Fit width")
    middle.append(
      iconBtn("right", tr("上一页", "Previous page"), () => jump(pageNumber - 1)),
      pageInput,
      span("meta", "/ " + doc.numPages),
      iconBtn("right", tr("下一页", "Next page"), () => jump(pageNumber + 1)),
      span("separator"),
      iconBtn("minus", tr("缩小", "Zoom out"), () => zoomTo(zoom - 0.15)),
      percent,
      iconBtn("plus", tr("放大", "Zoom in"), () => zoomTo(zoom + 0.15)),
    )
    const lang = pick(
      target,
      langOptions(info.prefs.locale, false).filter(
        ([id]) =>
          info.service?.protocol !== "apertium" || apertiumSources(info.prefs.from).includes(id as Language),
      ),
      tr("译文语言", "Target language"),
      (v) => {
        target = v as Language
        clearSheets()
        watch()
      },
    )
    const mode = segmented(
      [
        ["source", tr("原文", "Original")],
        ["translated", tr("译文", "Translation")],
      ],
      pane,
      tr("显示", "View"),
      (v) => {
        pane = v
        viewer.dataset.pane = v
      },
    )
    mode.classList.add("mobile-mode")
    right.append(mode, lang.box, iconBtn("folder", tr("打开 PDF", "Open PDF"), openFile))
  }
  right.append(iconBtn("settings", tr("设置", "Settings"), openSettings))
  bar.replaceChildren(left, middle, right)
}
function empty(message?: string) {
  header()
  const group = div("empty")
  const art = strokeIcon(
    "M3 5h7a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM14 5h7a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z",
    88,
  )
  const lines = strokeIcon("M4.5 8h4m-4 6h4m-4 2h2.5M15.5 8h4m-4 2h4m-4 6h2.5").firstElementChild!
  const bent = strokeIcon("M4.5 10.5h5.5l4 3h5.5").firstElementChild!
  art.append(lines, bent)
  group.append(
    art,
    el("h1", "", tr("双页 PDF", "Side-by-side PDF")),
    el(
      "p",
      "",
      tr(
        "左边读原文，右边看译文。两页同步滚动。",
        "Read the original and translation side by side. Both scroll together.",
      ),
    ),
    button(tr("打开 PDF", "Open PDF"), "primary", openFile, "folder"),
    el("p", "hint", tr("也可以把文件拖到这里", "Or drop a file here")),
  )
  if (message) group.append(el("p", "notice error", message))
  const footer = el(
    "p",
    "hint file-privacy",
    tr(
      "PDF 在浏览器内解析。默认只发送要翻译的文字，识别扫描页需单独操作。",
      "PDFs are read locally. Sending a scanned page image is opt-in.",
    ),
  )
  viewer.replaceChildren(group, footer)
  viewer.className = "drop"
}
function inspect(original: string, translated: string) {
  const close = iconBtn("exit", tr("关闭", "Close"), () => detail.close())
  const label = tr("段落对照", "Compare passage")
  const header = div("header", el("h2", "title", label), span("spacer"), close)
  const copy = button(
    tr("复制译文", "Copy translation"),
    "quiet",
    async () => {
      await navigator.clipboard.writeText(translated)
      copy.textContent = tr("已复制", "Copied")
    },
    "copy",
  )
  detail.ariaLabel = label
  detail.replaceChildren(
    header,
    el("p", "passage-original", original),
    el("p", "passage-result", translated),
    div("actions", copy),
  )
  detail.oncancel = null
  detail.showModal()
}
function password(update: (value: string) => void, reason: number) {
  const prompt =
    reason === PasswordResponses.INCORRECT_PASSWORD
      ? tr("密码不正确，请重试。", "Incorrect password. Try again.")
      : tr("输入 PDF 密码", "Enter PDF password")
  const input = el("input", "field")
  input.type = "password"
  input.ariaLabel = prompt
  const form = el("form")
  const ok = button(tr("打开", "Open"), "primary", () => {})
  ok.type = "submit"
  const abort = () => {
    void reset()
    detail.close()
    empty()
  }
  form.append(
    el("p", "title", prompt),
    input,
    div("actions", button(tr("取消", "Cancel"), "quiet", abort), ok),
  )
  form.onsubmit = (e) => {
    e.preventDefault()
    const value = input.value
    input.value = ""
    detail.close()
    update(value)
  }
  detail.oncancel = abort
  detail.ariaLabel = prompt
  detail.replaceChildren(form)
  detail.showModal()
  input.focus()
}
function clearSheets() {
  scans.clear()
  tracker?.disconnect()
  for (const abort of mounts.values()) abort.abort()
  mounts.clear()
  for (const slot of pages)
    if (slot.childNodes.length) {
      slot.replaceChildren()
      slot.removeAttribute("data-rendered")
      slot.removeAttribute("data-translated")
    }
}
function unmount(n: number) {
  mounts.get(n)?.abort()
  mounts.delete(n)
  const parent = pages[n - 1]
  if (parent) {
    parent.replaceChildren()
    parent.removeAttribute("data-rendered")
    parent.removeAttribute("data-translated")
  }
}
function mount(n: number) {
  if (!doc || mounts.has(n)) return
  const abort = new AbortController()
  mounts.set(n, abort)
  const parent = pages[n - 1]
  const canvasWidth = sheetWidth()
  const prefs = {
    ...info.prefs,
    to: target,
    from: target === info.prefs.from ? ("auto" as const) : info.prefs.from,
  }
  const retry = async () => {
    await send({ kind: "retry" }).catch(() => {})
    if (!abort.signal.aborted) {
      unmount(n)
      mount(n)
    }
  }
  void mountSheet({
    doc,
    number: n,
    canvasWidth,
    parent,
    signal: abort.signal,
    prefs,
    service: info.service,
    confirmService:
      acceptedService === info.prefs.revision
        ? undefined
        : () => {
            if (abort.signal.aborted) return
            acceptedService = info.prefs.revision
            clearSheets()
            watch()
          },
    scans,
    retry,
    openSettings,
    show: inspect,
  }).catch(() => {
    if (abort.signal.aborted) return
    parent.replaceChildren(
      div(
        "sheet-progress",
        tr("本页无法显示", "Could not render this page"),
        button(tr("重试", "Retry"), "link", retry),
      ),
    )
  })
}
function watch() {
  if (!doc) return
  tracker?.disconnect()
  tracker = new IntersectionObserver(
    (entries) => {
      for (const change of entries) {
        const n = Number((change.target as HTMLElement).dataset.n)
        if (change.isIntersecting) mount(n)
        else if (mounts.has(n)) unmount(n)
      }
    },
    { root: viewer, rootMargin: "75% 0px" },
  )
  for (const page of pages) tracker.observe(page)
}
function sheetWidth() {
  return Math.max(
    220,
    Math.floor(((viewer.clientWidth - (small.matches ? 24 : 56 + gutter)) / (small.matches ? 1 : 2)) * zoom),
  )
}
function resize() {
  if (!doc) return
  const current = pages[pageNumber - 1]
  const ratio = (viewer.scrollTop - current.offsetTop) / current.offsetHeight
  viewer.style.setProperty("--sheet-width", sheetWidth() + "px")
  const cols = small.matches ? 1 : 2
  viewer.style.setProperty("--pair-width", sheetWidth() * cols + gutter * (cols - 1) + "px")
  viewer.scrollTop = current.offsetTop + ratio * current.offsetHeight
}
function zoomTo(value: number) {
  zoom = Math.max(0.55, Math.min(3, Math.round(value * 100) / 100))
  percent.textContent = Math.round(zoom * 100) + "%"
  resize()
}
function currentPage() {
  scrollFrame = 0
  if (!pages.length) return
  let lo = 0,
    hi = pages.length
  const marker = viewer.scrollTop + viewer.clientHeight * 0.33
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (pages[mid].offsetTop <= marker) lo = mid + 1
    else hi = mid
  }
  pageNumber = Math.max(lo, 1)
  if (pageInput !== document.activeElement) pageInput.value = String(pageNumber)
}
function jump(page: number) {
  if (!doc || !Number.isFinite(page)) return
  pageNumber = Math.max(1, Math.min(doc.numPages, page))
  const node = pages[pageNumber - 1]
  pageInput.value = String(pageNumber)
  viewer.scrollTop = node.offsetTop - 16
}
async function reset() {
  key++
  clearSheets()
  pages = []
  doc = undefined
  const old = loading
  loading = undefined
  pageNumber = 1
  zoom = 1
  viewer.scrollTop = viewer.scrollLeft = 0
  if (old) await old.destroy().catch(() => {})
}
async function load(name: string, input: ArrayBuffer, revision: number | undefined) {
  await reset()
  acceptedService = revision
  const ticket = key
  title = name
  if (!input.byteLength) {
    empty(explain("pdf", info.prefs.locale))
    return
  }
  viewer.replaceChildren(div("empty", tr("正在打开 PDF…", "Opening PDF…")))
  try {
    const task = (loading = getDocument({
      data: new Uint8Array(input),
      standardFontDataUrl: asset("standard_fonts/"),
      cMapUrl: asset("cmaps/"),
      cMapPacked: true,
      wasmUrl: asset("wasm/"),
      iccUrl: asset("iccs/"),
      useWorkerFetch: true,
      enableXfa: false,
      maxImageSize: 80_000_000,
    }))
    task.onPassword = password
    const loaded = await task.promise
    if (ticket !== key) return
    const first = await loaded.getPage(1)
    if (ticket !== key) return
    doc = loaded
    const base = first.getViewport({ scale: 1 })
    baseWidth = base.width
    baseHeight = base.height
    header()
    document.title = title + " · Mebius"
    viewer.className = "document"
    viewer.dataset.pane = pane
    viewer.style.setProperty("--gutter", gutter + "px")
    viewer.style.setProperty("--ratio", String(baseWidth / baseHeight))
    viewer.style.setProperty("--sheet-width", sheetWidth() + "px")
    const count = small.matches ? 1 : 2
    viewer.style.setProperty("--pair-width", sheetWidth() * count + gutter * (count - 1) + "px")
    pages = Array.from({ length: doc.numPages }, (_, i) => {
      const item = el("section", "paper-pair")
      item.dataset.n = String(i + 1)
      item.ariaLabel = tr("第 " + (i + 1) + " 页", "Page " + (i + 1))
      return item
    })
    viewer.replaceChildren(...pages)
    viewer.scrollTo(0, 0)
    mount(1)
    watch()
  } catch {
    if (ticket === key) {
      await reset()
      empty(explain("pdf", info.prefs.locale))
    }
  }
}
async function local(f: File) {
  const revision = info.prefs.revision
  if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") {
    empty(explain("pdf", info.prefs.locale))
    return
  }
  try {
    await load(f.name, await f.arrayBuffer(), revision)
  } catch {
    empty(explain("pdf", info.prefs.locale))
  }
}
async function openURL(value: string) {
  const revision = info.prefs.revision
  const url = new URL(value)
  if (!["http:", "https:", "file:"].includes(url.protocol) || url.username || url.password) fail("pdf")
  const permission = url.protocol === "file:" ? "file:///*" : url.protocol + "//" + url.hostname + "/*"
  if (!(await chrome.permissions.contains({ origins: [permission] }))) {
    if (url.protocol === "file:") {
      empty(tr("请在文件选择器中选取此 PDF。", "Select this PDF using the file picker."))
      return
    }
    empty()
    document.querySelector(".empty")?.prepend(
      button(tr("允许读取 ", "Allow access to ") + url.host, "quiet", async () => {
        if (await chrome.permissions.request({ origins: [permission] }))
          void openURL(value).catch(() => empty(explain("pdf", info.prefs.locale)))
      }),
    )
    return
  }
  viewer.replaceChildren(div("empty", tr("正在读取 PDF…", "Loading PDF…")))
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(45000),
  })
  if (!response.ok) fail("pdf")
  await load(
    decodeURIComponent(url.pathname.split("/").at(-1) || "Document.pdf"),
    await response.arrayBuffer(),
    revision,
  )
}
file.onchange = () => {
  const f = file.files?.[0]
  file.value = ""
  if (f) void local(f)
}
document.addEventListener("dragover", (e) => {
  e.preventDefault()
  document.body.classList.add("dragging")
})
document.addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) document.body.classList.remove("dragging")
})
document.addEventListener("drop", (e) => {
  e.preventDefault()
  document.body.classList.remove("dragging")
  const f = e.dataTransfer?.files[0]
  if (f) void local(f)
})
viewer.addEventListener(
  "scroll",
  () => {
    if (!scrollFrame) scrollFrame = requestAnimationFrame(currentPage)
  },
  { passive: true },
)
window.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || detail.open || !doc)
    return
  if (e.key === "ArrowRight") jump(pageNumber + 1)
  else if (e.key === "ArrowLeft") jump(pageNumber - 1)
  else if (e.key === "Home") jump(1)
  else if (e.key === "End") jump(doc.numPages)
  else if (e.key === "0") zoomTo(1)
  else if (e.key === "=" || e.key === "+") zoomTo(zoom + 0.15)
  else if (e.key === "-") zoomTo(zoom - 0.15)
  else return
  e.preventDefault()
})
new ResizeObserver(() => resize()).observe(viewer)
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.settings) return
  const changed = changes.settings.newValue as Settings
  const pair = changed.prefs.from !== info.prefs.from || changed.prefs.to !== info.prefs.to
  const refresh = pair || !sameEndpoint(info.service, changed.service)
  info = changed
  if (
    pair ||
    (changed.service?.protocol === "apertium" && !apertiumSources(changed.prefs.from).includes(target))
  )
    target = changed.prefs.to
  header()
  if (doc && refresh) {
    clearSheets()
    watch()
  }
  if (!doc && !loading) empty()
})
empty()
if (location.hash) {
  const name = "pdf-" + location.hash.slice(1)
  history.replaceState(null, "", location.pathname)
  const ticket = (await chrome.storage.session.get(name))[name] as { url: string; at: number } | undefined
  await chrome.storage.session.remove(name)
  if (ticket && Date.now() - ticket.at < 60000)
    await openURL(ticket.url).catch(() => empty(explain("pdf", info.prefs.locale)))
}
