const $ = (id) => document.getElementById(id);

(async function init() {
  const s = await getSettings();
  for (const m of MODELS) {
    const o = document.createElement("option");
    o.value = m.id;
    o.textContent = m.label;
    $("model").appendChild(o);
  }
  const known = MODELS.some((m) => m.id === s.model);
  $("model").value = known ? s.model : MODELS[0].id;
  $("customModel").value = known ? "" : s.model;
  $("apiKey").value = s.apiKey;
  $("prompt").value = s.prompt;
  $("maxChars").value = s.maxChars;

  $("toggleKey").addEventListener("click", () => {
    const show = $("apiKey").type === "password";
    $("apiKey").type = show ? "text" : "password";
    $("toggleKey").textContent = show ? "Hide" : "Show";
  });
  $("save").addEventListener("click", save);
  $("reset").addEventListener("click", () => { $("prompt").value = DEFAULT_PROMPT; status("Prompt reset. Click Save."); });
  $("test").addEventListener("click", test);
})();

function currentModel() {
  return $("customModel").value.trim() || $("model").value;
}

async function save() {
  await saveSettings({
    apiKey: $("apiKey").value.trim(),
    model: currentModel(),
    prompt: $("prompt").value.trim() || DEFAULT_PROMPT,
    maxChars: Math.max(1000, parseInt($("maxChars").value, 10) || DEFAULTS.maxChars)
  });
  status("Saved.");
}

async function test() {
  status("Testing…");
  try {
    const out = await chat({
      apiKey: $("apiKey").value.trim(),
      model: currentModel(),
      messages: [{ role: "user", content: "Reply with exactly: OK" }],
      onText: () => {}
    });
    status(`Works. Model replied: ${out.trim().slice(0, 40)}`);
  } catch (e) {
    status(`Failed: ${e.message}`);
  }
}

function status(msg) {
  $("status").textContent = msg;
}
