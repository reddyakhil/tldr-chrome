// Shared settings, Claude API call, and a tiny markdown renderer.

const DEFAULT_PROMPT = `Summarize this page for a busy founder/CEO.

- Start with a one-sentence TL;DR in bold.
- Then give the 5 most important points as short bullets.
- Call out any numbers, dates, decisions, or action items.
- Plain language. No filler, no em dashes.`;

const MODELS = [
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5 (fast)" },
  { id: "claude-opus-5-5", label: "Opus 5.5 (best)" }
];

const DEFAULTS = {
  apiKey: "",
  model: "claude-sonnet-5-5",
  prompt: DEFAULT_PROMPT,
  maxChars: 200000
};

async function getSettings() {
  const s = await chrome.storage.local.get(Object.keys(DEFAULTS));
  return { ...DEFAULTS, ...s };
}

async function saveSettings(patch) {
  await chrome.storage.local.set(patch);
}

// System prompt carrying the page. Marked cacheable so follow-up questions are cheap and fast.
function buildSystem({ title, url, content }) {
  return [
    {
      type: "text",
      text:
        "You are a reading assistant inside a browser side panel. The user is looking at the page below. " +
        "Answer using the page content. If the page doesn't cover something, say so briefly, then answer from general knowledge if helpful. " +
        "Be concise and use plain language. Do not use em dashes.\n\n" +
        `<page title="${escapeAttr(title)}" url="${escapeAttr(url)}">\n${content}\n</page>`,
      cache_control: { type: "ephemeral" }
    }
  ];
}

// Streams a reply from Claude. onText(fullTextSoFar) is called as tokens arrive.
async function chat({ apiKey, model, system, messages, signal, onText }) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true"
    },
    body: JSON.stringify({ model, max_tokens: 4096, stream: true, system, messages })
  });

  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const j = await res.json();
      if (j?.error?.message) msg = j.error.message;
    } catch (_) {}
    throw new Error(msg);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let out = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop();
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data) continue;
      let evt;
      try { evt = JSON.parse(data); } catch (_) { continue; }
      if (evt.type === "content_block_delta" && evt.delta?.type === "text_delta") {
        out += evt.delta.text;
        onText(out);
      } else if (evt.type === "error") {
        throw new Error(evt.error?.message || "Stream error");
      }
    }
  }
  return out;
}

function escapeAttr(s) {
  return String(s || "").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Minimal markdown: headings, bullets, numbered lists, bold, italics, inline code, links.
function renderMarkdown(md) {
  const inline = (t) =>
    escapeHtml(t)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

  const lines = md.split("\n");
  let html = "";
  let list = null;
  const closeList = () => { if (list) { html += `</${list}>`; list = null; } };

  for (const raw of lines) {
    const line = raw.trimEnd();
    let m;
    if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) {
      if (list !== "ul") { closeList(); html += "<ul>"; list = "ul"; }
      html += `<li>${inline(m[1])}</li>`;
    } else if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
      if (list !== "ol") { closeList(); html += "<ol>"; list = "ol"; }
      html += `<li>${inline(m[1])}</li>`;
    } else if ((m = line.match(/^(#{1,4})\s+(.*)$/))) {
      closeList();
      html += `<h4>${inline(m[2])}</h4>`;
    } else if (line.trim() === "") {
      closeList();
    } else {
      closeList();
      html += `<p>${inline(line)}</p>`;
    }
  }
  closeList();
  return html;
}
