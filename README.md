# Mebius

> A personal copy of [Sma1lboy/interleaf](https://github.com/Sma1lboy/interleaf) (MIT), renamed Mebius in the UI. "Interleaf" below means this extension. What differs — the local service on `127.0.0.1:7887` that transcribes with whisper.cpp and translates through headless Claude Code, and a new install that already points at it — is described in [README.zh-CN.md](README.zh-CN.md).

**English** · [简体中文](README.zh-CN.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/en/cover-dark.jpg">
  <img alt="Interleaf shows webpages, PDFs and videos in two languages" src="docs/images/en/cover.jpg">
</picture>

When you read a foreign webpage, PDF or video, Interleaf puts the translation next to the original, so you don't have to copy text into another tab. Click the button on the right edge of the page to translate it. Click again to get the original page back. It is a Chrome extension and covers 31 languages.

Use Chrome’s built-in translator, a free service such as Google or MyMemory, or enter your own API. There is no account, subscription, advertising or analytics. Your browser sends the text straight to the service you chose. We don't run a server in between.

The interface is in Chinese in a Chinese browser and in English in any other. You can change it in Settings.

[Privacy policy](docs/privacy.md) · [Report a problem](https://github.com/Sma1lboy/interleaf/issues) · In Chinese: [where data goes](docs/data.md), [test records](docs/verification.md)

| Webpages                                                                | PDFs                                                                                   | Videos                                                                                  |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ![Each paragraph has its translation below it](docs/images/en/page.jpg) | ![The original page on the left, the translation on the right](docs/images/en/pdf.jpg) | ![Captions with the original above and the translation below](docs/images/en/video.jpg) |

## Install

Interleaf is not in the Chrome Web Store yet, so for now you build it yourself. You need Chrome 129 or later and Node.js 22.13 or later.

```sh
git clone https://github.com/Sma1lboy/interleaf.git
cd interleaf
npm ci
npm run build
```

1. Open `chrome://extensions` and turn on Developer mode.
2. Click **Load unpacked** and choose the new `dist` folder.
3. Reload any page that was already open and click the Interleaf button on the right. The first click opens the settings. **Chrome** is already chosen: click **Save** and it translates on your computer.
4. Interleaf translates into Simplified Chinese at first. Click its toolbar icon and pick your own language.
5. Click the button on the page again. Translations appear below the original text.

To update, build again, click the reload icon for Interleaf on the extensions page, and reload your tabs.

**If you also use another translation extension**, such as Immersive Translate, turn on video captions and the triple-space shortcut in only one of them. Other extensions can hide YouTube's own captions, and then Interleaf cannot read them. If both listen for triple Space, the same text is translated twice.

## Everyday use

| Where      | How                                                                                                                                                                                                                                                                          |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Webpages   | Click **Translate page** or press `⌥ ⇧ A`. Switch between **Bilingual** and **Translation only** at any time. To translate only a selection, right-click it.                                                                                                                 |
| Text boxes | Press Space three times quickly. Your text is replaced with the translation. Press `Esc` or keep typing to cancel, or click **Undo** afterwards. Set a fixed language under **Input & appearance**. Password and one-time-code fields are skipped.                           |
| PDFs       | Click **Side-by-side PDF** and drop in a file, or open a PDF in Chrome and translate it from the toolbar icon. The original is on the left and the translation on the right, and both scroll and zoom together. Click a passage to compare it.                               |
| Videos     | Start the video and turn on **Captions**, or press `⌥ ⇧ C`. Interleaf reads the player's captions. On YouTube there is also a button in the player's control bar, next to CC, and it works in full screen. You can also load an SRT or WebVTT file, or transcribe the sound. |

On Windows and Linux the shortcuts are `Alt + Shift + A` and `Alt + Shift + C`. Change them at `chrome://extensions/shortcuts`.

## The button on the page

- Click it to translate. Click while it works to cancel. Point at it to open captions and the panel, or to hide it on this site or on all sites. On a touch screen, press and hold.
- Drag it up or down. It remembers its height. With a keyboard, use `Tab`, `↑`, `↓`, `Enter` and `Esc`. It stays out of full-screen video and print.
- To bring it back on a site, click the toolbar icon and choose **Show button on this site**. **Input & appearance** in Settings turns it on or off everywhere.

## Free services

None of these needs an API key. Selecting one does nothing until you click **Save**. The service you save receives the text you translate. When Google limits you, Chrome’s translator fills in on your computer. Interleaf never sends your text to a service you did not choose.

| Service        | Notes                                                                                                                                                                                    |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome         | The default. Translates on your computer, with no limit. Needs desktop Chrome 138 or later and downloads each language once. Plain translations, weak for Japanese. No Persian or Malay. |
| Google         | An [unofficial web endpoint](https://cors.dev/guides/free-translation-api). It can be rate-limited or change.                                                                            |
| MyMemory       | Good for short text. [5,000 characters a day](https://mymemory.translated.net/doc/usagelimits.php) without an account.                                                                   |
| Apertium       | Nine language pairs, including English and Spanish. No Chinese.                                                                                                                          |
| Bilibili Index | Chinese and English only. It needs a small helper running on your computer. See the [helper notes](docs/index-helper.md) (in Chinese).                                                   |

## Your own API

Under **My API**, enter an address, a model and a key. The form starts with OpenAI and `gpt-6-luna`, so with an OpenAI key you only paste the key. [Why this model](docs/models.md) (in Chinese). **Translation prompt** lets you change how it translates, for example with a list of terms. Leave the key empty for a local server that needs none, such as Ollama or LM Studio.

| Protocol          | What to enter                                                                                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenAI-compatible | The API root, a `/v1` base, or a full `/chat/completions` address. Addresses ending in `/responses` or `/messages` switch protocol automatically.  |
| Custom translator | A POST address. It receives `text_list`, `source_lang` and `target_lang`, and returns a `translations` array of strings or of objects with `text`. |
| DeepLX            | The full translation address.                                                                                                                      |

Remote addresses must use HTTPS. Plain HTTP works only for `127.0.0.1`, `localhost` and `[::1]`. If you change the address to another site, the old key is cleared.

## Videos without captions

Interleaf can turn the sound of a tab into text and translate that. You need a Whisper-compatible transcription API.

1. Open **Captions**, click **Set up speech**, enter the address and save.
2. Go back to the video and click **Transcribe tab**. **Sound is captured only after you click, only from that tab, and never from the microphone.**
3. Click stop on the player, or leave the page.

On a Mac you can transcribe without sending sound anywhere. Run `npm run speech:setup` once (it needs Git, CMake, C++ tools and a download of about 547 MiB), then open [Start-Speech.command](Start-Speech.command) and click **Use local URL** in Settings.

Captions arrive a few seconds late. Protected videos and captions that are part of the picture cannot be translated.

## PDFs and privacy

PDFs are opened inside your browser, and only the text to translate is sent out. A scanned page has no text, so Interleaf can send a picture of that page to your own image-capable model, but only after you click to recognize it.

API keys are saved in Chrome's local extension storage. Webpages cannot read them. This is not the same as a system keychain, so protect your computer account. A key is sent only to the API address you saved it for. Check the privacy rules of the service you choose before translating anything sensitive.

## Development

`npm run verify` runs the type check, unit tests and browser tests. The [development notes](docs/development.md) and [design notes](docs/design.md) are in Chinese.

## License

[MIT](LICENSE). PDFs are read with [PDF.js](https://github.com/mozilla/pdf.js), which ships with the extension under Apache 2.0.
