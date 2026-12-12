const $ = (id) => document.getElementById(id);
let settings;
let controller = null;
let target = null; // { kind: "page" | "selection", tabId, title, url, content, truncated }
let turns = [];    // [{ role: "user" | "assistant", content, isPrompt }]
let loadSeq = 0;

init();

async function init() {
  settings = await getSettings();

  for (const m of MODELS) addOption($("model"), m.id, m.label);
  if (!MODELS.some((m) => m.id === settings.model)) addOption($("model"), settings.model, settings.model);
  $("model").value = settings.model;
  $("model").addEventListener("change", () => saveSettings({ model: $("model").value }));

  // Prompt editor (pop-up)
  $("editPrompt").addEventListener("click", openPromptDialog);
  $("prompt").addEventListener("input", updatePromptState);
  $("resetPrompt").addEventListener("click", () => { $("prompt").value = DEFAULT_PROMPT; updatePromptState(); });
  $("cancelPrompt").addEventListener("click", () => $("promptDialog").close());
  $("savePrompt").addEventListener("click", () => savePrompt(false));
  $("saveRunPrompt").addEventListener("click", () => savePrompt(true));

  $("openOptions").addEventListener("click", () => chrome.runtime.openOptionsPage());
  $("refresh").addEventListener("click", () => loadAndMaybeRun({ force: true, fresh: true }));
  $("stop").addEventListener("click", () => controller?.abort());

  // Follow-up questions
  $("composer").addEventListener("submit", (e) => { e.preventDefault(); ask(); });
  $("question").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(); }
  });
  $("question").addEventListener("input", autosize);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.apiKey) location.reload();
    if (area === "session" && changes.pendingSelection?.newValue) loadAndMaybeRun({ force: true });
  });

  chrome.tabs.onActivated.addListener(() => loadAndMaybeRun());
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (info.status === "complete" && tab.active && tabId === target?.tabId) loadAndMaybeRun();
  });

  if (!settings.apiKey) {
    showError('Add your Anthropic API key in <a href="#" id="setKey">Settings</a> to get started.');
    $("setKey").addEventListener("click", (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
  }

  // Opening the panel (icon click) runs the prompt right away.
  await loadAndMaybeRun({ force: true });
}

function addOption(sel, value, label) {
  const o = document.createElement("option");
  o.value = value;
  o.textContent = label;
  sel.appendChild(o);
}

async function openPromptDialog() {
  settings = await getSettings();
  $("prompt").value = settings.prompt;
  updatePromptState();
  $("promptDialog").showModal();
  $("prompt").focus();
}

async function savePrompt(andRun) {
  const prompt = $("prompt").value.trim() || DEFAULT_PROMPT;
  await saveSettings({ prompt });
  settings.prompt = prompt;
  $("promptDialog").close();
  if (andRun && target?.content && !controller) runPrompt();
}

function updatePromptState() {
  $("promptState").textContent = $("prompt").value.trim() === DEFAULT_PROMPT.trim() ? "(default)" : "(custom)";
}

function autosize() {
  const q = $("question");
  q.style.height = "auto";
  q.style.height = Math.min(q.scrollHeight, 160) + "px";
}

// ---------- Loading the page ----------

async function loadAndMaybeRun({ force = false, fresh = false } = {}) {
  const seq = ++loadSeq;
  controller?.abort();
  hideError();
  const ok = await loadTarget();
  if (seq !== loadSeq) return;
  turns = [];
  if (!ok) { renderThread(); updateButtons(); return; }

  // Existing conversation for this page? Restore it instead of paying again.
  if (!fresh && target.kind === "page") {
    const saved = (await chrome.storage.session.get(chatKey()))[chatKey()];
    if (saved?.turns?.length) {
      turns = saved.turns;
      renderThread();
      updateButtons();
      return;
    }
  }

  renderThread();
  settings = await getSettings();
  if (force && settings.apiKey) runPrompt();
  else updateButtons();
}

async function loadTarget() {
  settings = await getSettings();

  // 1. Selection sent from the right-click menu (last 2 minutes)
  const { pendingSelection } = await chrome.storage.session.get("pendingSelection");
  if (pendingSelection && Date.now() - pendingSelection.at < 120000) {
    await chrome.storage.session.remove("pendingSelection");
    setTarget({ kind: "selection", tabId: null, title: pendingSelection.title, url: pendingSelection.url, content: pendingSelection.text });
    return true;
  }

  // 2. Current tab: selection if any, otherwise the readable page text
  const forced = new URLSearchParams(location.search).get("tabId"); // dev/testing hook
  const [tab] = forced
    ? [await chrome.tabs.get(Number(forced))]
    : await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) return false;
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractPage });
    setTarget({
      kind: result.selection ? "selection" : "page",
      tabId: tab.id,
      title: tab.title,
      url: tab.url,
      content: result.selection || result.text
    });
    return true;
  } catch (e) {
    target = { tabId: tab.id };
    $("source").innerHTML = `<span class="muted">${escapeHtml(tab.title || tab.url || "This tab")}</span><br>Can't read this page. Chrome blocks extensions on chrome:// pages, the Web Store, and some PDFs.`;
    return false;
  }
}

function setTarget(t) {
  t.truncated = t.content.length > settings.maxChars;
  t.content = t.content.slice(0, settings.maxChars);
  target = t;
  const words = t.content.split(/\s+/).filter(Boolean).length;
  const label = t.kind === "selection" ? "Selected text" : "Page";
  $("source").innerHTML = `<strong>${label}</strong> · ${words.toLocaleString()} words${t.truncated ? " (trimmed)" : ""}<br><span class="muted">${escapeHtml(t.title || t.url)}</span>`;
  if (words < 20) $("source").innerHTML += '<br><span class="warn">Very little text found on this page.</span>';
}

// Runs inside the page.
function extractPage() {
  const sel = String(window.getSelection?.() || "").trim();
  if (sel.length > 40) return { selection: sel };
  const pick =
    document.querySelector("article") ||
    document.querySelector("main") ||
    document.querySelector('[role="main"]') ||
    document.body;
  let text = (pick.innerText || "").trim();
  if (text.length < 500) text = (document.body.innerText || "").trim();
  text = text.replace(/\n{3,}/g, "\n\n");
  return { text };
}

// ---------- Conversation ----------

function chatKey() {
  return `chat:page:${target.url}`;
}

async function saveChat() {
  if (target?.kind === "page") await chrome.storage.session.set({ [chatKey()]: { turns } });
}

function runPrompt() {
  turns = [];
  send(settings.prompt.trim() || DEFAULT_PROMPT, true);
}

function ask() {
  const q = $("question").value.trim();
  if (!q || controller || !target?.content) return;
  $("question").value = "";
  autosize();
  send(q, false);
}

async function send(text, isPrompt) {
  hideError();
  if (!target?.content) return;
  settings = await getSettings();
  if (!settings.apiKey) return;

  const runTarget = target;
  turns.push({ role: "user", content: text, isPrompt });
  renderThread();
  const bubble = addAssistantBubble();

  controller?.abort();
  const myController = (controller = new AbortController());
  updateButtons();

  try {
    const reply = await chat({
      apiKey: settings.apiKey,
      model: $("model").value,
      system: buildSystem(runTarget),
      messages: turns.map(({ role, content }) => ({ role, content })),
      signal: myController.signal,
      onText: (t) => {
        if (target !== runTarget) return;
        bubble.querySelector(".body").innerHTML = renderMarkdown(t);
        scrollToBottom();
      }
    });
    if (target !== runTarget) return;
    turns.push({ role: "assistant", content: reply });
    await saveChat();
    renderThread();
  } catch (e) {
    if (target !== runTarget) return;
    turns.pop(); // drop the unanswered question so the history stays valid
    if (e.name !== "AbortError") showError(escapeHtml(e.message));
    if (!isPrompt && e.name !== "AbortError") $("question").value = text;
    renderThread();
  } finally {
    if (controller === myController) controller = null;
    updateButtons();
  }
}

function renderThread() {
  const el = $("thread");
  el.innerHTML = "";
  for (const t of turns) {
    if (t.role === "user") {
      const d = document.createElement("div");
      if (t.isPrompt) {
        d.className = "chip";
        d.textContent = "Ran your prompt";
        d.title = t.content;
      } else {
        d.className = "msg user";
        d.textContent = t.content;
      }
      el.appendChild(d);
    } else {
      const d = document.createElement("div");
      d.className = "msg assistant";
      d.innerHTML = `<div class="body">${renderMarkdown(t.content)}</div>`;
      const c = document.createElement("button");
      c.className = "link-btn copy";
      c.textContent = "Copy";
      c.addEventListener("click", async () => {
        await navigator.clipboard.writeText(t.content);
        c.textContent = "Copied";
        setTimeout(() => (c.textContent = "Copy"), 1200);
      });
      d.appendChild(c);
      el.appendChild(d);
    }
  }
  if (!turns.length && target?.content) {
    el.innerHTML = '<p class="muted small empty">Ask a question about this page below, or click ↻ to run your prompt.</p>';
  }
  scrollToBottom();
}

function addAssistantBubble() {
  const d = document.createElement("div");
  d.className = "msg assistant";
  d.innerHTML = '<div class="body"><p class="muted">Thinking…</p></div>';
  $("thread").appendChild(d);
  scrollToBottom();
  return d;
}

function scrollToBottom() {
  const el = $("thread");
  el.scrollTop = el.scrollHeight;
}

function updateButtons() {
  const busy = !!controller;
  const ready = !!target?.content && !!settings.apiKey;
  $("stop").classList.toggle("hidden", !busy);
  $("send").classList.toggle("hidden", busy);
  $("question").disabled = !ready;
  $("send").disabled = !ready;
}

function showError(html) {
  $("error").innerHTML = html;
  $("error").classList.remove("hidden");
}
function hideError() {
  $("error").classList.add("hidden");
}
