# Margin

Select text in Brave or Chrome and look it up in the side panel. The page you are reading stays put.

The usual path is select, right-click, Search, and a new tab. Margin puts the answer in the margin instead: a dictionary when the selection is one English word, an encyclopedia page when it is a name, web results when you want the open web, and translation between English, Hindi, and Gujarati. Pin a passage and it remembers the page it came from.

No account. The extension has no server. Lookups go from your browser to those sources.

## Install

Download [releases/margin-1.0.0-mv3.zip](releases/margin-1.0.0-mv3.zip), or clone this repo. The zip is the Manifest V3 package: `manifest.json` is at the root, which is what a Chrome Web Store upload expects. Unzip it into its own folder. If you clone instead, that folder is this one.

```bash
git clone https://github.com/abhieq31/margin.git
cd margin
```

Icons are already in `icons/`. If they are missing, `node tools/write-icons.mjs` writes them. Node is not needed for anything else.

1. Open `brave://extensions` (or `chrome://extensions`).
2. Turn on **Developer mode**.
3. **Load unpacked** and choose the folder that contains `manifest.json`.
4. Select text on any normal web page and press **Alt+Shift+M**.

You can also right-click the selection and choose **Look up in Margin**, or click the small Margin chip that appears beside a selection. The chip can be turned off in settings. Clicking the toolbar icon opens the panel too.

If Alt+Shift+M is already used, set another shortcut at `brave://extensions/shortcuts` or `chrome://extensions/shortcuts`.

## What a lookup does

| Selection | What you get |
| --- | --- |
| One English word | Dictionary (meaning, part of speech, pronunciation when the source has it) |
| A name or short phrase | Wikipedia summary, in English, Hindi, or Gujarati depending on the script |
| Anything | DuckDuckGo results, opened only if you click one |
| Another script | A translation into English, with Hindi and Gujarati available on the Translate tab |

Pins live in `chrome.storage.local` on that browser profile. Export them as Markdown from the Pins view. History of the current session stays in session storage and disappears when the browser closes.

## Optional margin note

Settings can store an API base, a model name, and a key for a short explanation of the passage. Any OpenAI-compatible chat API works. For xAI, the base is `https://api.x.ai/v1` and a current model is `grok-4.5`. Margin asks for permission to call only that host. The key is not in this repository and is not sent anywhere except the host you set.

Dictionary, Wikipedia, web, and translation do not need a key.

## Privacy

Margin does not run an account system and does not ship with analytics. A lookup sends the selected text to the source that can answer it:

- `api.dictionaryapi.dev` for English definitions
- `*.wikipedia.org` for encyclopedia pages
- `api.duckduckgo.com` and `html.duckduckgo.com` for web results
- `api.mymemory.translated.net` for translation
- the API host you configure, only when you click Explain

Restricted browser pages (the web store, some PDFs, `brave://` pages) cannot be read by the shortcut. Right-click still works on many of them, because the browser itself passes the selection.

## Permissions

- **sidePanel** opens the browser side panel on the right
- **contextMenus** adds Look up in Margin
- **storage** keeps pins, the chip setting, and an optional key
- **activeTab** and **scripting** read the current selection when you press the shortcut
- **host permissions** are limited to the sources above

## License

[MIT](LICENSE)
