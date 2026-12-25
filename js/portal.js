/* 课程门户首页交互：登录态、课程卡渲染与跳转 */
(function () {
  "use strict";
  var C = window.PortalCommon;
  var courses = window.PORTAL_COURSES || [];

  var $ = function (s) { return document.querySelector(s); };
  var grid = $("#courseGrid");
  var form = $("#loginForm");
  var alertBox = $("#loginAlert");
  var userPanel = $("#userPanel");
  var navUser = $("#navUser");

  function showAlert(msg, type) {
    alertBox.className = "alert alert-" + (type || "error") + " show";
    alertBox.textContent = msg;
  }
  function hideAlert() {
    alertBox.className = "alert";
    alertBox.textContent = "";
  }

  function renderCourses() {
    grid.innerHTML = courses.map(function (c) {
      var stats = c.stats.map(function (s) {
        return '<div><b>' + C.escapeHtml(s.num) + '</b><small>' + C.escapeHtml(s.label) + '</small></div>';
      }).join("");
      var tags = c.tags.map(function (t) { return "<span>" + C.escapeHtml(t) + "</span>"; }).join("");
      return '' +
        '<article class="course-card reveal ' + C.escapeHtml(c.tone) + '">' +
          '<div class="course-top">' +
            '<div class="course-icon"><svg><use href="#i-' + C.escapeHtml(c.icon) + '"/></svg></div>' +
            '<span class="course-order">COURSE ' + C.escapeHtml(c.order) + '</span>' +
          '</div>' +
          '<span class="course-tag">' + C.escapeHtml(c.tag) + '</span>' +
          '<h3>' + C.escapeHtml(c.title) + '</h3>' +
          '<p class="course-sub">' + C.escapeHtml(c.subtitle) + '</p>' +
          '<p class="course-desc">' + C.escapeHtml(c.desc) + '</p>' +
          '<div class="course-stats">' + stats + '</div>' +
          '<div class="course-tags">' + tags + '</div>' +
          '<div class="course-cta">' +
            '<button type="button" class="btn btn-outline course-enter" data-id="' + C.escapeHtml(c.id) + '">' +
              '<svg class="i-sm"><use href="#i-lock"/></svg><span>登录后进入</span>' +
            '</button>' +
            '<span class="lock-hint"><svg><use href="#i-lock"/></svg>需登录</span>' +
          '</div>' +
        '</article>';
    }).join("");
    grid.addEventListener("click", function (e) {
      var btn = e.target.closest(".course-enter");
      if (!btn) return;
      var course = courses.filter(function (c) { return c.id === btn.getAttribute("data-id"); })[0];
      if (!course) return;
      if (!C.getSession()) {
        showAlert("请先登录账号，再进入课程站点。", "info");
        $("#loginCard").scrollIntoView({ behavior: "smooth", block: "center" });
        setTimeout(function () { $("#username").focus(); }, 350);
        return;
      }
      window.open(course.url, "_blank", "noopener");
    });
  }

  function refreshAuth() {
    var session = C.getSession();
    if (session) {
      form.classList.add("hide");
      userPanel.classList.add("show");
      $("#loginTitle").textContent = "欢迎回来";
      $("#loginSubtitle").textContent = "已登录，选择下方课程开始学习";
      $("#uName").textContent = session.n || session.u;
      $("#uUser").textContent = session.u;
      $("#uClass").textContent = session.c || "—";
      $("#uTime").textContent = C.fmtTime(session.loginAt);
      $("#userAvatar").textContent = (session.n || session.u || "学").charAt(0);
      navUser.style.display = "inline-flex";
      navUser.className = "status-pill status-ok";
      navUser.textContent = (session.n || session.u) + " · 已登录";

      grid.querySelectorAll(".course-enter").forEach(function (btn) {
        btn.className = "btn btn-primary course-enter";
        btn.innerHTML = '<svg class="i-sm"><use href="#i-external"/></svg><span>进入课程</span>';
      });
      grid.querySelectorAll(".lock-hint").forEach(function (el) {
        el.innerHTML = '<svg><use href="#i-unlock"/></svg>已解锁';
      });
    } else {
      form.classList.remove("hide");
      userPanel.classList.remove("show");
      $("#loginTitle").textContent = "账号登录";
      $("#loginSubtitle").textContent = "请输入管理员发放的用户名与密码";
      navUser.style.display = "none";

      grid.querySelectorAll(".course-enter").forEach(function (btn) {
        btn.className = "btn btn-outline course-enter";
        btn.innerHTML = '<svg class="i-sm"><use href="#i-lock"/></svg><span>登录后进入</span>';
      });
      grid.querySelectorAll(".lock-hint").forEach(function (el) {
        el.innerHTML = '<svg><use href="#i-lock"/></svg>需登录';
      });
    }
  }

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    hideAlert();
    var u = $("#username").value, p = $("#password").value;
    var res = C.verify(u, p);
    if (!res.ok) {
      /* 首次失败时绕过 CDN 缓存重新拉取最新账号表再校验一次 */
      await C.refreshAccounts();
      $("#accUpdated").textContent = C.fmtTime(C.getAccountTable().updatedAt);
      res = C.verify(u, p);
    }
    if (!res.ok) {
      showAlert(res.message, "error");
      $("#password").focus();
      return;
    }
    C.setSession(res.user);
    $("#password").value = "";
    refreshAuth();
    showAlert("登录成功，三门课程已解锁。", "success");
  });

  $("#showPwd").addEventListener("change", function () {
    $("#password").type = this.checked ? "text" : "password";
  });

  $("#logoutBtn").addEventListener("click", function () {
    C.clearSession();
    refreshAuth();
    hideAlert();
    $("#username").focus();
  });

  $("#themeToggle").addEventListener("click", C.toggleTheme);
  C.initTheme();

  var header = $("#siteHeader");
  window.addEventListener("scroll", function () {
    header.classList.toggle("scrolled", window.scrollY > 10);
  }, { passive: true });

  $("#accUpdated").textContent = C.fmtTime(C.getAccountTable().updatedAt);
  C.refreshAccounts().then(function () {
    $("#accUpdated").textContent = C.fmtTime(C.getAccountTable().updatedAt);
  });

  renderCourses();
  refreshAuth();

  /* 轻量入场动效：默认内容可见，仅在支持 IntersectionObserver 时启用 */
  if ("IntersectionObserver" in window) {
    var nodes = document.querySelectorAll(".reveal");
    nodes.forEach(function (n) { n.classList.add("js-reveal"); });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { threshold: .12 });
    nodes.forEach(function (n) { io.observe(n); });
  }
})();
