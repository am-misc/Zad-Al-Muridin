(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const root = document.documentElement;
  const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del: k => { try { localStorage.removeItem(k); } catch {} }
  };

  let book, cur = 0, io;
  let editMode = false, activeEd = -1, dirtyCount = 0;
  const DRAFT_KEY = "zad_book_draft";
  const GH_KEY = "zad_gh_cfg";

  // Toast helper
  const toastEl = document.createElement("div");
  toastEl.className = "toast";
  document.body.appendChild(toastEl);
  let toastT;
  const toast = msg => {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastT);
    toastT = setTimeout(() => toastEl.classList.remove("show"), 2000);
  };

  // Theme & Font size
  const moonSvg = `<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>`;
  const sunSvg = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;
  const initTheme = store.get("theme", matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const setTheme = t => {
    root.dataset.theme = t;
    store.set("theme", t);
    $("#theme").innerHTML = t === "dark" ? sunSvg : moonSvg;
  };
  setTheme(initTheme);
  $("#theme").onclick = () => setTheme(root.dataset.theme === "dark" ? "light" : "dark");

  let fs = store.get("fs", 1);
  const setFs = v => {
    fs = Math.round(Math.min(1.75, Math.max(0.8, v)) * 100) / 100;
    root.style.setProperty("--fs", fs);
    store.set("fs", fs);
  };
  setFs(fs);
  $("#fup").onclick = () => setFs(fs + 0.1);
  $("#fdn").onclick = () => setFs(fs - 0.1);

  // Mobile drawer
  const toggle = f => document.body.classList.toggle("open", f);
  $("#menu").onclick = () => toggle(true);
  $("#scrim").onclick = () => toggle(false);

  // Format Quran ayah numbers (Arabic-Indic digits) cleanly with nbsp to avoid orphan wrap
  const formatQuran = txt =>
    esc(txt).replace(/\s+([٠-٩]{1,3})(?=\s|$|﴾)/g, '&nbsp;<span class="ayah-num">$1</span>');

  // Highlight inline Quran verses ﴿...﴾ inside non-Quran Arabic blocks
  const formatArabic = txt =>
    esc(txt).replace(/(﴿[^﴾]+﴾)/g, '<span class="iq" lang="ar">$1</span>');

  // Extract repeat count badge from Malay instructions (e.g. "3 kali", "100 kali", "sekali")
  const extractRepeat = txt => {
    const m = txt.match(/\b(\d+)\s*kali\b/i);
    if (m) return `${m[1]}×`;
    if (/\bsekali\b/i.test(txt)) return "1×";
    return "";
  };

  const copyIcon = `<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>`;

  function blockHtml(b, idx) {
    if (editMode && idx === activeEd) {
      return editorHtml(b, idx);
    }
    if (b.t === "h2") {
      return `<h3 class="h2 rv" id="sub-${idx}" data-bi="${idx}">${esc(b.x)}</h3>`;
    }
    if (b.t === "m") {
      const rep = extractRepeat(b.x);
      const pill = rep ? `<span class="rep">${rep}</span>` : "";
      return `<p class="m rv" data-bi="${idx}">${b.n ? esc(b.n) + ". " : ""}${esc(b.x)}${pill}</p>`;
    }
    if (b.t === "q" || b.t === "a") {
      const num = b.n ? `<span class="num">${esc(b.n)}</span>` : "";
      const body = b.t === "q" ? formatQuran(b.x) : formatArabic(b.x);
      const mm = b.m ? `<span class="mm">${esc(b.m)}</span>` : "";
      return `<div class="blk ${b.t} rv" lang="ar" dir="rtl" data-bi="${idx}" data-copy="${esc(b.x)}">${num}${body}${mm}<button class="cp" type="button" aria-label="Salin teks" title="Salin">${copyIcon}</button></div>`;
    }
    return "";
  }

  function editorHtml(b, idx) {
    const types = [
      ["q", "Al-Quran"],
      ["a", "Doa / Zikir"],
      ["m", "Malay"],
      ["h2", "Heading"]
    ];
    const btns = types.map(([t, lbl]) =>
      `<button type="button" data-t="${t}" class="${b.t === t ? "on" : ""}">${lbl}</button>`
    ).join("");
    const pg = b.p ? `m.s. ${b.p}` : "";
    return (
      `<div class="ed-card" data-ed="${idx}">` +
      `<div class="ed-top"><div class="ed-types">${btns}</div><span class="ed-pg">${pg}</span></div>` +
      `<textarea class="ed-ta t-${b.t}" id="ed-ta">${esc(b.x)}</textarea>` +
      `<div class="ed-acts">` +
      `<div class="l"><button type="button" data-act="add">+ Below</button><button type="button" data-act="del" class="del">Delete</button></div>` +
      `<div class="r"><button type="button" data-act="cancel">Cancel</button><button type="button" data-act="save" class="pri">Done</button></div>` +
      `</div></div>`
    );
  }

  function updateEditBar() {
    $("#edit-bar").hidden = !editMode;
    $("#edit-btn").classList.toggle("active", editMode);
    document.body.classList.toggle("editing", editMode);
    const lbl = dirtyCount === 1 ? "1 change" : `${dirtyCount} changes`;
    $("#edit-status").textContent = dirtyCount > 0 ? `Edit mode · ${lbl} (draft saved)` : "Edit mode · Click any block to edit";
  }

  function saveDraft() {
    dirtyCount++;
    store.set(DRAFT_KEY, { book, dirtyCount });
    updateEditBar();
  }

  function setEditMode(on) {
    editMode = on;
    activeEd = -1;
    updateEditBar();
    renderSection(false);
    if (on) toast("Edit mode on — click any block");
  }

  $("#edit-btn").onclick = () => setEditMode(!editMode);

  $("#eb-reset").onclick = () => {
    if (!confirm("Buang semua draf tempatan dan muat semula dari server?")) return;
    store.del(DRAFT_KEY);
    dirtyCount = 0;
    activeEd = -1;
    fetch("data/book.json", { cache: "no-store" })
      .then(r => r.json())
      .then(b => { book = b; updateEditBar(); renderSection(false); toast("Draf dibuang"); });
  };

  $("#eb-export").onclick = () => {
    const json = JSON.stringify(book, null, 2);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "book.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    toast("book.json dimuat turun");
  };

  // GitHub Save Modal
  const ghModal = $("#gh-modal");
  const openGh = () => {
    const cfg = store.get(GH_KEY, {});
    if (cfg.repo) $("#gh-repo").value = cfg.repo;
    if (cfg.token) $("#gh-token").value = cfg.token;
    ghModal.hidden = false;
  };
  $("#eb-gh").onclick = openGh;
  $("#gh-close").onclick = () => { ghModal.hidden = true; };
  ghModal.onclick = e => { if (e.target === ghModal) ghModal.hidden = true; };
  $("#gh-clear-tok").onclick = () => {
    store.del(GH_KEY);
    $("#gh-token").value = "";
    toast("Token dipadam");
  };

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  $("#gh-commit").onclick = async () => {
    const repo = $("#gh-repo").value.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\/$/, "");
    const token = $("#gh-token").value.trim();
    const message = $("#gh-msg").value.trim() || "Edit text & tashkeel via Edit Mode";
    if (!repo || !repo.includes("/")) return toast("Masukkan repo: owner/name");
    if (!token) return toast("Masukkan Personal Access Token");

    const btn = $("#gh-commit");
    btn.disabled = true;
    btn.textContent = "Saving...";
    try {
      const apiUrl = `https://api.github.com/repos/${repo}/contents/data/book.json`;
      const headers = {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json"
      };
      const getRes = await fetch(apiUrl, { headers, cache: "no-store" });
      if (!getRes.ok) {
        const err = await getRes.json().catch(() => ({}));
        throw new Error(err.message || `GET gagal (${getRes.status})`);
      }
      const meta = await getRes.json();
      const content = utf8ToBase64(JSON.stringify(book, null, 2) + "\n");
      const putRes = await fetch(apiUrl, {
        method: "PUT",
        headers,
        body: JSON.stringify({ message, content, sha: meta.sha, branch: "main" })
      });
      if (!putRes.ok) {
        const err = await putRes.json().catch(() => ({}));
        throw new Error(err.message || `PUT gagal (${putRes.status})`);
      }
      store.set(GH_KEY, { repo, token });
      store.del(DRAFT_KEY);
      dirtyCount = 0;
      updateEditBar();
      ghModal.hidden = true;
      toast("Berjaya disimpan ke GitHub!");
    } catch (e) {
      toast("Ralat: " + e.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Commit & Push";
    }
  };

  function renderNav(filter = "") {
    const f = filter.trim().toLowerCase();
    const items = [];
    book.sections.forEach((s, i) => {
      const subs = s.blocks
        .map((b, bi) => (b.t === "h2" && b.x.length < 48 ? { text: b.x, bi } : null))
        .filter(Boolean);
      const matchSec = !f || s.title.toLowerCase().includes(f) || (s.arTitle || "").includes(f);
      const matchSubs = subs.filter(sb => !f || sb.text.toLowerCase().includes(f));
      if (!matchSec && matchSubs.length === 0) return;

      items.push(
        `<a href="#${s.id}" data-i="${i}" class="${i === cur ? "on" : ""}">` +
        `<span class="n">${String(i + 1).padStart(2, "0")}</span>` +
        `<span class="lbl">${esc(s.title)}${s.arTitle ? `<span class="ar-s" lang="ar" dir="rtl">${esc(s.arTitle)}</span>` : ""}</span>` +
        `</a>`
      );
      if (f || i === cur) {
        (f ? matchSubs : subs).forEach(sb => {
          items.push(
            `<a href="#${s.id}" data-i="${i}" data-sub="sub-${sb.bi}" class="sub">${esc(sb.text)}</a>`
          );
        });
      }
    });
    $("#nav").innerHTML = items.length ? items.join("") : `<div class="empty">Tiada bahagian sepadan</div>`;
  }

  $("#nav").onclick = e => {
    const a = e.target.closest("a");
    if (!a) return;
    e.preventDefault();
    go(+a.dataset.i, true, a.dataset.sub);
    toggle(false);
  };

  $("#q").addEventListener("input", e => renderNav(e.target.value));

  function renderSection(animate = true) {
    const s = book.sections[cur];
    const c = $("#content");
    if (animate) {
      c.classList.remove("fade");
      void c.offsetWidth;
      c.classList.add("fade");
    }
    const pgLabel = s.pages ? (s.pages[0] === s.pages[1] ? `m.s. ${s.pages[0]}` : `m.s. ${s.pages[0]}–${s.pages[1]}`) : "";
    c.innerHTML =
      `<div class="sec-h rv in">` +
      `<div class="kick"><span>${String(cur + 1).padStart(2, "0")} / ${String(book.sections.length).padStart(2, "0")}</span>${pgLabel ? `<span class="pg">· ${pgLabel}</span>` : ""}</div>` +
      `<h2>${esc(s.title)}</h2>` +
      (s.arTitle ? `<p class="ar-title" lang="ar" dir="rtl">${esc(s.arTitle)}</p>` : "") +
      `</div>` +
      s.blocks.map((b, bi) => blockHtml(b, bi)).join("");
    observe();
    if (editMode && activeEd >= 0) {
      const ta = $("#ed-ta");
      if (ta) {
        ta.focus();
        ta.style.height = Math.max(110, ta.scrollHeight + 8) + "px";
      }
    }
  }

  function go(i, push = true, subId = "") {
    cur = Math.max(0, Math.min(book.sections.length - 1, i));
    activeEd = -1;
    const s = book.sections[cur];
    renderSection(true);

    $("#title").textContent = s.title;
    document.title = `${s.title} · Zad Al-Muridin`;
    renderNav($("#q").value);
    document.querySelector("#nav a.on")?.scrollIntoView({ block: "nearest" });

    const p = book.sections[cur - 1], n = book.sections[cur + 1];
    $("#pager").innerHTML =
      (p ? `<a class="p" href="#${p.id}" data-i="${cur - 1}"><small>← Sebelum</small><b>${esc(p.title)}</b></a>` : "") +
      (n ? `<a class="n" href="#${n.id}" data-i="${cur + 1}"><small>Seterusnya →</small><b>${esc(n.title)}</b></a>` : "");

    if (subId) {
      requestAnimationFrame(() => document.getElementById(subId)?.scrollIntoView({ behavior: "smooth" }));
    } else {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    store.set("sec", s.id);
    if (push) history.replaceState(null, "", "#" + s.id);
  }

  $("#pager").onclick = e => {
    const a = e.target.closest("a");
    if (a) { e.preventDefault(); go(+a.dataset.i); }
  };

  // Delegated click handler for Copy & Edit Mode
  $("#content").onclick = e => {
    // Handle inline editor buttons
    const edCard = e.target.closest(".ed-card");
    if (edCard) {
      const idx = +edCard.dataset.ed;
      const b = book.sections[cur].blocks[idx];
      const tBtn = e.target.closest(".ed-types button");
      if (tBtn) {
        b.t = tBtn.dataset.t;
        edCard.querySelectorAll(".ed-types button").forEach(btn => btn.classList.toggle("on", btn === tBtn));
        const ta = $("#ed-ta");
        ta.className = `ed-ta t-${b.t}`;
        return;
      }
      const actBtn = e.target.closest("[data-act]");
      if (!actBtn) return;
      const act = actBtn.dataset.act;
      if (act === "cancel") {
        activeEd = -1;
        renderSection(false);
      } else if (act === "save") {
        b.x = $("#ed-ta").value.trim();
        activeEd = -1;
        saveDraft();
        renderSection(false);
      } else if (act === "del") {
        if (confirm("Padam blok ini?")) {
          book.sections[cur].blocks.splice(idx, 1);
          activeEd = -1;
          saveDraft();
          renderSection(false);
        }
      } else if (act === "add") {
        b.x = $("#ed-ta").value.trim();
        const nb = { p: b.p, t: b.t, x: "" };
        book.sections[cur].blocks.splice(idx + 1, 0, nb);
        activeEd = idx + 1;
        saveDraft();
        renderSection(false);
      }
      return;
    }

    // Handle copy button
    const cpBtn = e.target.closest(".cp");
    if (cpBtn && !editMode) {
      const text = cpBtn.closest(".blk")?.dataset.copy || "";
      if (!text) return;
      navigator.clipboard?.writeText(text).then(() => toast("Teks disalin")).catch(() => toast("Gagal menyalin"));
      return;
    }

    // Open block editor in Edit Mode
    if (editMode) {
      const target = e.target.closest("[data-bi]");
      if (!target) return;
      activeEd = +target.dataset.bi;
      renderSection(false);
    }
  };

  function observe() {
    io?.disconnect();
    if (editMode) {
      document.querySelectorAll(".rv").forEach(el => el.classList.add("in"));
      return;
    }
    io = new IntersectionObserver(es => {
      es.forEach(e => {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      });
    }, { rootMargin: "0px 0px -5% 0px" });
    document.querySelectorAll(".rv:not(.in)").forEach(el => io.observe(el));
  }

  addEventListener("scroll", () => {
    const h = document.documentElement;
    const pct = (h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight)) * 100;
    $("#bar").style.width = Math.min(100, Math.max(0, pct)) + "%";
  }, { passive: true });

  addEventListener("hashchange", () => {
    const i = book?.sections.findIndex(s => "#" + s.id === location.hash);
    if (i >= 0 && i !== cur) go(i, false);
  });

  addEventListener("keydown", e => {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (e.key === "ArrowRight") go(cur + 1);
    if (e.key === "ArrowLeft") go(cur - 1);
  });

  const urlEdit = new URLSearchParams(location.search).get("edit") === "1";

  fetch("data/book.json")
    .then(r => r.json())
    .then(b => {
      const draft = store.get(DRAFT_KEY, null);
      if (draft?.book?.sections) {
        book = draft.book;
        dirtyCount = draft.dirtyCount || 0;
        if (dirtyCount > 0) toast(`Draf dimuatkan (${dirtyCount} changes)`);
      } else {
        book = b;
      }
      if (urlEdit) {
        editMode = true;
      }
      updateEditBar();
      let i = book.sections.findIndex(s => "#" + s.id === location.hash);
      if (i < 0) i = Math.max(0, book.sections.findIndex(s => s.id === store.get("sec", "")));
      go(i, false);
    });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();
