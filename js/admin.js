/* ============================================================
   管理员后台：GitHub 授权 / Excel 解析 / 加盐哈希 / 提交账号表
   ============================================================ */
(function () {
  "use strict";
  var C = window.PortalCommon;
  var Sheet = window.PortalSheet;
  var $ = function (s) { return document.querySelector(s); };
  var TOKEN_KEY = "course-portal-admin-gh-v1";
  var ACCOUNT_PATH = "data/accounts.js";

  var state = {
    table: JSON.parse(JSON.stringify(C.getAccountTable())),
    remoteSha: null,
    preview: [],
    dirty: false
  };

  function alertBox(id, msg, type) {
    var el = $(id);
    el.className = "alert" + (msg ? " alert-" + (type || "info") + " show" : "");
    el.textContent = msg || "";
  }

  function encodeBase64(text) {
    var bytes = new TextEncoder().encode(text);
    var bin = "";
    for (var i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  function decodeBase64(b64) {
    var bin = atob(b64.replace(/\s/g, ""));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  }

  function serializeTable(table) {
    return "/* 学员加密账号表：由管理员后台通过 Excel 模板导入生成，勿手工编辑明文密码 */\n" +
      "window.PORTAL_ACCOUNTS = " + JSON.stringify(table, null, 2) + ";\n";
  }

  function parseAccountScript(text) {
    var m = /window\.PORTAL_ACCOUNTS\s*=\s*([\s\S]*?);\s*$/.exec(text.trim());
    var obj = m ? JSON.parse(m[1]) : JSON.parse(text);
    if (!obj || !Array.isArray(obj.accounts)) throw new Error("账号表格式不正确");
    return obj;
  }

  function repoInfo() {
    return {
      owner: $("#ghOwner").value.trim(),
      repo: $("#ghRepo").value.trim(),
      branch: $("#ghBranch").value.trim() || "main",
      token: $("#ghToken").value.trim()
    };
  }

  function setStatus(text, ok) {
    var el = $("#ghStatus");
    el.textContent = text;
    el.className = "status-pill " + (ok ? "status-ok" : "status-off");
  }

  async function ghRequest(path, options) {
    var info = repoInfo();
    if (!info.owner || !info.repo) throw new Error("请填写仓库所有者与仓库名");
    if (!info.token) throw new Error("请先填写具备 Contents 读写权限的 GitHub PAT");
    var headers = {
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Authorization": "Bearer " + info.token
    };
    var opts = Object.assign({ headers: headers }, options || {});
    var url = "https://api.github.com/repos/" + encodeURIComponent(info.owner) + "/" +
      encodeURIComponent(info.repo) + path;
    var res = await fetch(url, opts);
    var data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) {
      var msg = (data && data.message) || ("HTTP " + res.status);
      if (res.status === 401) msg = "令牌无效或已过期，请重新生成 PAT";
      else if (res.status === 403) msg = "令牌权限不足或触发速率限制：" + msg;
      else if (res.status === 404) msg = "仓库或文件不存在，请检查 Owner / Repo / 分支";
      throw new Error(msg);
    }
    return data;
  }

  async function loadRemote(silent) {
    var info = repoInfo();
    if (!info.token) {
      setStatus("未连接（本地模式）", false);
      $("#connectInfo").textContent = "未填写 PAT：可本地导入并下载账号文件手动提交";
      return false;
    }
    try {
      var data = await ghRequest("/contents/" + ACCOUNT_PATH + "?ref=" + encodeURIComponent(info.branch));
      state.remoteSha = data.sha;
      state.table = parseAccountScript(decodeBase64(data.content));
      window.PORTAL_ACCOUNTS = state.table;
      state.dirty = false;
      setStatus("已连接 " + info.branch, true);
      $("#connectInfo").textContent = "远端账号数：" + state.table.accounts.length;
      if (!silent) alertBox("#connectAlert", "连接成功，已读取远端加密账号表（" + state.table.accounts.length + " 个账号）。", "success");
      renderAccounts();
      return true;
    } catch (err) {
      setStatus("连接失败", false);
      $("#connectInfo").textContent = "";
      if (!silent) alertBox("#connectAlert", err.message, "error");
      return false;
    }
  }

  async function commitTable(table, message) {
    var info = repoInfo();
    if (!info.token) {
      alertBox("#importAlert", "请先填写 GitHub PAT 并连接仓库，或点击「下载账号文件」手动替换仓库中的 " + ACCOUNT_PATH, "error");
      return false;
    }
    var body = {
      message: message || "更新学员加密账号表",
      content: encodeBase64(serializeTable(table)),
      branch: info.branch
    };
    if (state.remoteSha) body.sha = state.remoteSha;
    try {
      var res = await ghRequest("/contents/" + ACCOUNT_PATH, {
        method: "PUT",
        headers: {
          "Accept": "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Authorization": "Bearer " + info.token,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
      });
      state.remoteSha = res.content && res.content.sha;
      state.table = table;
      window.PORTAL_ACCOUNTS = table;
      state.dirty = false;
      renderAccounts();
      alertBox("#importAlert", "已提交到 GitHub（" + table.accounts.length + " 个账号）。Pages 构建约需 1 分钟，之后所有访问者生效。", "success");
      alertBox("#accountAlert", "账号表已同步到仓库。", "success");
      return true;
    } catch (err) {
      if (/sha/i.test(err.message) || /conflict/i.test(err.message)) {
        await loadRemote(true);
        alertBox("#importAlert", "仓库文件已变化，已重新读取，请再次点击提交。", "info");
      } else {
        alertBox("#importAlert", "提交失败：" + err.message, "error");
      }
      return false;
    }
  }

  /* ---------- Excel 解析与校验 ---------- */
  function findColumn(headers, pattern) {
    for (var i = 0; i < headers.length; i++) {
      if (pattern.test(String(headers[i] || "").replace(/^\uFEFF/, "").trim())) return i;
    }
    return -1;
  }

  function normalizeRole(raw) {
    var v = String(raw || "").trim().toLowerCase();
    if (!v || v === "student" || v === "学生" || v === "学员") return "student";
    if (v === "admin" || v === "管理员" || v === "教师" || v === "teacher") return "admin";
    return null;
  }

  function isExampleRow(u, note) {
    return /^示例|^example_/i.test(u) || /示例行/.test(note || "");
  }

  function parseRows(rows) {
    if (!rows.length) throw new Error("表格为空");
    var headers = rows[0];
    var col = {
      u: findColumn(headers, /用户名|账号|学号|username|^user$/i),
      p: findColumn(headers, /密码|password|^pwd$/i),
      n: findColumn(headers, /姓名|名字|^name$/i),
      c: findColumn(headers, /班级|年级|^class$/i),
      r: findColumn(headers, /角色|^role$/i),
      note: findColumn(headers, /备注|说明|^note$/i)
    };
    if (col.u < 0 || col.p < 0) {
      throw new Error("表头缺少必需列「用户名」或「密码」，请先下载 Excel 模板并按模板填写");
    }
    var get = function (row, idx) { return idx >= 0 ? String(row[idx] == null ? "" : row[idx]).trim() : ""; };
    var existing = {};
    state.table.accounts.forEach(function (a) { existing[String(a.u).toLowerCase()] = true; });

    var seen = {}, preview = [], valid = 0, invalid = 0, skipped = 0, updated = 0, created = 0;
    for (var i = 1; i < rows.length; i++) {
      var row = rows[i];
      var u = get(row, col.u), p = get(row, col.p), n = get(row, col.n);
      var c = get(row, col.c), rRaw = get(row, col.r), note = get(row, col.note);
      if (!u && !p && !n && !c && !rRaw) continue;
      if (isExampleRow(u, note)) { skipped++; continue; }
      var err = "";
      if (!u) err = "用户名不能为空";
      else if (!/^\S{2,40}$/.test(u)) err = "用户名需为 2–40 位且不含空白字符";
      else if (seen[u.toLowerCase()]) err = "表格内用户名重复";
      else if (!p) err = "密码不能为空";
      else if (p.length < 6) err = "密码至少 6 位";

      var role = null;
      if (!err) {
        role = normalizeRole(rRaw);
        if (!role) err = "角色仅支持 admin / student（或管理员 / 学生）";
      }
      if (!err) {
        seen[u.toLowerCase()] = true;
        valid++;
        if (existing[u.toLowerCase()]) updated++; else created++;
      } else invalid++;
      preview.push({
        line: i + 1, u: u, p: p, n: n, c: c,
        r: role || rRaw || "student", note: note, err: err
      });
    }
    return { preview: preview, valid: valid, invalid: invalid, skipped: skipped, updated: updated, created: created };
  }

  function buildTable(rows, mode) {
    var table = JSON.parse(JSON.stringify(state.table));
    if (!table.appSalt) table.appSalt = C.randomHex(16);
    var now = new Date().toISOString();
    table.updatedAt = now;

    var validRows = rows.filter(function (r) { return !r.err; });
    if (mode === "replace") {
      table.accounts = [];
    }
    validRows.forEach(function (r) {
      var salt = C.randomHex(16);
      var item = {
        u: r.u,
        s: salt,
        h: C.sha256Hex(table.appSalt + "|" + r.u + "|" + salt + "|" + r.p),
        n: r.n || r.u,
        c: r.c || "",
        r: r.r,
        t: now
      };
      var idx = -1;
      for (var i = 0; i < table.accounts.length; i++) {
        if (String(table.accounts[i].u).toLowerCase() === r.u.toLowerCase()) { idx = i; break; }
      }
      if (idx >= 0) table.accounts[idx] = item;
      else table.accounts.push(item);
    });
    return table;
  }

  function renderPreview(result) {
    state.preview = result.preview;
    $("#previewWrap").style.display = "block";
    $("#previewStats").innerHTML =
      '<span><b>' + result.valid + '</b>条有效</span>' +
      '<span><b>' + result.created + '</b>新增 / <b>' + result.updated + '</b>更新</span>' +
      '<span><b>' + result.invalid + '</b>条错误</span>' +
      '<span><b>' + result.skipped + '</b>行示例已跳过</span>';
    $("#previewBody").innerHTML = result.preview.map(function (r) {
      var status = r.err
        ? '<span style="color:var(--danger);font-weight:650">' + C.escapeHtml(r.err) + '</span>'
        : '<span style="color:var(--success);font-weight:650">✓ 可导入</span>';
      return '<tr class="' + (r.err ? "row-bad" : "") + '">' +
        '<td>' + r.line + '</td>' +
        '<td><code>' + C.escapeHtml(r.u) + '</code></td>' +
        '<td>' + (r.p ? "••••••" : "—") + '</td>' +
        '<td>' + C.escapeHtml(r.n) + '</td>' +
        '<td>' + C.escapeHtml(r.c) + '</td>' +
        '<td><span class="role-badge ' + (r.r === "admin" ? "role-admin" : "role-student") + '">' + C.escapeHtml(r.r) + '</span></td>' +
        '<td>' + status + '</td></tr>';
    }).join("");
    updateCommitButton();
  }

  function updateCommitButton() {
    var ignore = $("#skipInvalid").checked;
    var hasErr = state.preview.some(function (r) { return r.err; });
    var hasValid = state.preview.some(function (r) { return !r.err; });
    $("#commitBtn").disabled = !hasValid || (hasErr && !ignore);
    if (hasErr && !ignore) {
      alertBox("#importAlert", "存在 " + state.preview.filter(function (r) { return r.err; }).length + " 条错误行，请修正 Excel 后重新上传，或勾选「忽略错误行」。", "error");
    } else if (hasValid) {
      alertBox("#importAlert", "解析完成，确认无误后点击「提交账号表到 GitHub」。", "success");
    }
  }

  function downloadFile(name, text, mime) {
    var blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function renderAccounts() {
    var q = ($("#searchInput").value || "").trim().toLowerCase();
    var list = state.table.accounts.filter(function (a) {
      return !q || [a.u, a.n, a.c, a.r].some(function (v) {
        return String(v || "").toLowerCase().indexOf(q) >= 0;
      });
    });
    $("#accountMeta").textContent = "共 " + state.table.accounts.length + " 个账号 · 更新于 " +
      C.fmtTime(state.table.updatedAt) + (state.dirty ? " · 有未提交变更" : "");
    $("#commitCurrentBtn").style.display = state.dirty ? "inline-flex" : "none";
    if (!list.length) {
      $("#accountBody").innerHTML = '<tr><td colspan="6" class="empty-state">' +
        (state.table.accounts.length ? "没有匹配的账号" : "暂无账号，请通过上方 Excel 模板导入") + '</td></tr>';
      return;
    }
    $("#accountBody").innerHTML = list.map(function (a) {
      return '<tr>' +
        '<td><code>' + C.escapeHtml(a.u) + '</code></td>' +
        '<td>' + C.escapeHtml(a.n || "—") + '</td>' +
        '<td>' + C.escapeHtml(a.c || "—") + '</td>' +
        '<td><span class="role-badge ' + (a.r === "admin" ? "role-admin" : "role-student") + '">' + C.escapeHtml(a.r || "student") + '</span></td>' +
        '<td>' + C.fmtTime(a.t) + '</td>' +
        '<td><button type="button" class="btn btn-outline btn-sm del-account" data-u="' + C.escapeHtml(a.u) + '"><svg class="i-xs"><use href="#i-trash"/></svg>删除</button></td>' +
        '</tr>';
    }).join("");
  }

  /* ---------- 事件绑定 ---------- */
  function restoreConfig() {
    try {
      var saved = JSON.parse(localStorage.getItem(TOKEN_KEY) || "{}");
      if (saved.owner) $("#ghOwner").value = saved.owner;
      if (saved.repo) $("#ghRepo").value = saved.repo;
      if (saved.branch) $("#ghBranch").value = saved.branch;
      if (saved.token) $("#ghToken").value = saved.token;
    } catch (e) {}
  }

  function saveConfig() {
    var info = repoInfo();
    try {
      localStorage.setItem(TOKEN_KEY, JSON.stringify(info));
    } catch (e) {}
  }

  $("#connectBtn").addEventListener("click", function () {
    saveConfig();
    loadRemote(false);
  });
  $("#reloadBtn").addEventListener("click", function () {
    saveConfig();
    loadRemote(false);
  });
  $("#ghToken").addEventListener("change", saveConfig);

  var dz = $("#dropzone");
  var fileInput = $("#fileInput");

  async function handleFile(file) {
    if (!file) return;
    alertBox("#importAlert", "正在解析 " + file.name + " …", "info");
    $("#fileLabel").textContent = "已选择：" + file.name;
    try {
      var rows = await Sheet.parseFile(file);
      var result = parseRows(rows);
      renderPreview(result);
    } catch (err) {
      $("#previewWrap").style.display = "none";
      alertBox("#importAlert", "解析失败：" + err.message, "error");
    }
  }

  fileInput.addEventListener("change", function () { handleFile(this.files[0]); });
  dz.addEventListener("dragover", function (e) { e.preventDefault(); dz.classList.add("dragover"); });
  dz.addEventListener("dragleave", function () { dz.classList.remove("dragover"); });
  dz.addEventListener("drop", function (e) {
    e.preventDefault(); dz.classList.remove("dragover");
    handleFile(e.dataTransfer.files[0]);
  });

  $("#skipInvalid").addEventListener("change", updateCommitButton);

  $("#commitBtn").addEventListener("click", function () {
    var mode = $("#importMode").value;
    var table = buildTable(state.preview, mode);
    commitTable(table, "导入学员账号（" + table.accounts.length + " 个，" + (mode === "replace" ? "全量替换" : "增量合并") + "）");
  });

  $("#downloadBtn").addEventListener("click", function () {
    var mode = $("#importMode").value;
    var table = buildTable(state.preview, mode);
    downloadFile("accounts.js", serializeTable(table), "application/javascript;charset=utf-8");
    alertBox("#importAlert", "已下载 accounts.js，请手动替换仓库中的同名文件并提交。", "info");
  });

  $("#accountBody").addEventListener("click", function (e) {
    var btn = e.target.closest(".del-account");
    if (!btn) return;
    var u = btn.getAttribute("data-u");
    if (!window.confirm("确认删除账号「" + u + "」？删除后需点击「提交当前变更」才会同步到仓库。")) return;
    state.table.accounts = state.table.accounts.filter(function (a) { return a.u !== u; });
    state.table.updatedAt = new Date().toISOString();
    state.dirty = true;
    renderAccounts();
    alertBox("#accountAlert", "已移除「" + u + "」，请点击「提交当前变更」同步到 GitHub。", "info");
  });

  $("#commitCurrentBtn").addEventListener("click", function () {
    commitTable(state.table, "更新学员账号表（" + state.table.accounts.length + " 个）");
  });

  $("#searchInput").addEventListener("input", renderAccounts);

  $("#exportCsvBtn").addEventListener("click", function () {
    var lines = [["用户名", "姓名", "班级", "角色", "更新时间"]];
    state.table.accounts.forEach(function (a) {
      lines.push([a.u, a.n || "", a.c || "", a.r || "student", a.t || ""]);
    });
    var csv = "\uFEFF" + lines.map(function (r) {
      return r.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(",");
    }).join("\r\n");
    downloadFile("学员账号列表.csv", csv, "text/csv;charset=utf-8");
  });

  $("#themeToggle").addEventListener("click", C.toggleTheme);
  C.initTheme();
  var header = $("#siteHeader");
  window.addEventListener("scroll", function () {
    header.classList.toggle("scrolled", window.scrollY > 10);
  }, { passive: true });

  restoreConfig();
  renderAccounts();
  if ($("#ghToken").value.trim()) loadRemote(true);
})();
