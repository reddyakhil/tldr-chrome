# TLDR (Claude)

A Chrome extension that summarizes the page you're on, or any text you select, in a side panel using Claude. You bring your own Anthropic API key and can edit the prompt.

## Features

- One click opens a side panel and summarizes the current page. Keyboard shortcut: `Option+Shift+T` on Mac, `Alt+Shift+T` on Windows and Linux
- Right-click selected text and choose "TLDR selection" to summarize just that
- Ask follow-up questions about the page
- Editable prompt, model picker, and a custom model ID option
- No build step and no dependencies

## Install

1. Download this repo (Code > Download ZIP) and unzip it, or `git clone` it.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the folder.
5. The settings page opens on first install. Paste your Anthropic API key (create one at https://console.anthropic.com) and click **Save**. Use **Test key** to confirm it works.

## Privacy and cost

- Your API key is stored only in your browser (`chrome.storage.local`).
- Page text is sent only to `api.anthropic.com`, and only when the side panel runs. There is no other server and no analytics.
- With the panel open, the summary runs automatically on the active tab, so each page you view while it is open uses your API credits.
- The extension requests access to all sites so it can read whichever page you choose to summarize.

## Limits

Chrome blocks extensions on `chrome://` pages, the Chrome Web Store, and some PDFs, so those can't be summarized.
