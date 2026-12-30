import type { FreeSource } from "./free"

export const languages = {
  "zh-CN": ["简体中文", "Simplified Chinese"],
  "zh-TW": ["繁體中文", "Traditional Chinese"],
  en: ["英语", "English"],
  ja: ["日语", "Japanese"],
  ko: ["韩语", "Korean"],
  fr: ["法语", "French"],
  de: ["德语", "German"],
  es: ["西班牙语", "Spanish"],
  it: ["意大利语", "Italian"],
  pt: ["葡萄牙语", "Portuguese"],
  ru: ["俄语", "Russian"],
  ar: ["阿拉伯语", "Arabic"],
  hi: ["印地语", "Hindi"],
  th: ["泰语", "Thai"],
  vi: ["越南语", "Vietnamese"],
  id: ["印尼语", "Indonesian"],
  nl: ["荷兰语", "Dutch"],
  pl: ["波兰语", "Polish"],
  tr: ["土耳其语", "Turkish"],
  uk: ["乌克兰语", "Ukrainian"],
  sv: ["瑞典语", "Swedish"],
  fa: ["波斯语", "Persian"],
  he: ["希伯来语", "Hebrew"],
  ms: ["马来语", "Malay"],
  el: ["希腊语", "Greek"],
  cs: ["捷克语", "Czech"],
  da: ["丹麦语", "Danish"],
  fi: ["芬兰语", "Finnish"],
  no: ["挪威语", "Norwegian"],
  ro: ["罗马尼亚语", "Romanian"],
  hu: ["匈牙利语", "Hungarian"],
} as const
export type Language = keyof typeof languages
export type Source = Language | "auto"
export type Theme = "dark" | "light" | "system"
export type Display = "dual" | "translated"
export type Locale = "system" | "zh" | "en"
// "system" follows the browser's own language: Chinese for any Chinese browser, English for every other.
export function isChinese(locale: Locale) {
  return locale === "system"
    ? /^zh\b/i.test(globalThis.chrome?.i18n?.getUILanguage() ?? "zh")
    : locale === "zh"
}
export type Purpose = "page" | "input" | "selection" | "pdf" | "caption" | "text"
export type Protocol = "chat" | "list" | "deeplx" | FreeSource
export interface Pair {
  from: Source
  to: Language
  // Bind pending work to the service the user selected when they started the action.
  revision?: number
}
export interface Preferences extends Pair {
  locale: Locale
  theme: Theme
  display: Display
  input: boolean
  floating: boolean
  inputTo: Language | "smart"
  captionSize: "sm" | "md" | "lg"
}
export interface Endpoint {
  url: string
  model: string
  key: string
}
export interface Service extends Endpoint {
  protocol: Protocol
  // Only what the user wrote. Without it the built-in prompt applies, so later improvements reach everyone.
  prompt?: string
}
export function sameEndpoint(
  a: (Endpoint & Partial<Service>) | null,
  b: (Endpoint & Partial<Service>) | null,
) {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.protocol === b.protocol &&
      a.prompt === b.prompt &&
      a.url === b.url &&
      a.model === b.model &&
      a.key === b.key)
  )
}
export interface Settings {
  service: Service | null
  custom?: Service
  previousPair?: Pair
  speech: Endpoint | null
  prefs: Preferences
}
// The best value in two public comparisons and in our own trial, 2026-12-27. See docs/models.md.
export const defaultModel = { url: "https://api.openai.com/v1", model: "gpt-6-luna" }
export const localService: Service = {
  url: "http://127.0.0.1:3425/v1",
  model: "auto/gpt-6-luna",
  key: "",
  protocol: "chat",
}
// Mebius: the build bakes in the port of the local service (scripts/speech.mjs) and makes a new install use it,
// so the extension works without a visit to Settings. Tests build and import without these and keep upstream's defaults.
declare const __MEBIUS_PORT__: number | undefined
declare const __MEBIUS_LOCAL__: boolean | undefined
export const localBase = "http://127.0.0.1:" + (typeof __MEBIUS_PORT__ === "number" ? __MEBIUS_PORT__ : 7887)
const here = typeof __MEBIUS_LOCAL__ !== "undefined" && __MEBIUS_LOCAL__
export const defaults: Settings = {
  service: here ? { url: localBase + "/v1", model: "haiku", key: "", protocol: "chat" } : null,
  speech: here ? { url: localBase + "/v1/audio/transcriptions", model: "whisper-1", key: "" } : null,
  prefs: {
    revision: 0,
    from: "auto",
    to: "zh-CN",
    locale: "system",
    theme: "system",
    display: "dual",
    input: true,
    floating: true,
    inputTo: "smart",
    captionSize: "md",
  },
}
export type PublicSettings = {
  ready: boolean
  speechReady: boolean
  limitedPairs: boolean
  prefs: Preferences
}
export function safeSettings(s: Settings): PublicSettings {
  return {
    ready: !!s.service,
    speechReady: !!s.speech,
    limitedPairs: s.service?.protocol === "apertium",
    prefs: s.prefs,
  }
}
export function isLanguage(s: unknown): s is Language {
  return typeof s === "string" && Object.hasOwn(languages, s)
}
export function validPair(s: unknown): s is Pair {
  const p = s as Partial<Pair>
  return !!p && (p.from === "auto" || isLanguage(p.from)) && isLanguage(p.to) && p.from !== p.to
}
export function validPrefs(p: Preferences) {
  return (
    validPair(p) &&
    ["system", "light", "dark"].includes(p.theme) &&
    ["dual", "translated"].includes(p.display) &&
    ["system", "en", "zh"].includes(p.locale) &&
    typeof p.input === "boolean" &&
    typeof p.floating === "boolean" &&
    Number.isSafeInteger(p.revision) &&
    (isLanguage(p.inputTo) || p.inputTo === "smart") &&
    ["sm", "md", "lg"].includes(p.captionSize)
  )
}
export function label(lang: Source, locale: Locale) {
  return lang === "auto"
    ? isChinese(locale)
      ? "自动检测"
      : "Detect"
    : languages[lang][isChinese(locale) ? 0 : 1]
}
export function themeName(theme: Theme) {
  return theme === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : theme
}
export function localize(locale: Locale) {
  const chinese = isChinese(locale)
  return (zh: string, en: string) => (chinese ? zh : en)
}
export interface Status {
  page: boolean
  done: number
  pending: number
  failed: number
  error?: string
  video: boolean
  captions: boolean
  source: "none" | "track" | "dom" | "file" | "audio"
  ccError?: string
  mediaName?: string
  audio: boolean
  frameId?: number
  origin?: string
}
export const blankStatus: Status = {
  page: false,
  done: 0,
  pending: 0,
  failed: 0,
  video: false,
  captions: false,
  source: "none",
  audio: false,
}
export interface Line {
  start: number
  end: number
  text: string
}
// How live transcription is going, when there is something to say about it.
export type Mood = "" | "hearing" | "quiet" | "unclear" | "retry" | "behind"
export type Action =
  | { op: "status" }
  | { op: "player-key" }
  | { op: "transcript"; key: string }
  | { op: "page"; on?: boolean }
  | { op: "retry" }
  | { op: "selection"; value?: string }
  | { op: "selected-text" }
  | { op: "captions"; on?: boolean; lines?: Line[]; file?: string }
  | { op: "audio"; on: boolean }
  | { op: "prefs"; settings: PublicSettings; reset?: boolean }
  | { op: "spoken"; id: number; text: string; translated?: string; failed?: boolean }
  | { op: "mood"; mood: Mood }
  | { op: "problem"; error: string }
  | { op: "open-pdf"; url?: string }
