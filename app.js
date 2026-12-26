(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const root = document.documentElement;
  const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del: k => { try { localStorage.removeItem(k); } catch {} }
  };

  let book, cur = 0;
  let editMode = false, active = "", dirtyCount = 0;
  const DRAFT_KEY = "zad_book_draft_v2";
  const GH_KEY = "zad_gh_cfg";

  const toastEl = document.createElement("div");
  toastEl.className = "toast";
  toastEl.setAttribute("role", "status");
  document.body.appendChild(toastEl);
  let toastT;
  const toast = msg => {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastT);
    toastT = setTimeout(() => toastEl.classList.remove("show"), 2400);
  };

  /* Theme and text size */
  const moon = `<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>`;
  const sun = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/></svg>`;
  const setTheme = t => { root.dataset.theme = t; $("#theme").innerHTML = t === "dark" ? sun : moon; };
  setTheme(store.get("theme", matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  $("#theme").onclick = () => { setTheme(root.dataset.theme === "dark" ? "light" : "dark"); store.set("theme", root.dataset.theme); };
  let fs = store.get("fs", 1);
  const setFs = v => { fs = Math.round(Math.min(1.7, Math.max(0.8, v)) * 10) / 10; root.style.setProperty("--fs", fs); store.set("fs", fs); };
  setFs(fs);
  $("#fup").onclick = () => setFs(fs + 0.1);
  $("#fdn").onclick = () => setFs(fs - 0.1);

  const toggle = f => { document.body.classList.toggle("open", f); $("#menu").setAttribute("aria-expanded", f); };
  $("#menu").onclick = () => toggle(true);
  $("#scrim").onclick = () => toggle(false);

  /* Tasbih counts: kept for the day, then start fresh */
  const today = () => new Date().toLocaleDateString("en-CA");
  let tally = store.get("zad_tally", {});
  if (tally.day !== today()) tally = { day: today(), c: {} };
  const bump = key => {
    if (tally.day !== today()) tally = { day: today(), c: {} };
    tally.c[key] = (tally.c[key] || 0) + 1;
    store.set("zad_tally", tally);
    return tally.c[key];
  };

  /* Text helpers */
  const AR = "[\\u0600-\\u06ff\\u08a0-\\u08ff\\ufb50-\\ufdff\\ufe70-\\ufeff]";
  const mixRe = new RegExp(`${AR}+(?:\\s+${AR}+)*`, "g");
  const mix = t => esc(t).replace(mixRe, m => `<span class="ar" lang="ar" dir="rtl">${m}</span>`);
  const toAr = n => String(n).replace(/\d/g, d => "٠١٢٣٤٥٦٧٨٩"[d]);
  const ayah = n => `<span class="ay">\u06dd${n}</span>`;
  const arabic = t => esc(t).replace(/﴿([^﴾]+)﴾/g, (_, v) =>
    `<span class="iq">﴿${v.replace(/ ([٠-٩]+)/g, (_, n) => "&nbsp;" + ayah(n))}﴾</span>`);
  const plain = p =>
    p.t === "q" ? p.x.map(([n, x]) => x + (n ? ` ﴿${toAr(n)}﴾` : "")).join(" ") + (p.r ? ` [${p.r}]` : "") :
    p.t === "names" ? p.x.join("، ") :
    p.t === "v" ? p.x.map(l => l.join(" ")).join("\n") : p.x;

  const copyIcon = `<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>`;

  const counter = (key, n) => {
    if (n === 1) return `<span class="once">Sekali</span>`;
    const c = Math.min(tally.c[key] || 0, n);
    return `<button class="count${c >= n ? " done" : ""}" type="button" data-key="${key}" data-n="${n}" style="--p:${c / n}" ` +
      `aria-label="Kira bacaan, ${c} daripada ${n}">${countText(c, n)}</button>`;
  };
  const countText = (c, n) => c >= n ? `<b>${n}×</b> selesai` : c ? `<b>${c}</b> / ${n}` : `<b>${n}×</b>`;

  function partHtml(p, id) {
    if (editMode && id === active) return editorHtml(p, id);
    const ed = editMode && p.t !== "q" && p.t !== "b" ? ` data-ed="${id}" tabindex="0"` : "";
    if (p.t === "b") return `<p class="bas" lang="ar" dir="rtl">${esc(p.x)}</p>`;
    if (p.t === "q") {
      return `<div class="q"><p lang="ar" dir="rtl">` +
        p.x.map(([n, x]) => esc(x) + (n ? "&nbsp;" + ayah(toAr(n)) : "")).join(" ") +
        `</p><footer><cite>${esc(p.r)}</cite>${p.n ? counter(id, p.n) : ""}</footer></div>`;
    }
    if (p.t === "names") return `<ul class="names" lang="ar" dir="rtl"${ed}>${p.x.map(n => `<li>${esc(n)}</li>`).join("")}</ul>`;
    if (p.t === "v") {
      return `<div class="verse" lang="ar" dir="rtl"${ed}>${p.x.map(l =>
        `<p${l.length === 1 ? ' class="solo"' : ""}>${l.map(h => `<span>${esc(h)}</span>`).join("")}</p>`).join("")}</div>`;
    }
    if (p.t === "m") return `<p class="m"${ed}>${mix(p.x)}</p>`;
    const cite = p.c ? `<cite>${p.c.map(esc).join("; ")}</cite>` : "";
    const foot = cite || p.n ? `<div class="pf">${cite}${p.n ? counter(id, p.n) : ""}</div>` : "";
    return `<div class="a${p.n ? " rep" : ""}"${ed}><p lang="ar" dir="rtl">${arabic(p.x)}</p>${foot}</div>`;
  }

  const partsHtml = (it, i) => it.parts.map((p, j) => partHtml(p, `${book.sections[cur].id}.${i}.${j}`)).join("");

  function itemHtml(it, i) {
    const sid = book.sections[cur].id;
    const head = it.label || it.n || it.sub
      ? `<header><div>${it.label ? `<h3>${mix(it.label)}</h3>` : ""}${it.sub ? `<p>${esc(it.sub)}</p>` : ""}</div>${it.n ? counter(`${sid}.${i}`, it.n) : ""}</header>` : "";
    return `<section class="box" id="i-${i}">${head}<div class="body">${partsHtml(it, i)}</div>` +
      `<button class="cp" type="button" data-copy="${i}" aria-label="Salin teks" title="Salin teks">${copyIcon}</button></section>`;
  }

  function editorHtml(p, id) {
    const val = p.t === "v" ? p.x.map(l => l.join(" / ")).join("\n") : p.t === "names" ? p.x.join("\n") : p.x;
    const hint = p.t === "v" ? "Satu baris untuk satu bait. Asingkan dua rangkap dengan /" : p.t === "names" ? "Satu nama untuk satu baris" : "";
    return `<div class="ed" data-id="${id}"><textarea id="ed-ta" aria-label="Teks" ${p.t === "m" ? "" : 'lang="ar" dir="rtl"'}>${esc(val)}</textarea>` +
      (hint ? `<p>${hint}</p>` : "") +
      `<div><button type="button" data-act="del" class="del">Padam</button><button type="button" data-act="add">Tambah di bawah</button><i></i>` +
      `<button type="button" data-act="cancel">Batal</button><button type="button" data-act="save" class="pri">Siap</button></div></div>`;
  }

  /* Edit mode */
  function updateEditBar() {
    $("#edit-bar").hidden = !editMode;
    $("#edit-btn").setAttribute("aria-pressed", editMode);
    document.body.classList.toggle("editing", editMode);
    $("#edit-status").textContent = dirtyCount ? `${dirtyCount} perubahan dalam draf` : "Tekan mana-mana teks untuk menyunting. Ayat Al-Quran dikunci.";
  }
  function saveDraft() { dirtyCount++; store.set(DRAFT_KEY, { book, dirtyCount }); updateEditBar(); }
  $("#edit-btn").onclick = () => { editMode = !editMode; active = ""; updateEditBar(); renderSection(); };
  $("#eb-reset").onclick = () => {
    if (!confirm("Buang semua perubahan dalam draf?")) return;
    store.del(DRAFT_KEY); dirtyCount = 0; active = "";
    fetch("data/book.json", { cache: "no-store" }).then(r => r.json())
      .then(b => { book = b; updateEditBar(); renderSection(); toast("Draf dibuang"); })
      .catch(() => toast("Tidak dapat memuatkan teks asal. Semak sambungan internet."));
  };
  $("#eb-export").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(book, null, 1)], { type: "application/json" }));
    a.download = "book.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };
  function editAct(act, id) {
    const [, i, j] = id.split("."), it = book.sections[cur].items[+i], p = it.parts[+j], v = $("#ed-ta").value.trim();
    const put = () => {
      if (p.t === "v") p.x = v.split("\n").filter(l => l.trim()).map(l => l.split("/").map(h => h.trim()));
      else if (p.t === "names") p.x = v.split("\n").map(n => n.trim()).filter(Boolean);
      else p.x = v;
    };
    if (act === "del") {
      if (!confirm("Padam teks ini?")) return;
      it.parts.splice(+j, 1);
      if (!it.parts.length) book.sections[cur].items.splice(+i, 1);
    } else if (act !== "cancel") put();
    active = "";
    if (act === "add") { it.parts.splice(+j + 1, 0, { t: p.t === "m" ? "m" : "a", x: "" }); active = `${book.sections[cur].id}.${i}.${+j + 1}`; }
    if (act !== "cancel") saveDraft();
    renderSection();
  }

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
    btn.textContent = "Menyimpan…";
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
      const content = utf8ToBase64(JSON.stringify(book, null, 1) + "\n");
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
      toast("Disimpan ke GitHub");
    } catch (e) {
      toast("Ralat: " + e.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Simpan";
    }
  };

  /* Contents */
  const strip = s => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, "").replace(/[\u0671\u0622\u0623\u0625]/g, "ا").replace(/['’`]/g, "");
  function renderNav(filter = "") {
    const f = strip(filter.trim());
    const groups = new Map();
    book.sections.forEach((s, i) => {
      let out = groups.get(s.part) || "";
      let subs = s.items.map((it, k) => ({ k, h: it.h, l: it.label, it })).filter(x => x.h || (f && x.l));
      const hit = !f || strip(s.title).includes(f) || strip(s.ar).includes(f);
      if (f) subs = subs.filter(x => strip(x.h || x.l).includes(f));
      if (!hit && !subs.length) return;
      out += `<a href="#${s.id}" data-i="${i}"${i === cur ? ' aria-current="page"' : ""}>${esc(s.title)}</a>`;
      if (f || i === cur) subs.forEach(x => {
        out += `<a class="sub" href="#${s.id}" data-i="${i}" data-sub="${x.h ? "h" : "i"}-${x.k}">${esc((x.h || x.l).replace(mixRe, "").trim())}</a>`;
      });
      groups.set(s.part, out);
    });
    $("#nav").innerHTML = [...groups].map(([g, links]) => `<h2>${esc(g)}</h2>${links}`).join("") || `<p class="empty">Tiada padanan. Cuba nama surah atau doa yang lain.</p>`;
  }
  $("#nav").onclick = e => {
    const a = e.target.closest("a");
    if (!a) return;
    e.preventDefault();
    go(+a.dataset.i, true, a.dataset.sub);
    toggle(false);
  };
  $("#q").oninput = e => renderNav(e.target.value);

  function renderSection() {
    const s = book.sections[cur];
    let h = `<header class="sec"><h1>${esc(s.title)}</h1><p lang="ar" dir="rtl">${esc(s.ar)}</p></header>`, list = false;
    s.items.forEach((it, i) => {
      if (list && it.num === undefined) { h += "</ol>"; list = false; }
      if (it.h) h += `<h2 id="h-${i}">${mix(it.h)}</h2>`;
      else if (it.note) h += `<p class="note">${mix(it.note)}</p>`;
      else if (it.list) h += `<ul class="plain">${it.list.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
      else if (it.num !== undefined) {
        if (!list) { h += `<ol class="box rows">`; list = true; }
        h += `<li id="i-${i}"><span class="no">${it.num}</span><div>${partsHtml(it, i)}</div></li>`;
      } else h += itemHtml(it, i);
    });
    $("#content").innerHTML = h + (list ? "</ol>" : "");
    const ta = $("#ed-ta");
    if (ta) { ta.style.height = Math.max(120, ta.scrollHeight + 6) + "px"; ta.focus(); }
  }

  function go(i, push = true, sub = "") {
    cur = Math.max(0, Math.min(book.sections.length - 1, i));
    active = "";
    const s = book.sections[cur];
    renderSection();
    $("#title").textContent = s.title;
    document.title = `${s.title} | Zad Al-Muridin`;
    renderNav($("#q").value);
    $("#nav [aria-current]")?.scrollIntoView({ block: "nearest" });
    const p = book.sections[cur - 1], n = book.sections[cur + 1];
    $("#pager").innerHTML =
      (p ? `<a href="#${p.id}" data-i="${cur - 1}"><small>Sebelumnya</small>${esc(p.title)}</a>` : "<span></span>") +
      (n ? `<a href="#${n.id}" data-i="${cur + 1}"><small>Seterusnya</small>${esc(n.title)}</a>` : "");
    const t = sub && document.getElementById(sub);
    t ? t.scrollIntoView() : scrollTo(0, 0);
    store.set("sec", s.id);
    if (push) history.replaceState(null, "", "#" + s.id);
  }
  $("#pager").onclick = e => { const a = e.target.closest("a"); if (a) { e.preventDefault(); go(+a.dataset.i); } };

  $("#content").onclick = e => {
    const act = e.target.closest("[data-act]");
    if (act) return editAct(act.dataset.act, act.closest(".ed").dataset.id);
    if (e.target.closest(".ed")) return;
    const c = e.target.closest(".count");
    if (c && !editMode) {
      const n = +c.dataset.n, k = c.dataset.key;
      if ((tally.c[k] || 0) >= n) { delete tally.c[k]; store.set("zad_tally", tally); }
      else if (bump(k) >= n) navigator.vibrate?.([30, 50, 30]);
      else navigator.vibrate?.(8);
      const v = tally.c[k] || 0;
      c.style.setProperty("--p", v / n);
      c.classList.toggle("done", v >= n);
      c.innerHTML = countText(v, n);
      c.setAttribute("aria-label", `Kira bacaan, ${v} daripada ${n}`);
      return;
    }
    const cp = e.target.closest(".cp");
    if (cp) {
      const it = book.sections[cur].items[+cp.dataset.copy];
      navigator.clipboard?.writeText(it.parts.map(plain).join("\n\n")).then(() => toast("Teks disalin"), () => toast("Pelayar tidak membenarkan salinan"));
      return;
    }
    const ed = e.target.closest("[data-ed]");
    if (ed) { active = ed.dataset.ed; renderSection(); }
  };
  $("#content").onkeydown = e => {
    if (e.key === "Enter" && e.target.matches("[data-ed]")) { e.preventDefault(); active = e.target.dataset.ed; renderSection(); }
  };

  addEventListener("hashchange", () => {
    const i = book?.sections.findIndex(s => "#" + s.id === location.hash);
    if (i >= 0 && i !== cur) go(i, false);
  });
  addEventListener("keydown", e => {
    if (e.key === "Escape") { toggle(false); ghModal.hidden = true; }
    if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName) || e.altKey || e.metaKey || e.ctrlKey || !book) return;
    if (e.key === "ArrowRight" && cur < book.sections.length - 1) go(cur + 1);
    if (e.key === "ArrowLeft" && cur > 0) go(cur - 1);
  });

  const start = b => {
    const draft = store.get(DRAFT_KEY, null);
    if (draft?.book?.sections) { book = draft.book; dirtyCount = draft.dirtyCount || 0; } else book = b;
    editMode = new URLSearchParams(location.search).get("edit") === "1";
    updateEditBar();
    let i = book.sections.findIndex(s => "#" + s.id === location.hash);
    if (i < 0) i = Math.max(0, book.sections.findIndex(s => s.id === store.get("sec", "")));
    go(i, false);
  };
  if (window.ZAD_BOOK) start(window.ZAD_BOOK);
  else fetch("data/book.json").then(r => r.json())
    .then(async b => {
      if (b.sections[0].items) return b;
      // An older saved copy: clear it and fetch the current text
      for (const k of await caches.keys()) await caches.delete(k);
      return fetch("data/book.json", { cache: "reload" }).then(r => r.json());
    })
    .then(start)
    .catch(() => { $("#content").innerHTML = `<p class="note">Teks tidak dapat dimuatkan. Semak sambungan internet, kemudian muat semula halaman.</p>`; });

  if ("serviceWorker" in navigator && !window.ZAD_BOOK) {
    addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();
