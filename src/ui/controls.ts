import { isChinese, label, languages, type Locale, type Preferences, themeName } from "../core/model"

const svgNS = "http://www.w3.org/2000/svg"
const captions = "M6 4h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V7q0-3 3-3Zm1 8h6m3 0h1M7 15.5h2m3 0h5"
const settings =
  "M3 7h9m5 0h4M3 17h4m5 0h9M12 7a2.5 2.5 0 1 1 5 0 2.5 2.5 0 0 1-5 0Zm-5 10a2.5 2.5 0 1 1 5 0 2.5 2.5 0 0 1-5 0Z"
const eyeOff =
  "M4 4l16 16M9.5 5.9A9.5 9.5 0 0 1 12 5.6c6 0 9.5 6.4 9.5 6.4a16 16 0 0 1-2.7 3.3M6.6 7.5A16 16 0 0 0 2.5 12S6 18.4 12 18.4a9.5 9.5 0 0 0 3-.5M10.1 10.2a2.7 2.7 0 0 0 3.7 3.8"
const page = "M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm8 0v5h5M8 12h8m-8 4h5"
const globe =
  "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3Z"
const back = "M14.5 5.5 8 12l6.5 6.5"
export const compactPaths = { captions, settings, eyeOff, page, globe, back } as const
export const tones = {
  pass: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm-3.7 8.8 2.6 2.6 4.9-5.4",
  warning: "M12 4 21 19.5H3ZM12 10v4m0 2.7v.1",
  error: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm0 4.3v5m0 3.2v.1",
}
export type Tone = keyof typeof tones | "busy" | ""

export const paths = {
  parallel: "M3 5h7l4 5h7M3 14h7l4 5h7",
  translate: "M3 5h12M9 2v3M5 8c1.8 4.4 5.4 7.4 8.5 8.2M13 5c-.8 5-4 9-10 12m9 4 4.5-11L21 21m-7-4h5",
  settings,
  swap: "M4.8 8.6h14M15.2 5l3.6 3.6-3.6 3.6M19.2 15.4h-14M8.8 11.8l-3.6 3.6L8.8 19",
  right: "M9.5 6.5 15 12l-5.5 5.5",
  down: "M6.5 9.5 12 15l5.5-5.5",
  back,
  exit: "M6 18 18 6M6 6l12 12",
  page,
  input: "M5.5 6h13q3 0 3 3v6q0 3-3 3h-13q-3 0-3-3V9q0-3 3-3ZM7 9.8v4.4m3.8 0h4.7",
  captions,
  pdf: "M12 6C9.6 4.6 6.6 4.2 3 4.2v14.4c3.6 0 6.6.4 9 1.8 2.4-1.4 5.4-1.8 9-1.8V4.2c-3.6 0-6.6.4-9 1.8Zm0 0v14.4",
  external: "M6 18 18 6M7 6h11v11",
  original: "M4 5v6h6M4 11a8 8 0 1 1 2 7",
  check: "M4 12l5 5L20 6",
  copy: "M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM4 15H3V5q0-2 2-2h10v1",
  play: "m7 4 12 8-12 8Z",
  sound: "M4 10v4m4-9v14m4-16v18M16 7v10m4-7v4",
  plus: "M4 12h16M12 4v16",
  minus: "M4 12h16",
  fit: "M3 9V4h5m13 5V4h-5M3 15v5h5m13-5v5h-5M7 12h10",
  folder: "M3 6q0-2 2-2h5l3 3h6q2 0 2 2v9q0 2-2 2H5q-2 0-2-2ZM3 10h18",
  mode: "M3 5h18M3 9h11M3 15h18M3 19h11",
  eye: "M2 12S6 5 12 5s10 7 10 7-4 7-10 7S2 12 2 12Zm7 0a3 3 0 1 0 6 0 3 3 0 0 0-6 0Z",
  eyeOff,
}
export type Icon = keyof typeof paths
export function icon(name: Icon, size = 16) {
  return strokeIcon(paths[name], size)
}
export function strokeIcon(data: string, size = 16) {
  const svg = document.createElementNS(svgNS, "svg")
  svg.setAttribute("viewBox", "0 0 24 24")
  svg.setAttribute("width", String(size))
  svg.setAttribute("height", String(size))
  svg.setAttribute("fill", "none")
  svg.setAttribute("stroke", "currentColor")
  svg.setAttribute("stroke-linejoin", "round")
  svg.setAttribute("stroke-linecap", "round")
  svg.setAttribute("aria-hidden", "true")
  const path = document.createElementNS(svgNS, "path")
  path.setAttribute("stroke-width", "1.5")
  path.setAttribute("vector-effect", "non-scaling-stroke")
  path.setAttribute("d", data)
  svg.append(path)
  return svg
}
// Two lines shift by half a pitch as they cross a slanted slab: the original goes in, the translation comes out.
// The small drawing drops the slab so that every edge lands on a whole pixel at 16 px.
export const lensParts = {
  16: [
    ["source", "M1 2h6.6l-.4 2H1zM1 8h5.4L6 10H1z"],
    ["target", "M9 5h6v2H8.6zM7.8 11H15v2H7.4z"],
  ],
  24: [
    ["slab", "M11.8 1h4.9l-4.4 22H7.4z"],
    ["source", "M2 3h9.4l-.6 3H2zM2 13h7.4l-.6 3H2z"],
    ["bend", "M11.4 3l3.9 5-.6 3-3.9-5zM9.4 13l3.9 5-.6 3-3.9-5z"],
    ["target", "M15.3 8H22v3h-7.3zM13.3 18H22v3h-9.3z"],
  ],
} as const
export const lensTint = {
  source: "currentColor",
  target: "var(--ray)",
  bend: "var(--ray)",
  slab: "var(--ray)",
}
export const lensDepth = { source: "1", target: "1", bend: ".5", slab: ".16" }
export function mark(size = 24) {
  const grid = size < 20 ? 16 : 24
  const svg = document.createElementNS(svgNS, "svg")
  svg.setAttribute("viewBox", `0 0 ${grid} ${grid}`)
  svg.setAttribute("width", String(size))
  svg.setAttribute("height", String(size))
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("class", "lens")
  for (const [part, d] of lensParts[grid]) {
    const path = document.createElementNS(svgNS, "path")
    path.setAttribute("class", part)
    path.setAttribute("d", d)
    path.setAttribute("fill", lensTint[part])
    path.setAttribute("opacity", lensDepth[part])
    svg.append(path)
  }
  return svg
}
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...children: (Node | string)[]) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  node.append(...children)
  return node
}
export const div = (cls: string, ...children: (string | Node)[]) => el("div", cls, ...children)
export const span = (cls: string, text = "") => el("span", cls, text)
export function button(label: string, cls: string, onClick: () => void, glyph?: Icon) {
  const b = el("button", cls)
  b.type = "button"
  if (glyph) b.append(icon(glyph))
  if (label) b.append(span("label", label))
  b.onclick = onClick
  return b
}
export function iconBtn(name: Icon, label: string, onClick: () => void) {
  const b = button("", "icon-btn", onClick, name)
  b.title = b.ariaLabel = label
  return b
}
export function wordmark() {
  return div("brand", mark(24), span("product", "Mebius"))
}
export function notice(box: HTMLElement, text: string, tone: Tone = "") {
  const cls = "notice " + tone
  // Status is polled. Leave an unchanged live region alone so screen readers do not repeat it.
  if (box.className === cls && box.textContent === text) return
  box.className = cls
  if (!text) box.replaceChildren()
  else if (!tone) box.textContent = text
  else box.replaceChildren(tone === "busy" ? span("spinner") : strokeIcon(tones[tone], 18), span("", text))
}
export function applyTheme(prefs: Preferences) {
  document.documentElement.lang = isChinese(prefs.locale) ? "zh-CN" : "en"
  document.documentElement.dataset.theme = themeName(prefs.theme)
}
export function toggle(label: string, checked: boolean, onClick: () => void) {
  const b = button("", "switch", onClick)
  b.role = "switch"
  b.ariaLabel = label
  b.ariaChecked = String(checked)
  b.append(span("toggle"))
  return b
}
export type Choice = [string, string]
export function pick(value: string, options: Choice[], label: string, onChange?: (s: string) => void) {
  const select = el("select")
  select.ariaLabel = label
  for (const [id, name] of options) select.add(new Option(name, id))
  select.value = value
  if (onChange) select.onchange = () => onChange(select.value)
  const box = div("select", select, icon("down"))
  return { box, select }
}
export function langOptions(locale: Locale, auto: boolean): Choice[] {
  const ids = Object.keys(languages) as Array<keyof typeof languages>
  const options: Choice[] = ids.map((id) => {
    if (!isChinese(locale) && id === "zh-CN") return [id, "Chinese (CN)"]
    if (!isChinese(locale) && id === "zh-TW") return [id, "Chinese (TW)"]
    return [id, label(id, locale)]
  })
  if (auto) options.unshift(["auto", label("auto", locale)])
  return options
}
export function segmented(items: Choice[], selected: string, label: string, choose: (id: string) => void) {
  const group = div("segment")
  group.role = "group"
  group.ariaLabel = label
  for (const [id, name] of items) {
    const item = button(name, "", () => {
      if (item.ariaPressed === "true") return
      for (const b of group.querySelectorAll("button")) b.ariaPressed = String(b === item)
      choose(id)
    })
    item.ariaPressed = String(selected === id)
    group.append(item)
  }
  return group
}
