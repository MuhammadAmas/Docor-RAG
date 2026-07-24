(() => {
  const $ = (sel, root = document) => root.querySelector(sel);

  const app = $(".app");
  const hero = $("#hero");
  const chat = $("#chat");
  const messagesEl = $("#messages");
  const composer = $("#composer");
  const questionEl = $("#question");
  const sendBtn = $("#sendBtn");
  const fileInput = $("#fileInput");
  const fileInputReplace = $("#fileInputReplace");
  const clearBtn = $("#clearBtn");
  const newChatBtn = $("#newChatBtn");
  const docStrip = $("#docStrip");
  const docTrigger = $("#docTrigger");
  const docPanel = $("#docPanel");
  const docList = $("#docList");
  const docName = $("#docName");
  const docChunks = $("#docChunks");
  const pillOllama = $("#pillOllama");
  const themeToggle = $("#themeToggle");
  const toastStack = $("#toastStack");
  const dropOverlay = $("#dropOverlay");
  const quickAsks = $("#quickAsks");
  const heroSuggestions = $("#heroSuggestions");

  let busy = false;
  let hasDocs = false;
  let messageCount = 0;

  // ---------- Theme ----------
  function initTheme() {
    const stored = localStorage.getItem("docor-theme");
    const theme = stored || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    applyTheme(theme);
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    themeToggle.setAttribute("aria-pressed", String(theme === "dark"));
    themeToggle.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
    localStorage.setItem("docor-theme", theme);
  }

  themeToggle.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(next);
  });

  // ---------- Toasts ----------
  function showToast(text, ms = 3200) {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = text;
    toastStack.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    setTimeout(() => {
      el.classList.remove("show");
      setTimeout(() => el.remove(), 250);
    }, ms);
  }

  // ---------- View state ----------
  function setView() {
    app.classList.toggle("has-docs", hasDocs);
    docStrip.hidden = !hasDocs;
    if (hasDocs) {
      hero.hidden = true;
      chat.hidden = false;
      updateEmptyState();
    } else {
      hero.hidden = false;
      chat.hidden = true;
      clearEmptyState();
      docPanel.hidden = true;
      docTrigger.setAttribute("aria-expanded", "false");
    }
  }

  function updateEmptyState() {
    const existing = messagesEl.querySelector(".empty-chat");
    if (messageCount > 0) {
      existing?.remove();
      quickAsks.hidden = true;
      return;
    }
    if (!existing) {
      const empty = document.createElement("div");
      empty.className = "empty-chat";
      empty.innerHTML = `
        <h2>Ask this document</h2>
        <p>Questions are answered only from indexed passages — with citations you can inspect.</p>
      `;
      messagesEl.prepend(empty);
    }
    quickAsks.hidden = false;
  }

  function clearEmptyState() {
    messagesEl.querySelector(".empty-chat")?.remove();
    quickAsks.hidden = true;
  }

  function autoResize() {
    questionEl.style.height = "auto";
    questionEl.style.height = `${Math.min(questionEl.scrollHeight, 130)}px`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatAnswerHtml(text) {
    const escaped = escapeHtml(text);
    return escaped.replace(
      /\[(\d+)\]/g,
      '<button type="button" class="cite" data-ref="$1">$1</button>',
    );
  }

  function highlightSource(wrap, ref) {
    wrap.querySelectorAll(".source-card").forEach((card) => {
      const active = card.dataset.ref === String(ref);
      card.classList.toggle("is-active", active);
      if (active) {
        card.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
    wrap.querySelectorAll(".cite").forEach((c) => {
      c.classList.toggle("is-active", c.dataset.ref === String(ref));
    });
  }

  // ---------- Messages ----------
  function appendMessage(role, content, opts = {}) {
    const { sources, isError, question } = opts;
    messagesEl.querySelector(".empty-chat")?.remove();
    quickAsks.hidden = true;

    const wrap = document.createElement("div");
    wrap.className = `msg ${role}`;

    if (role === "assistant" && content !== "__typing__") {
      const label = document.createElement("div");
      label.className = "msg-label";
      label.textContent = "Docor";
      wrap.appendChild(label);
    }

    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    if (isError) bubble.classList.add("is-error");
    if (role === "assistant" && content === "__typing__") {
      bubble.innerHTML =
        '<div class="typing" aria-label="Thinking"><span></span><span></span><span></span></div>';
    } else if (role === "assistant") {
      bubble.innerHTML = formatAnswerHtml(content);
    } else {
      bubble.textContent = content;
    }
    wrap.appendChild(bubble);

    if (role === "assistant" && content !== "__typing__") {
      const actions = document.createElement("div");
      actions.className = "msg-actions";

      if (!isError) {
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "action-btn";
        copyBtn.textContent = "Copy";
        copyBtn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(content);
            copyBtn.textContent = "Copied";
            setTimeout(() => (copyBtn.textContent = "Copy"), 1400);
          } catch {
            showToast("Couldn't copy — select the text instead");
          }
        });
        actions.appendChild(copyBtn);
      }

      if (isError && question) {
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "action-btn";
        retryBtn.textContent = "Retry";
        retryBtn.addEventListener("click", () => {
          wrap.remove();
          ask(question);
        });
        actions.appendChild(retryBtn);
      }

      wrap.appendChild(actions);

      if (Array.isArray(sources) && sources.length) {
        const label = `${sources.length} source${sources.length === 1 ? "" : "s"}`;
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "action-btn sources-toggle";
        toggle.textContent = label;
        toggle.setAttribute("aria-expanded", "false");
        actions.appendChild(toggle);

        const list = document.createElement("div");
        list.className = "sources-inline";
        list.hidden = true;

        sources.forEach((s) => {
          const card = document.createElement("article");
          card.className = "source-card";
          card.dataset.ref = String(s.ref);
          const sim =
            s.similarity != null && !Number.isNaN(Number(s.similarity))
              ? ` · ${Number(s.similarity).toFixed(3)}`
              : "";
          card.innerHTML = `
            <header class="source-card-head">
              <strong>[${escapeHtml(String(s.ref))}] ${escapeHtml(s.source || "document")}</strong>
              <span>chunk ${escapeHtml(String(s.chunkIndex))}${escapeHtml(sim)}</span>
            </header>
            <p class="source-card-body">${escapeHtml(s.excerpt || "")}</p>
          `;
          list.appendChild(card);
        });

        const openSources = (ref) => {
          list.hidden = false;
          toggle.setAttribute("aria-expanded", "true");
          toggle.textContent = "Hide sources";
          if (ref != null) highlightSource(wrap, ref);
          requestAnimationFrame(() => {
            list.scrollIntoView({ behavior: "smooth", block: "nearest" });
          });
        };

        const closeSources = () => {
          list.hidden = true;
          toggle.setAttribute("aria-expanded", "false");
          toggle.textContent = label;
          wrap.querySelectorAll(".cite.is-active, .source-card.is-active").forEach((el) => {
            el.classList.remove("is-active");
          });
        };

        toggle.addEventListener("click", () => {
          if (list.hidden) openSources();
          else closeSources();
        });

        bubble.addEventListener("click", (e) => {
          const cite = e.target.closest(".cite");
          if (!cite) return;
          openSources(cite.dataset.ref);
        });

        wrap.appendChild(list);
      }
    }

    messagesEl.appendChild(wrap);
    messageCount += 1;
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return wrap;
  }

  // ---------- Document panel ----------
  function renderDocList(documents) {
    docList.innerHTML = "";
    if (!documents || !documents.length) return;
    documents.forEach((d) => {
      const li = document.createElement("li");
      li.className = "doc-list-item";
      li.innerHTML = `
        <span class="doc-list-name">${escapeHtml(d.source || "document.pdf")}</span>
        <span class="doc-list-count">${escapeHtml(String(d.chunks ?? ""))} chunks</span>
      `;
      docList.appendChild(li);
    });
  }

  docTrigger.addEventListener("click", () => {
    const willOpen = docPanel.hidden;
    docPanel.hidden = !willOpen;
    docTrigger.setAttribute("aria-expanded", String(willOpen));
  });

  document.addEventListener("click", (e) => {
    if (docPanel.hidden) return;
    if (docStrip.contains(e.target)) return;
    docPanel.hidden = true;
    docTrigger.setAttribute("aria-expanded", "false");
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !docPanel.hidden) {
      docPanel.hidden = true;
      docTrigger.setAttribute("aria-expanded", "false");
    }
  });

  newChatBtn.addEventListener("click", () => {
    messageCount = 0;
    messagesEl.innerHTML = "";
    setView();
    docPanel.hidden = true;
    docTrigger.setAttribute("aria-expanded", "false");
  });

  // ---------- Status polling ----------
  async function refreshStatus() {
    try {
      const health = await fetch("/health").then((r) => r.json());
      pillOllama.dataset.state = health.ollama ? "ok" : "bad";
      const narrow = window.matchMedia("(max-width: 520px)").matches;
      if (health.ollama) {
        pillOllama.textContent = narrow ? health.model : `Ollama · ${health.model}`;
        pillOllama.title = `Ollama · ${health.model}`;
      } else {
        pillOllama.textContent = narrow ? "Offline" : "Ollama offline";
        pillOllama.title = "Ollama offline";
      }

      const status = await fetch("/ingestion/status").then((r) => r.json());
      hasDocs = status.totalChunks > 0;
      if (hasDocs) {
        const docs = status.documents || [];
        if (docs.length) {
          const primary = docs[0];
          docName.textContent = docs.length > 1 ? `${primary.source} +${docs.length - 1}` : primary.source;
        }
        docChunks.textContent = `${status.totalChunks} chunks`;
        renderDocList(docs);
      }
      setView();
    } catch {
      pillOllama.dataset.state = "bad";
      pillOllama.textContent = "API offline";
    }
  }

  // ---------- Upload ----------
  async function uploadFile(file) {
    if (!file) return;
    if (file.type !== "application/pdf") {
      showToast("Only PDF files are supported");
      return;
    }
    busy = true;
    showToast(`Indexing ${file.name}…`);
    const body = new FormData();
    body.append("file", file);
    try {
      const res = await fetch("/ingestion/upload", { method: "POST", body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `Upload failed (${res.status})`);
      const wasEmpty = !hasDocs;
      hasDocs = true;
      docName.textContent = data.source || file.name;
      docChunks.textContent = `${data.totalChunksInStore} chunks`;
      setView();
      if (wasEmpty) {
        messageCount = 0;
        messagesEl.innerHTML = "";
        setView();
      }
      appendMessage(
        "assistant",
        `Indexed "${data.source}" into ${data.chunksAdded} chunks. Ask anything from the document.`,
      );
      showToast("Document ready");
      refreshStatus();
    } catch (err) {
      showToast(err.message || "Upload failed");
    } finally {
      busy = false;
    }
  }

  // ---------- Ask ----------
  async function ask(question) {
    const q = (question || "").trim();
    if (!q || busy) return;
    if (!hasDocs) {
      showToast("Upload a PDF first");
      return;
    }

    busy = true;
    sendBtn.disabled = true;
    appendMessage("user", q);
    questionEl.value = "";
    autoResize();
    const typing = appendMessage("assistant", "__typing__");

    try {
      const res = await fetch("/query/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      const data = await res.json().catch(() => ({}));
      typing.remove();
      messageCount = Math.max(0, messageCount - 1);
      if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
      appendMessage("assistant", data.answer || "(empty answer)", { sources: data.sources });
    } catch (err) {
      typing.remove();
      messageCount = Math.max(0, messageCount - 1);
      appendMessage("assistant", err.message || "Something went wrong.", { isError: true, question: q });
    } finally {
      busy = false;
      sendBtn.disabled = false;
      questionEl.focus();
    }
  }

  // ---------- Wiring ----------
  composer.addEventListener("submit", (e) => {
    e.preventDefault();
    ask(questionEl.value);
  });

  questionEl.addEventListener("input", autoResize);
  questionEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      ask(questionEl.value);
    }
  });

  fileInput.addEventListener("change", () => {
    uploadFile(fileInput.files?.[0]);
    fileInput.value = "";
  });
  fileInputReplace.addEventListener("change", () => {
    uploadFile(fileInputReplace.files?.[0]);
    fileInputReplace.value = "";
  });

  clearBtn.addEventListener("click", async () => {
    if (busy) return;
    try {
      await fetch("/ingestion/clear", { method: "DELETE" });
      hasDocs = false;
      messageCount = 0;
      messagesEl.innerHTML = "";
      setView();
      await refreshStatus();
      showToast("All documents cleared");
    } catch {
      showToast("Could not clear documents");
    }
  });

  function wireSuggestions(root) {
    root?.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-q]");
      if (!btn) return;
      if (!hasDocs) {
        showToast("Upload a PDF first");
        return;
      }
      ask(btn.dataset.q);
    });
  }
  wireSuggestions(heroSuggestions);
  wireSuggestions(quickAsks);

  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragDepth += 1;
    dropOverlay.hidden = false;
  });
  window.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.hidden = true;
  });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.hidden = true;
    const file = [...(e.dataTransfer?.files || [])].find((f) => f.type === "application/pdf");
    if (file) uploadFile(file);
    else showToast("Drop a PDF file");
  });

  initTheme();
  refreshStatus();
  setInterval(refreshStatus, 15000);
})();
