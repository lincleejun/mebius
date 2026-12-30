import { send } from "../core/bridge"
import { normalize, originPermission, resolveAPI, speechURL } from "../core/endpoint"
import {
  apertiumLanguages,
  apertiumSources,
  selectApertiumPair,
  freeService,
  freeSources,
  isFree,
  usesPublicCors,
  type FreeSource,
} from "../core/free"
import { explain, fail } from "../core/errors"
import { downloadPack, firstPack, hasTranslator, packState } from "../core/local"
import { defaultPrompt } from "../core/prompt"
import {
  defaultModel,
  localize,
  label,
  localBase,
  type Language,
  type Locale,
  type Endpoint,
  type Preferences,
  type Protocol,
  type Service,
  type Settings,
} from "../core/model"
import {
  applyTheme,
  button,
  div,
  el,
  icon,
  iconBtn,
  langOptions,
  notice,
  pick,
  segmented,
  span,
  toggle,
  wordmark,
  type Choice,
  type Tone,
} from "./controls"

type SettingsInput = {
  container: HTMLElement
  info: Settings
  back?: () => void
  complete: (s: Settings) => void
  speech?: boolean
}
function field(label: string, value: string, placeholder: string, secret = false, locale: Locale = "system") {
  const tr = localize(locale)
  const control = el("input", "field")
  control.id = crypto.randomUUID()
  control.value = value
  control.type = secret ? "password" : "text"
  control.placeholder = placeholder
  control.autocomplete = "off"
  control.spellcheck = false
  control.autocapitalize = "off"
  const title = el("label", "label-small", label)
  title.htmlFor = control.id
  const wrap = div("field-block", title)
  if (secret) {
    const show = iconBtn("eye", tr("显示密钥", "Show key"), () => {
      const masked = control.type === "password"
      control.type = masked ? "text" : "password"
      show.replaceChildren(icon(masked ? "eyeOff" : "eye"))
      show.ariaLabel = show.title = masked ? tr("隐藏密钥", "Hide key") : tr("显示密钥", "Show key")
    })
    wrap.append(div("field-wrap", control, show))
  } else wrap.append(control)
  return { control, wrap, title }
}
function forgetOnOriginChange(url: HTMLInputElement, key: HTMLInputElement) {
  const parse = () => {
    try {
      return new URL(url.value).origin
    } catch {
      return undefined
    }
  }
  let original = parse()
  key.addEventListener("input", () => {
    original = parse()
  })
  url.addEventListener("input", () => {
    const next = parse()
    if (next !== original && key.value) key.value = ""
    original = next
  })
}
export async function grant(endpoints: Endpoint[]) {
  const origins = Array.from(
    new Set(endpoints.filter((c) => !usesPublicCors(c)).map((c) => originPermission(c.url))),
  )
  if (!origins.length) return
  try {
    if (!(await chrome.permissions.request({ origins }))) fail("access")
  } catch {
    fail("access")
  }
}
export function showSettings({ container, info, back, complete, speech = false }: SettingsInput) {
  const { prefs } = info
  const { locale } = prefs
  const tr = localize(locale)
  const blankCustom: Service = { protocol: "chat", ...defaultModel, key: "" }
  const stored = info.service && !isFree(info.service.protocol) ? info.service : (info.custom ?? blankCustom)
  const initial = info.service?.protocol
  // Someone new can start without a key, an account or a limit.
  const fresh = !info.service && !info.custom && hasTranslator()
  let free = isFree(initial) || fresh
  let selected: FreeSource = isFree(initial) ? initial : fresh ? "chrome" : "google"
  const standardPair = info.previousPair ?? { from: prefs.from, to: prefs.to }
  const limitedPair = selectApertiumPair(prefs)
  const draft = { ...prefs }
  const title = el("h1", "title", tr("翻译接口", "Translation"))
  const header = back
    ? div("header", iconBtn("back", tr("返回", "Back"), back), title)
    : div("header", wordmark(), span("spacer"), title)
  const form = el("form", "settings-form")
  form.autocomplete = "off"
  const url = field("API Endpoint", stored.url, defaultModel.url)
  const model = field(tr("模型", "Model"), stored.model, defaultModel.model)
  const key = field("API Key", stored.key, tr("可选", "Optional"), true, locale)
  forgetOnOriginChange(url.control, key.control)
  const protocol = pick(
    stored.protocol,
    [
      ["chat", tr("OpenAI 兼容", "OpenAI compatible")],
      ["list", tr("自定义翻译", "Custom list")],
      ["deeplx", "DeepLX"],
    ],
    tr("接口协议", "Protocol"),
  )
  const mode = segmented(
    [
      ["custom", tr("我的 API", "My API")],
      ["free", tr("免费接口", "Free")],
    ],
    free ? "free" : "custom",
    tr("服务类型", "Provider type"),
    (v) => {
      free = v === "free"
      paintSource()
    },
  )
  const protocolRow = div("field-block", span("label-small", tr("接口协议", "Protocol")), protocol.box)
  const hint = el("p", "hint")
  function summary() {
    const mode = protocol.select.value
    model.wrap.hidden = mode !== "chat"
    wording.hidden = free || mode !== "chat"
    hint.textContent =
      mode === "list"
        ? tr("发送 text_list，读取 translations。", "Sends text_list and reads translations.")
        : mode === "deeplx"
          ? tr("填写完整的 DeepLX 翻译地址。", "Enter the full DeepLX URL.")
          : tr(
              "可填基址或完整接口地址。密钥仅保存在本机。",
              "Base URL or full endpoint. Keys stay on this device.",
            )
    try {
      url.control.title = resolveAPI(service()).url
    } catch {
      url.control.title = ""
    }
  }
  function service(): Service {
    if (free) return freeService(selected)
    const own = promptText.value.trim()
    const entry = normalize({
      protocol: protocol.select.value as Protocol,
      url: url.control.value,
      key: key.control.value,
      model: model.control.value,
      ...(own && own !== defaultPrompt ? { prompt: own } : {}),
    })
    if (!entry.key && /^https:\/\/api\.(openai|deepseek)\.com\//.test(entry.url)) fail("auth")
    return entry
  }
  protocol.select.onchange = summary
  url.control.addEventListener("input", summary)
  model.control.addEventListener("input", summary)
  const manual = div("manual-fields", protocolRow, url.wrap, div("two", model.wrap, key.wrap), hint)
  const promptText = el("textarea", "prompt-text")
  promptText.id = "translation-prompt"
  promptText.maxLength = 4000
  promptText.spellcheck = false
  promptText.value = stored.prompt ?? defaultPrompt
  const promptLabel = el("label", "label-small", tr("提示词", "Prompt"))
  promptLabel.htmlFor = promptText.id
  const promptState = span("meta")
  const promptReset = button(tr("恢复默认", "Restore default"), "link", () => {
    promptText.value = defaultPrompt
    promptText.dispatchEvent(new Event("input", { bubbles: true }))
    promptText.focus()
  })
  const paintPrompt = () => {
    const own = promptText.value.trim()
    promptReset.hidden = own === defaultPrompt
    promptState.textContent = own && own !== defaultPrompt ? tr("已修改", "Edited") : tr("默认", "Default")
  }
  promptText.addEventListener("input", paintPrompt)
  paintPrompt()
  const wording = el("details")
  wording.name = "configuration"
  wording.append(
    el(
      "summary",
      "",
      icon("input", 20),
      tr("翻译提示词", "Translation prompt"),
      span("spacer"),
      promptState,
      icon("right"),
    ),
    div(
      "details-content",
      div("field-block", div("field-heading", promptLabel, promptReset), promptText),
      el(
        "p",
        "hint",
        tr(
          "{{from}} 和 {{to}} 会换成原文和译文的语言。可以写术语表、语气或行业。返回格式的要求会自动加在后面。",
          "{{from}} and {{to}} become the two languages. Add terms, a tone or a field. The rules for the answer format are added after it.",
        ),
      ),
    ),
  )
  const radios = div("services")
  radios.role = "radiogroup"
  radios.ariaLabel = tr("免费翻译接口", "Free services")
  const captions: Record<FreeSource, string> = {
    chrome: tr("在本机翻译 · 不限量", "On this computer · no limit"),
    google: tr("网页接口 · 非官方", "Unofficial web API"),
    mymemory: tr("每日 5,000 字符", "5,000 chars/day"),
    apertium: tr("部分语种 · 无中文", "Limited · no Chinese"),
    index: tr("需启动本机助手", "Local helper required"),
  }
  for (const id of Object.keys(freeSources) as FreeSource[]) {
    const item = freeSources[id]
    const radio = el("input")
    radio.type = "radio"
    radio.name = "service"
    radio.value = id
    radio.ariaLabel = item.name
    radio.checked = id === selected
    radio.onchange = () => {
      if (radio.checked) {
        selected = id
        paintSource()
      }
    }
    if (id === "chrome")
      void packState({ from: "en", to: "es" }).then((state) => {
        if (state !== "unavailable") return
        radio.disabled = true
        captionText.textContent = tr("需要较新的电脑版 Chrome", "Needs a recent desktop Chrome")
        if (selected !== "chrome") return
        selected = "google"
        radios.querySelector<HTMLInputElement>("[value=google]")!.checked = true
        paintSource()
      })
    const captionText = span("meta", captions[id])
    radios.append(el("label", "service-option", radio, div("lines", span("", item.name), captionText)))
  }
  const pairs = apertiumLanguages.flatMap((from) =>
    apertiumSources(from).map(
      (to) => [from + "-" + to, label(from, locale) + " → " + label(to, locale)] as Choice,
    ),
  )
  const direction = pick(
    limitedPair.from + "-" + limitedPair.to,
    pairs,
    tr("语言方向", "Language pair"),
    (v) => {
      const [from, to] = v.split("-") as Language[]
      Object.assign(limitedPair, { from, to })
      paintSource()
    },
  )
  const directionRow = div("row", span("", tr("语言方向", "Language pair")), direction.box)
  const freeNote = el("p", "hint")
  const publicFields = div("free-fields", radios, directionRow, freeNote)
  let revision = 0
  function paintSource() {
    revision++
    display("")
    manual.hidden = free
    publicFields.hidden = !free
    const limited = free && selected === "apertium"
    Object.assign(draft, limited ? limitedPair : standardPair)
    directionRow.hidden = !limited
    const name = selected === "chrome" ? "" : new URL(freeSources[selected].url).hostname
    freeNote.replaceChildren(
      span(
        "destination",
        selected === "chrome"
          ? tr("原文不离开这台电脑。", "Text stays on this computer.")
          : tr("原文发往 ", "Text goes to ") + (selected === "index" ? "index-translate.bilibili.com" : name),
      ),
      selected === "index"
        ? tr("先双击 Start-Index.command 启动本机助手。", "Start the helper with Start-Index.command.")
        : selected === "chrome"
          ? tr(
              "每种语言第一次用时要下载。译文比较直白，日语容易译错。",
              "Each language is downloaded on first use. Translations are plain, and Japanese is often wrong.",
            )
          : selected === "google"
            ? tr(
                "无需密钥。限流时暂用 Chrome 本机翻译。",
                "No key. Chrome’s own translator fills in when Google limits you.",
              )
            : tr("无需密钥。遇到限流时不会自动切换。", "No key or automatic fallback. Limits may apply."),
    )
    inputRow.hidden = limited
    fixedInput.hidden = !limited
    summary()
  }
  const speechURLInput = field(
    tr("转写地址", "Transcription URL"),
    info.speech?.url ?? "",
    localBase + "/v1",
  )
  const speechModel = field(tr("语音模型", "Speech model"), info.speech?.model ?? "whisper-1", "whisper-1")
  const speechKey = field(
    tr("转写 API Key", "Speech API key"),
    info.speech?.key ?? "",
    tr("可选，和翻译密钥分开", "Optional, separate from the translation key"),
    true,
    locale,
  )
  forgetOnOriginChange(speechURLInput.control, speechKey.control)
  const localSpeech = button(tr("填入本机地址", "Use local URL"), "link local-speech", () => {
    speechURLInput.control.value = localBase + "/v1"
    speechURLInput.control.dispatchEvent(new Event("input", { bubbles: true }))
    speechModel.control.value = "whisper-1"
    speechKey.control.value = ""
    display(tr("请保持 Start-Speech.command（Mebius 本机服务）运行。", "Keep Start-Speech.command running."))
  })
  speechURLInput.wrap.prepend(div("field-heading", speechURLInput.title, localSpeech))
  const audio = el("details")
  const audioTitle = el(
    "summary",
    "",
    icon("sound", 20),
    tr("无字幕视频转写", "Speech to text"),
    span("spacer"),
    span("meta", info.speech ? tr("已设置", "Set") : tr("可选", "Optional")),
    icon("right"),
  )
  const audioBody = div(
    "details-content",
    el(
      "p",
      "hint",
      tr(
        "使用 Whisper 兼容接口。只有手动开启转写时才发送当前标签页音频。",
        "Use a Whisper-compatible API. Tab audio is sent only after you start transcription.",
      ),
    ),
    speechURLInput.wrap,
    speechModel.wrap,
    speechKey.wrap,
  )
  if (info.speech)
    audioBody.append(
      button(tr("移除转写接口", "Remove speech API"), "link", () => {
        speechURLInput.control.value = ""
        speechKey.control.value = ""
        speechModel.control.value = "whisper-1"
        speechURLInput.control.focus()
      }),
    )
  audio.append(audioTitle, audioBody)
  audio.name = "configuration"
  audio.open = speech
  function speechConfig() {
    if (!speechURLInput.control.value.trim()) return null
    return normalize({
      url: speechURL(speechURLInput.control.value),
      key: speechKey.control.value,
      model: speechModel.control.value,
    })
  }
  function selectRow(label: string, key: keyof Preferences, choices: Choice[]) {
    const selection = pick(String(draft[key]), choices, label, (v) => {
      Object.assign(draft, { [key]: v })
      if (key === "theme") applyTheme(draft)
    })
    return div("row", span("", label), selection.box)
  }
  const extras = el("details")
  extras.name = "configuration"
  const floatLabel = tr("右侧悬浮按钮", "Floating button")
  const floating = toggle(floatLabel, draft.floating, () => {
    draft.floating = !draft.floating
    floating.ariaChecked = String(draft.floating)
    display("")
  })
  const siteText = span("meta")
  const restore = button(tr("全部恢复", "Restore all"), "link", async () => {
    restore.disabled = true
    try {
      await send({ kind: "float-clear" })
      sites.hidden = true
      display(tr("已恢复所有网站的悬浮按钮。", "Site exclusions cleared."), "pass")
    } catch (e) {
      display(explain(e, locale), "error")
    } finally {
      restore.disabled = false
    }
  })
  const sites = div("row", siteText, restore)
  sites.hidden = true
  void send<number>({ kind: "float-count" })
    .then((n) => {
      if (n) {
        siteText.textContent = tr(
          "已在 " + n + " 个网站隐藏",
          "Hidden on " + n + (n === 1 ? " site" : " sites"),
        )
        sites.hidden = false
      }
    })
    .catch(() => {})
  const inputRow = selectRow(tr("输入框译为", "Input language"), "inputTo", [
    ["smart", tr("自动反向", "Auto reverse")],
    ...langOptions(locale, false),
  ])
  const fixedInput = div(
    "row",
    span("", tr("输入框译为", "Input language")),
    span("meta", tr("跟随面板", "Same as panel")),
  )
  const advanced = div(
    "details-content pref-list",
    inputRow,
    fixedInput,
    selectRow(tr("字幕大小", "Caption size"), "captionSize", [
      ["sm", tr("小", "Small")],
      ["md", tr("标准", "Regular")],
      ["lg", tr("大", "Large")],
    ]),
    el("label", "row input-row", span("", floatLabel), floating),
    sites,
    selectRow(tr("外观", "Theme"), "theme", [
      ["dark", tr("深色", "Dark")],
      ["light", tr("浅色", "Light")],
      ["system", tr("跟随系统", "System")],
    ]),
    selectRow(tr("界面语言", "Language"), "locale", [
      ["system", tr("跟随浏览器", "Browser")],
      ["zh", "简体中文"],
      ["en", "English"],
    ]),
    el(
      "p",
      "hint",
      tr("密钥仅保存在此浏览器的本地扩展存储中。", "Keys stay in this browser’s local extension storage."),
    ),
  )
  extras.append(
    el(
      "summary",
      "",
      icon("settings", 20),
      tr("输入与外观", "Input & appearance"),
      span("spacer"),
      icon("right"),
    ),
    advanced,
  )
  const feedback = div("notice")
  feedback.role = "status"
  const display = (text: string, tone: Tone = "") => notice(feedback, text, tone)
  const test = button(tr("测试连接", "Test API"), "quiet", () => void submit(true))
  const save = button(tr("保存", "Save"), "primary", () => {})
  save.type = "submit"
  form.onsubmit = (e) => {
    e.preventDefault()
    void submit(false)
  }
  form.addEventListener("input", () => {
    revision++
    display("")
  })
  async function submit(testOnly: boolean) {
    if (test.disabled) return
    const submitted = revision
    test.disabled = save.disabled = true
    try {
      const cfg = service()
      if (cfg.protocol === "chrome")
        await downloadPack(
          testOnly ? { from: "en", to: draft.to === "en" ? "zh-CN" : draft.to } : firstPack(draft),
          (n) => display(tr("正在下载语言包 ", "Downloading language pack ") + n + "%", "busy"),
        )
      const asr = testOnly ? null : speechConfig()
      const submittedPrefs = { ...draft }
      display(testOnly ? tr("正在翻译测试句…", "Testing translation…") : tr("正在保存…", "Saving…"), "busy")
      await grant(asr ? [cfg, asr] : [cfg])
      if (testOnly) {
        const result = await send<{ elapsed: number; answer: string }>({
          kind: "test",
          service: cfg,
          prefs: submittedPrefs,
        })
        if (submitted === revision)
          display(result.answer.slice(0, 90) + "  ·  " + result.elapsed + " ms", "pass")
      } else {
        const updated = await send<Settings>({
          kind: "save",
          info: { service: cfg, speech: asr, prefs: submittedPrefs },
        })
        draft.revision = updated.prefs.revision
        display(tr("已保存", "Saved"), "pass")
        complete(updated)
      }
    } catch (error) {
      if (!testOnly) {
        try {
          service()
        } catch {
          audio.open = extras.open = wording.open = false
        }
        try {
          speechConfig()
        } catch {
          audio.open = true
        }
      }
      if (!testOnly || submitted === revision) display(explain(error, locale), "error")
    } finally {
      test.disabled = save.disabled = false
    }
  }
  const base = div("api-fields", mode, manual, publicFields)
  const headerNodes = Array.from(header.childNodes)
  const backToAPI = iconBtn("back", tr("返回接口设置", "Back to API"), () => {
    const active = form.querySelector<HTMLDetailsElement>("details[open]")
    if (!active) return
    active.open = false
    updateNav()
    active.querySelector("summary")?.focus()
  })
  backToAPI.classList.add("back-to-api")
  const subTitle = el("h1", "title")
  function updateNav() {
    const panel = form.querySelector<HTMLDetailsElement>("details[open]")
    if (panel) {
      subTitle.textContent =
        panel === audio
          ? tr("无字幕视频转写", "Speech to text")
          : panel === wording
            ? tr("翻译提示词", "Translation prompt")
            : tr("输入与外观", "Input & appearance")
      header.replaceChildren(backToAPI, subTitle)
      if (document.activeElement?.tagName === "SUMMARY") backToAPI.focus()
    } else header.replaceChildren(...headerNodes)
    display("")
    window.scrollTo(0, 0)
  }
  test.classList.add("test-api")
  form.append(base, audio, wording, extras, feedback, div("actions", test, save))
  for (const section of [audio, wording, extras]) section.addEventListener("toggle", updateNav)
  updateNav()
  container.replaceChildren(header, form)
  paintSource()
  if (speech) requestAnimationFrame(() => speechURLInput.control.focus())
}
