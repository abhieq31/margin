# Margin

Select text and look it up in the side panel, so the page you are reading stays put.

A word opens a dictionary, a name opens Wikipedia, and the web is there when you want it. Hindi and Gujarati translate without an account. Nothing is sent to a Margin server, because there isn't one.

![The Margin side panel, in the dark theme, after looking up the word margin](docs/sidepanel.png)

The panel follows the system theme. The picture above is the dark one.

## Install

Desktop Chrome or Brave, version 116 or newer. There is no store listing; load the extension locally.

1. Download [margin-1.1.0-mv3.zip](releases/margin-1.1.0-mv3.zip) and unzip it, or clone this repo. The zip has `manifest.json` at its root.
2. Open `chrome://extensions` or `brave://extensions`.
3. Turn on **Developer mode**, choose **Load unpacked**, and select the folder that contains `manifest.json`.
4. Select text and press **Alt+Shift+M**.

You can also right-click the selection and choose **Look up in Margin**, click the toolbar icon, or use the small Margin chip beside a selection. Turn the chip off in settings. If the shortcut is taken, change it at `chrome://extensions/shortcuts` or `brave://extensions/shortcuts`.

Icons are already in `icons/`. If they are missing, `node tools/write-icons.mjs` writes them.

## How it works

The shortcut, the right-click menu, the toolbar icon, and the chip open the browser side panel and pass it the selection. The panel asks these sources in parallel and shows each answer as it arrives:

- [Free Dictionary API](https://dictionaryapi.dev/) for one English word
- Wikipedia, in English, Hindi, or Gujarati, following the script of the selection
- DuckDuckGo for web results
- [MyMemory](https://mymemory.translated.net/) for translation

Pins stay in `chrome.storage.local` on that profile. Export them as Markdown from Pins. Lookup history for the session clears when the browser closes.

An optional margin note calls an OpenAI-compatible API only after you save a key in settings. The key stays on this machine and is sent only to the https host you name. The placeholders use `https://api.x.ai/v1` and a model name; set the model that provider currently documents. Dictionary, Wikipedia, web, and translation do not need a key.

## Limitations

- The side panel is a desktop Chrome and Brave API. It is not available on mobile.
- The dictionary is English, and only for a single word.
- Wikipedia is skipped for long passages. Web search uses the first few words of a long selection.
- Web results depend on DuckDuckGo's HTML page, which can change or refuse the request.
- MyMemory is a public translator with a daily quota. Passages are cut at 450 characters.
- The shortcut cannot read the Chrome Web Store, browser settings, or some PDFs. Right-click still works on many of those, because the browser passes the selection.
- The chip does not appear on `chrome://` pages.

## Permissions

Install asks for the side panel, a context menu, storage, the active tab, and scripting, so the shortcut can read the selection. Host access is limited to the dictionary, Wikipedia, DuckDuckGo, and MyMemory.

Saving your own API address asks for that one https origin. It is not granted at install.

## License

[MIT](LICENSE)
