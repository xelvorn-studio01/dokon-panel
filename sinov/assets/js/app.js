// ============================================================
//  DO'KON PANELI - umumiy karkas (Telegram Mini App)
//  Bo'limlar pages/ papkasida, har biri alohida fayl.
//  Qaysi bo'lim ochilishi URL'dagi ?bolim=... dan olinadi:
//    .../dokon-panel/?bolim=skaner  -> darhol skaner
//    .../dokon-panel/               -> bosh sahifa (bo'limlar ro'yxati)
//  Eslatma: #... (hash) ishlatilmaydi - Telegram unga o'z ma'lumotini yozadi.
// ============================================================
(function () {
  var VERSION = "14.2-s20"; // v17: 🎨 Dizayn A/B/C. Fayllar o'zgarganda oshiring (eski kesh ishlatilmasligi uchun)

  // ===== BO'LIMLAR RO'YXATI =====
  // Yangi bo'lim qo'shish: pages/nom.js yarating va shu yerga bir qator yozing.
  var PAGES = {
    skaner: { title: "Skaner", icon: "📷", file: "pages/skaner.js" },
    savat:  { title: "Sotuv",  icon: "🛒", file: "pages/savat.js" },  // botdagi 🛒 Sotuv tugmasi yoki v14: panel ichidan (API)
    panel:  { title: "Panel",  icon: "🏪", file: "pages/panel.js" },  // v11: botdagi 🏪 Panel (inline tugma) orqali
    import: { title: "Excel yuklash", icon: "📊", file: "pages/import.js" }, // v12: panel ichidan ochiladi
    qoldiq: { title: "Qoldiq",  icon: "📦", file: "pages/tovar.js" },   // v13: panel ichidan (qoldiq + narx bitta faylda)
    narx:   { title: "Narx",    icon: "✏️", file: "pages/tovar.js" },   // v13
    hisobot: { title: "Hisobot", icon: "🧾", file: "pages/hisobot.js" }, // v13
    qidiruv: { title: "Qidiruv", icon: "🔍", file: "pages/qidiruv.js" }, // v14: panel ichidan (xodim ham)
    kassa:   { title: "Kassa",   icon: "💰", file: "pages/kassa.js" },   // v15: panel ichidan (xodim ham)
    mahsulot: { title: "Mahsulot qo'shish", icon: "➕", file: "pages/mahsulot.js" }, // v15: panel ichidan (admin)
    muddat:   { title: "Muddatlar", icon: "⏰", file: "pages/muddat.js" },      // v16: panel ichidan (xodim ham)
    statistika: { title: "Statistika", icon: "📊", file: "pages/statistika.js" }, // v16: (admin)
    xodimlar: { title: "Xodimlar", icon: "👥", file: "pages/xodimlar.js" },     // v16: (admin)
    sozlama:  { title: "Sozlamalar", icon: "⚙️", file: "pages/sozlama.js" }     // v16: (admin)
  };

  var tg = window.Telegram ? window.Telegram.WebApp : null;

  // ===== v18: ⚡ API KESHI =====
  // O'qish amallari (ro'yxatlar) shuncha ms eslab qolinadi. Bo'lim ochilganda eslab qolingani DARHOL beriladi
  // va shu zahoti fonda yangisi so'raladi (keyingi ochilish uchun). Har qanday yozish (sotuv, kassa, narx...)
  // muvaffaqiyatli bo'lsa - hamma eslab qolinganlar o'chiriladi, keyingi ochilish yangi ma'lumot oladi.
  var CACHE_MS = { narxlar: 300000, kassa: 60000, muddat: 60000, tovarlar: 60000, sozlama: 60000,
    xodimlar: 60000, xodim: 60000, hisobot: 60000, statistika: 60000 };
  // Hech narsa yozmaydigan, lekin eslab qolinmaydigan amallar (qidiruvlar)
  var LOOKUP = { men: 1, qidiruv: 1, kartochka: 1, muddat_qidir: 1, mahsulot_tekshir: 1, imp_reja: 1 };
  var memo = {};
  var warmed = false;

  function cachedApi(action, extra) {
    var ttl = CACHE_MS[action];
    if (!ttl) {
      var p = App.rawApi(action, extra);
      if (!LOOKUP[action]) p.then(function (r) { if (r && r.ok) memo = {}; }); // yozish bo'ldi - kesh eskirdi
      return p;
    }
    var key = action + "|" + JSON.stringify(extra || {});
    function fetchNew() {
      var ent = { t: Date.now(), done: false };
      memo[key] = ent;
      ent.p = App.rawApi(action, extra).then(function (r) {
        ent.done = true;
        if (!(r && r.ok) && memo[key] === ent) delete memo[key]; // xatoni eslab qolmaymiz
        return r;
      });
      return ent.p;
    }
    var e = memo[key];
    if (e && Date.now() - e.t < ttl) {
      if (e.done) fetchNew(); // eskisini beramiz, fonda yangisini olamiz
      return e.p;
    }
    return fetchNew();
  }
  var root = document.getElementById("app");
  var loaded = {};   // yuklangan skriptlar
  var current = null; // { name, page }
  var startPage = null;

  var App = window.App = {
    version: VERSION,
    tg: tg,
    // Telegram ichida ochilganmi (oddiy brauzerda platform = "unknown")
    inTelegram: !!(tg && tg.platform && tg.platform !== "unknown"),
    pages: {},

    // Bo'lim fayli o'zini shu bilan ro'yxatdan o'tkazadi:
    // App.register("nom", { render: function (el, params) {...}, destroy: function () {...} })
    register: function (name, page) { App.pages[name] = page; },

    // Tashqi kutubxona yoki bo'lim faylini bir marta yuklaydi
    loadScript: function (src) {
      if (loaded[src]) return loaded[src];
      loaded[src] = new Promise(function (resolve, reject) {
        var s = document.createElement("script");
        s.src = src;
        s.onload = resolve;
        s.onerror = function () { delete loaded[src]; reject(new Error("yuklanmadi: " + src)); };
        document.head.appendChild(s);
      });
      return loaded[src];
    },

    haptic: function (type) {
      try { tg.HapticFeedback.notificationOccurred(type || "success"); } catch (e) {}
    },

    // Botga ma'lumot yuboradi va oynani yopadi.
    // Format: {"a": "amal", ...}  masalan {"a":"scan","code":"4601234567890"}
    // DIQQAT: faqat botdagi pastki menyu tugmasi (KeyboardButton) orqali ochilganda ishlaydi.
    sendToBot: function (obj) {
      if (!App.inTelegram) return false;
      tg.sendData(JSON.stringify(obj));
      return true;
    },

    // v11: bot API'siga so'rov (doPost ?api=panel). Har so'rovda Telegram imzolagan initData ketadi -
    // bot kimligingizni shundan biladi. Manzil faqat script.google.com bo'lishi mumkin.
    // v18: ⚡ bo'limlar tez ochilishi uchun o'qish so'rovlari qisqa vaqt eslab qolinadi (pastda: cachedApi).
    api: function (action, extra) { return cachedApi(action, extra); },

    // v18: bo'lim fayllari va ma'lumotlarini oldindan (fonda) yuklab qo'yadi - panel ochilgandan keyin
    warm: function (admin) {
      if (warmed) return;
      warmed = true;
      Object.keys(PAGES).forEach(function (k) {
        if (k === "panel" || k === "skaner") return;
        App.loadScript(PAGES[k].file + "?v=" + VERSION).catch(function () {});
      });
      var list = ["narxlar", "kassa", "muddat"];
      if (admin) list.push("tovarlar");
      list.forEach(function (a) { App.api(a); });
    },

    rawApi: function (action, extra) {
      var q = new URLSearchParams(location.search);
      var url = q.get("api") || "", dokon = q.get("dokon") || "";
      if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url) || !dokon)
        return Promise.resolve({ ok: false, err: "manzil" });
      var body = { a: action, dokon: dokon, init: tg ? tg.initData : "" };
      if (extra) Object.keys(extra).forEach(function (k) { body[k] = extra[k]; });
      // Content-Type yozilmaydi (text/plain) - shunda brauzer CORS oldindan so'rovini yubormaydi
      return fetch(url + "?api=panel", { method: "POST", body: JSON.stringify(body) })
        .then(function (r) { return r.json(); })
        .catch(function () { return { ok: false, err: "tarmoq" }; });
    },

    esc: function (s) {
      return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    },

    // Bo'limni ochadi
    open: function (name, params) {
      if (current && current.page.destroy) { try { current.page.destroy(); } catch (e) {} }
      current = null;
      if (!name || !PAGES[name]) { renderHome(); return; }
      root.innerHTML = '<p class="muted">Yuklanyapti...</p>';
      App.loadScript(PAGES[name].file + "?v=" + VERSION).then(function () {
        var page = App.pages[name];
        if (!page) throw new Error("bo'lim topilmadi: " + name);
        current = { name: name, page: page };
        root.innerHTML = "";
        page.render(root, params || {});
        updateBack();
      }).catch(function (e) {
        root.innerHTML = '<p class="err">Bo\'limni ochib bo\'lmadi: ' + App.esc(e.message) +
          '</p><p class="muted">Internetni tekshirib, qayta oching.</p>';
      });
    }
  };

  // Bosh sahifa - barcha bo'limlar tugmalari
  function renderHome() {
    var html = '<h1>🏪 Do\'kon paneli</h1><div class="menu">';
    Object.keys(PAGES).forEach(function (k) {
      html += '<a href="#" data-page="' + k + '"><span class="ico">' + PAGES[k].icon + "</span>" + App.esc(PAGES[k].title) + "</a>";
    });
    root.innerHTML = html + "</div>";
    root.querySelectorAll("[data-page]").forEach(function (a) {
      a.addEventListener("click", function (e) { e.preventDefault(); App.open(a.getAttribute("data-page")); });
    });
    updateBack();
  }

  // Telegram'ning "Orqaga" tugmasi: bosh sahifadan ochilgan bo'limda ko'rinadi
  function updateBack() {
    if (!tg || !tg.BackButton) return;
    if (current && startPage !== current.name) tg.BackButton.show(); else tg.BackButton.hide();
  }

  if (tg) {
    tg.ready();
    tg.expand();
    // v12: panel ichidan ochilgan bo'limdan "Orqaga" - panelga (boshlang'ich bo'limga) qaytadi
    if (tg.BackButton) tg.BackButton.onClick(function () {
      App.open(startPage && PAGES[startPage] && current && current.name !== startPage ? startPage : null);
    });
  }

  var params = new URLSearchParams(location.search);
  startPage = params.get("bolim");
  App.open(startPage, params);
})();
