/* ============================================================
   课程门户公共逻辑：SHA-256 / 账号校验 / 登录态 / 主题 / 工具
   零依赖，file:// 与 GitHub Pages 均可运行
   ============================================================ */
(function (global) {
  "use strict";

  var SESSION_KEY = "course-portal-session-v1";
  var THEME_KEY = "course-portal-theme";

  /* ---------- 纯 JS SHA-256（不依赖 crypto.subtle，兼容 file://） ---------- */
  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  function rotr(x, n) {
    return (x >>> n) | (x << (32 - n));
  }

  function sha256Hex(str) {
    var bytes = new TextEncoder().encode(str);
    var H = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];
    var bitLen = bytes.length * 8;
    var padLen = ((bytes.length + 9 + 63) & ~63) - bytes.length;
    var padded = new Uint8Array(bytes.length + padLen);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    var dv = new DataView(padded.buffer);
    dv.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000), false);
    dv.setUint32(padded.length - 4, bitLen >>> 0, false);

    for (var off = 0; off < padded.length; off += 64) {
      var w = new Uint32Array(64);
      for (var i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (i = 16; i < 64; i++) {
        var x = w[i - 15], y = w[i - 2];
        var s0 = rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
        var s1 = rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3];
      var e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map(function (n) {
      return (n >>> 0).toString(16).padStart(8, "0");
    }).join("");
  }

  function randomHex(bytes) {
    var arr = new Uint8Array(bytes);
    if (global.crypto && global.crypto.getRandomValues) {
      global.crypto.getRandomValues(arr);
    } else {
      for (var i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(arr, function (n) { return n.toString(16).padStart(2, "0"); }).join("");
  }

  function hashCredential(appSalt, account, password) {
    return sha256Hex(
      appSalt + "|" + account.u + "|" + account.s + "|" + password
    );
  }

  function constantTimeEqual(a, b) {
    if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  /* ---------- 账号表与登录态 ---------- */
  function getAccountTable() {
    return global.PORTAL_ACCOUNTS || { version: 1, appSalt: "", updatedAt: "", accounts: [] };
  }

  /* GitHub Pages 对静态文件有 10 分钟缓存，登录前主动拉取最新账号表 */
  function refreshAccounts() {
    return new Promise(function (resolve) {
      if (!/^https?:/.test(global.location.protocol)) return resolve(false);
      fetch("data/accounts.js?t=" + Date.now(), { cache: "no-store" })
        .then(function (r) { return r.ok ? r.text() : null; })
        .then(function (text) {
          if (!text) return resolve(false);
          var m = /window\.PORTAL_ACCOUNTS\s*=\s*([\s\S]*?);\s*$/.exec(text.trim());
          if (!m) return resolve(false);
          global.PORTAL_ACCOUNTS = JSON.parse(m[1]);
          resolve(true);
        })
        .catch(function () { resolve(false); });
    });
  }

  function verify(username, password) {
    var table = getAccountTable();
    var u = String(username || "").trim();
    var p = String(password || "");
    if (!u || !p) return { ok: false, message: "请输入用户名和密码" };
    var norm = u.toLowerCase();
    var found = null;
    (table.accounts || []).forEach(function (a) {
      if (String(a.u || "").toLowerCase() === norm) found = a;
    });
    if (!found) return { ok: false, message: "用户名或密码不正确" };
    var expected = hashCredential(table.appSalt, found, p);
    if (!constantTimeEqual(expected, found.h)) {
      return { ok: false, message: "用户名或密码不正确" };
    }
    return {
      ok: true,
      user: { u: found.u, n: found.n || found.u, c: found.c || "", r: found.r || "student" }
    };
  }

  function getSession() {
    try {
      var raw = global.localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function setSession(user) {
    var data = {
      u: user.u, n: user.n, c: user.c, r: user.r,
      loginAt: new Date().toISOString()
    };
    try { global.localStorage.setItem(SESSION_KEY, JSON.stringify(data)); } catch (e) {}
    return data;
  }

  function clearSession() {
    try { global.localStorage.removeItem(SESSION_KEY); } catch (e) {}
  }

  /* ---------- 主题 ---------- */
  function initTheme() {
    var saved = null;
    try { saved = global.localStorage.getItem(THEME_KEY); } catch (e) {}
    var theme = saved === "dark" || saved === "light" ? saved : "light";
    document.documentElement.setAttribute("data-theme", theme);
    return theme;
  }

  function toggleTheme() {
    var cur = document.documentElement.getAttribute("data-theme") || "light";
    var next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { global.localStorage.setItem(THEME_KEY, next); } catch (e) {}
    return next;
  }

  /* ---------- 工具 ---------- */
  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function fmtTime(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0") + " " + String(d.getHours()).padStart(2, "0") + ":" +
      String(d.getMinutes()).padStart(2, "0");
  }

  global.PortalCommon = {
    sha256Hex: sha256Hex,
    randomHex: randomHex,
    hashCredential: hashCredential,
    getAccountTable: getAccountTable,
    refreshAccounts: refreshAccounts,
    verify: verify,
    getSession: getSession,
    setSession: setSession,
    clearSession: clearSession,
    initTheme: initTheme,
    toggleTheme: toggleTheme,
    escapeHtml: escapeHtml,
    fmtTime: fmtTime
  };
})(window);
