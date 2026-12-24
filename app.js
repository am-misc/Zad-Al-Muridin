(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const root = document.documentElement;
  const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };

  let book, cur = 0, io;

  // Toast helper
  const toastEl = document.createElement("div");
  toastEl.className = "toast";
  document.body.appendChild(toastEl);
  let toastT;
  const toast = msg => {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastT);
    toastT = setTimeout(() => toastEl.classList.remove("show"), 1600);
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
    if (b.t === "h2") {
      return `<h3 class="h2 rv" id="sub-${idx}">${esc(b.x)}</h3>`;
    }
    if (b.t === "m") {
      const rep = extractRepeat(b.x);
      const pill = rep ? `<span class="rep">${rep}</span>` : "";
      return `<p class="m rv">${b.n ? esc(b.n) + ". " : ""}${esc(b.x)}${pill}</p>`;
    }
    if (b.t === "q" || b.t === "a") {
      const num = b.n ? `<span class="num">${esc(b.n)}</span>` : "";
      const body = b.t === "q" ? formatQuran(b.x) : formatArabic(b.x);
      const mm = b.m ? `<span class="mm">${esc(b.m)}</span>` : "";
      return `<div class="blk ${b.t} rv" lang="ar" dir="rtl" data-copy="${esc(b.x)}">${num}${body}${mm}<button class="cp" type="button" aria-label="Salin teks" title="Salin">${copyIcon}</button></div>`;
    }
    return "";
  }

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
    const i = +a.dataset.i;
    const sub = a.dataset.sub;
    go(i, true, sub);
    toggle(false);
  };

  $("#q").addEventListener("input", e => renderNav(e.target.value));

  function go(i, push = true, subId = "") {
    cur = Math.max(0, Math.min(book.sections.length - 1, i));
    const s = book.sections[cur];
    const c = $("#content");
    c.classList.remove("fade");
    void c.offsetWidth;
    c.classList.add("fade");

    const pgLabel = s.pages ? (s.pages[0] === s.pages[1] ? `m.s. ${s.pages[0]}` : `m.s. ${s.pages[0]}–${s.pages[1]}`) : "";
    c.innerHTML =
      `<div class="sec-h rv in">` +
      `<div class="kick"><span>${String(cur + 1).padStart(2, "0")} / ${String(book.sections.length).padStart(2, "0")}</span>${pgLabel ? `<span class="pg">· ${pgLabel}</span>` : ""}</div>` +
      `<h2>${esc(s.title)}</h2>` +
      (s.arTitle ? `<p class="ar-title" lang="ar" dir="rtl">${esc(s.arTitle)}</p>` : "") +
      `</div>` +
      s.blocks.map((b, bi) => blockHtml(b, bi)).join("");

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
    observe();
  }

  $("#pager").onclick = e => {
    const a = e.target.closest("a");
    if (a) { e.preventDefault(); go(+a.dataset.i); }
  };

  // Delegated copy handler
  $("#content").onclick = e => {
    const btn = e.target.closest(".cp");
    if (!btn) return;
    const text = btn.closest(".blk")?.dataset.copy || "";
    if (!text) return;
    navigator.clipboard?.writeText(text).then(() => toast("Teks disalin")).catch(() => toast("Gagal menyalin"));
  };

  function observe() {
    io?.disconnect();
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
    if (document.activeElement?.id === "q") return;
    if (e.key === "ArrowRight") go(cur + 1);
    if (e.key === "ArrowLeft") go(cur - 1);
  });

  fetch("data/book.json")
    .then(r => r.json())
    .then(b => {
      book = b;
      let i = b.sections.findIndex(s => "#" + s.id === location.hash);
      if (i < 0) i = Math.max(0, b.sections.findIndex(s => s.id === store.get("sec", "")));
      go(i, false);
    });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();
