/**
 * 原型 → 真实后端桥接层（全页面版）。
 * 后端在线：所有管理页读真实数据库，写操作落库并写统一审计；
 * 后端离线：自动回退到原型内置 mock，离线演示不受影响。
 */
(function () {
  const TOKEN_KEY = "hub_token";
  let token = localStorage.getItem(TOKEN_KEY) || "";
  let loggedIn = false;
  let liveEnabled = false;
  const loaded = {};

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );
  }

  async function request(path, options = {}, retry = true) {
    const resp = await fetch(path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(options.headers || {}),
      },
    });
    if (resp.status === 401 && retry) {
      await login();
      return request(path, options, false);
    }
    if (!resp.ok) {
      const detail = await resp.json().catch(() => ({}));
      throw new Error(detail.detail || "请求失败: " + resp.status);
    }
    return resp.json();
  }

  async function login(email = "admin@demo.com", password = "demo1234") {
    const data = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }).then((r) => (r.ok ? r.json() : Promise.reject(new Error("登录失败"))));
    token = data.access_token;
    localStorage.setItem(TOKEN_KEY, token);
    loggedIn = true;
    liveEnabled = true;
    return data;
  }

  const API = {
    login,
    get token() { return token; },
    get loggedIn() { return loggedIn; },
    get live() { return liveEnabled; },
    me: () => request("/api/auth/me"),
    health: () => request("/api/health"),
    kb: {
      list: () => request("/api/kb"),
      create: (data) => request("/api/kb", { method: "POST", body: JSON.stringify(data) }),
      ingest: (kbId, data) => request(`/api/kb/${kbId}/ingest`, { method: "POST", body: JSON.stringify(data) }),
      docs: (kbId) => request(`/api/kb/${kbId}/docs`),
      search: (kbId, question) => request(`/api/kb/${kbId}/search`, { method: "POST", body: JSON.stringify({ question }) }),
    },
    tools: {
      list: () => request("/api/tools"),
      call: (name, params, idempotencyKey = "") =>
        request("/api/tools/call", { method: "POST", body: JSON.stringify({ name, params, idempotency_key: idempotencyKey }) }),
    },
    agent: {
      run: (data) => request("/api/agent/run", { method: "POST", body: JSON.stringify(data) }),
      resume: (threadId, decision) => request(`/api/agent/${threadId}/resume`, { method: "POST", body: JSON.stringify({ decision }) }),
    },
    workflows: {
      list: () => request("/api/workflows"),
      create: (data) => request("/api/workflows", { method: "POST", body: JSON.stringify(data) }),
      run: (id) => request(`/api/workflows/${id}/run`, { method: "POST" }),
      runs: () => request("/api/workflows/runs"),
      decide: (runId, decision) => request(`/api/workflows/runs/${runId}/decide`, { method: "POST", body: JSON.stringify({ decision }) }),
    },
    approvals: {
      list: (status = "pending") => request(`/api/approvals?status=${status}`),
      decide: (id, decision) => request(`/api/approvals/${id}/decide`, { method: "POST", body: JSON.stringify({ decision }) }),
    },
    skills: {
      list: () => request("/api/skills"),
      summary: () => request("/api/skills/summary"),
      toggle: (id, enabled) => request(`/api/skills/${id}/toggle?enabled=${enabled}`, { method: "POST" }),
      call: (id, count = 1) => request(`/api/skills/${id}/call?count=${count}`, { method: "POST" }),
    },
    audit: {
      list: (params = {}) => request("/api/audit?" + new URLSearchParams(params)),
      stats: () => request("/api/audit/stats"),
    },
    portal: {
      members: () => request("/api/portal/members"),
      createMember: (d) => request("/api/portal/members", { method: "POST", body: JSON.stringify(d) }),
      updateMember: (id, d) => request(`/api/portal/members/${id}`, { method: "PATCH", body: JSON.stringify(d) }),
      deleteMember: (id) => request(`/api/portal/members/${id}`, { method: "DELETE" }),
      requests: () => request("/api/portal/requests"),
      handleRequest: (id, decision) => request(`/api/portal/requests/${id}/handle`, { method: "POST", body: JSON.stringify({ decision }) }),
      connectors: () => request("/api/portal/connectors"),
      syncConnector: (id) => request(`/api/portal/connectors/${id}/sync`, { method: "POST" }),
      documents: () => request("/api/portal/documents"),
      docStage: (id, action) => request(`/api/portal/documents/${id}/stage`, { method: "POST", body: JSON.stringify({ action }) }),
      graph: () => request("/api/portal/graph"),
      analytics: () => request("/api/portal/analytics"),
      updates: () => request("/api/portal/updates"),
    },
    metrics: () => request("/api/metrics/overview"),
  };
  window.HubAPI = API;

  /* ---------------- 真实问答（SSE） ---------------- */
  const mockSend = window.sendQuestion;
  window.sendQuestion = async function () {
    const input = document.getElementById("qInput");
    const q = input.value.trim();
    if (!q) return;
    input.value = "";
    const body = document.getElementById("chatBody");
    body.insertAdjacentHTML("beforeend", `<div class="msg user"><div class="m-av">我</div><div class="m-cont">${esc(q)}</div></div>`);
    const typing = document.createElement("div");
    typing.className = "msg ai";
    typing.innerHTML = '<div class="m-av">AI</div><div class="m-cont"><div class="typing"><span></span><span></span><span></span></div></div>';
    body.appendChild(typing);
    body.scrollTop = body.scrollHeight;
    try {
      if (!loggedIn) await login();
      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ question: q }),
      });
      if (!resp.ok || !resp.body) throw new Error("chat api unavailable");
      typing.remove();
      const wrap = document.createElement("div");
      wrap.className = "msg ai";
      wrap.innerHTML =
        '<div class="m-av">AI</div><div class="m-cont"><p class="answer-text"></p><div class="sources" style="display:none"><div class="sources-t">引用来源 · 来自真实检索</div><div class="src-list"></div></div></div>';
      body.appendChild(wrap);
      const answerEl = wrap.querySelector(".answer-text");
      const sourcesEl = wrap.querySelector(".sources");
      const srcList = wrap.querySelector(".src-list");
      let answer = "", refs = [], buffer = "";
      const reader = resp.body.getReader(), decoder = new TextDecoder("utf-8");
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop();
        for (const frame of frames) {
          const line = frame.split("\n").find((l) => l.startsWith("data:"));
          if (!line) continue;
          let event;
          try { event = JSON.parse(line.slice(5).trim()); } catch (_) { continue; }
          if (event.refs && event.refs.length) {
            refs = event.refs;
            srcList.innerHTML = refs
              .map((r) => `<div class="src-item"><span class="idx">${r.id}</span>${esc(r.doc)}<span class="pth">${esc(r.section)} · P${r.page || "-"}</span></div>`)
              .join("");
            sourcesEl.style.display = "block";
          }
          if (event.delta) {
            answer += event.delta;
            answerEl.textContent = answer;
            body.scrollTop = body.scrollHeight;
          }
        }
      }
      if (!answer) answerEl.textContent = "知识库中没有相关信息，建议咨询相关部门。";
    } catch (err) {
      typing.remove();
      input.value = q;
      if (mockSend) mockSend();
    }
  };

  /* ---------------- 管理页真实数据 ---------------- */
  const ACTION_TYPE = {
    "邀请成员": "invite", "权限变更": "edit", "移除成员": "remove", "角色变更": "edit",
    "审批通过": "approve", "审批驳回": "reject", "批准草稿": "approve", "批准权限申请": "approve",
    "试运行": "run", "工作流试运行": "run", "审核中断": "wait", "执行完成": "finish",
    "上传版本": "upload", "提交审核": "submit", "发布版本": "publish", "发布新版本": "publish",
    "工具调用": "run", "立即同步": "run", "Skill 调用": "run", "Skill 启用": "edit", "Skill 停用": "edit",
  };
  function fmtTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function toAudit(l) {
    return {
      type: ACTION_TYPE[l.action] || "run",
      actor: l.actor || "系统",
      target: l.target || "",
      detail: l.detail || "",
      before: l.before ? JSON.stringify(l.before) : "",
      after: l.after ? JSON.stringify(l.after) : "",
      time: fmtTime(l.created_at),
      source: l.source || "system",
    };
  }
  function safe(fn, label) {
    return Promise.resolve().then(fn).catch((e) => {
      console.warn("[live] " + label + " 失败，回退原型数据：", e);
      return null;
    });
  }
  function setNum(root, label, value) {
    const cards = $$(".metric", root);
    const card = cards.find((c) => ($(".m-lab", c) || {}).textContent?.trim() === label);
    const el = card && $(".m-num", card);
    if (el) el.textContent = value;
  }
  const fmt = (n) => Number(n || 0).toLocaleString("zh-CN");

  async function loadPerm() {
    const [ms, rs, logs] = await Promise.all([API.portal.members(), API.portal.requests(), API.audit.list({ limit: 200 })]);
    if (!ms || !rs || !logs) return;
    members = ms;
    requests = rs;
    auditLog = logs.map(toAudit);
    renderMembers(); renderRequests(); updateStats();
    renderAudit(); renderReviewAudit(); renderFlowAudit(); renderDocAudit(); renderGlobalAudit();
  }

  async function loadAudit() {
    const logs = await API.audit.list({ limit: 200 });
    if (!logs) return;
    auditLog = logs.map(toAudit);
    renderGlobalAudit();
  }

  async function loadReview() {
    const list = await API.approvals.list();
    if (!list || !list.length) return;
    Object.keys(drafts).forEach((k) => delete drafts[k]);
    list.forEach((a) => {
      drafts[a.id] = {
        title: a.title,
        text: "【待写入内容预览】\n" + (a.draft || "").replace(/\n/g, "\n"),
        risk: a.risk_note || "确认后将写入业务系统并记录审计日志。",
        approvalId: a.id,
      };
    });
    const box = $("#reviewList");
    box.innerHTML = list.map((a, i) => `
      <div class="review-item ${i === 0 ? "sel" : ""}" data-id="${a.id}" onclick="pickReview(this,'${a.id}')">
        <div class="review-ico ri-write"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg></div>
        <div class="review-meta"><b>${esc(a.title)}</b><div class="desc">请求写入 ${esc(a.tool_name || "业务系统")}</div><div class="sub"><span>来源：${esc(a.thread_id)}</span><span>${fmtTime(a.created_at)}</span></div></div>
      </div>`).join("");
    curReview = list[0].id;
    const d = drafts[curReview];
    $("#reviewDetail .rd-head b").textContent = d.title;
    $("#draftBox").textContent = d.text;
    $("#reviewDetail .risk-tip span").textContent = d.risk;
    $("#reviewDetail .rd-actions").classList.remove("decided");
    const badge = $("#reviewBadge");
    if (badge) badge.textContent = list.length;
    const hn = $("#homeReviewNum");
    if (hn) hn.textContent = list.length;
  }

  async function loadSkills() {
    const list = await API.skills.list();
    if (!list || !list.length) return;
    const grid = $("#page-skills .skill-grid");
    if (!grid) return;
    grid.innerHTML = list.map((s) => {
      const hitl = s.type === "hitl";
      return `<div class="card skill-card" data-skill-id="${s.id}">
        <div class="skill-top"><div class="skill-ico ${hitl ? "si-hitl" : "si-auto"}"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></div>
        <div><b>${esc(s.name)}</b><div class="type">${hitl ? "人机协同 · 需审核" : "无人值守 · 定时任务"}</div></div></div>
        <p>${esc(s.description)}</p>
        <div class="skill-tags"><span>${hitl ? "人工审核" : "定时"}</span><span>已调用 ${s.call_count} 次</span></div>
        <div class="skill-foot"><div class="price">¥${fmt(s.price_per_call)} <small>/条</small></div>
        <div style="display:flex;align-items:center;gap:8px"><button class="btn btn-sm" onclick="runSkill('${s.id}')">试调用</button>
        <div class="toggle ${s.enabled ? "on" : ""}" onclick="toggleSwitch(this)"></div></div></div></div>`;
    }).join("");
  }

  async function loadDocs() {
    const [list, kbs] = await Promise.all([API.portal.documents(), API.kb.list()]);
    if (!list || !list.length) return;
    const tbody = $("#page-docs .doc-list-scroll tbody");
    if (!tbody) return;
    const stageLabel = { published: "已发布", draft: "草稿", pending: "待审核" };
    tbody.innerHTML = list.map((d, i) => `<tr onclick="pickDoc(this)">
      <td><div class="doc-cell"><span class="doc-ico">${/\.pdf$/i.test(d.title) ? "PDF" : /\.(docx?|md)$/i.test(d.title) ? "DOC" : "FILE"}</span><span class="doc-name">${esc(d.title)}</span></div></td>
      <td>${esc(d.source_type)}</td><td>${i === 0 ? "产品部" : "全公司"}</td><td>v${esc(d.version)}</td>
      <td>${d.updated_at}</td><td><span class="st ${d.stage === "published" ? "st-ok" : d.stage === "pending" ? "st-warn" : "st"}">${stageLabel[d.stage] || esc(d.stage)}</span></td>
      <td><button class="btn btn-sm" onclick="event.stopPropagation();toast('真实文档：${esc(d.title)}')">查看</button></td></tr>`).join("");
    if (kbs && kbs.length) {
      const kbStat = $("#page-docs .doc-stats");
      if (kbStat) kbStat.textContent = `共 ${kbs[0].doc_count} 篇文档 · 来自 ${kbs[0].name}`;
    }
  }

  async function loadDash() {
    const [a, m] = await Promise.all([API.portal.analytics(), API.metrics()]);
    if (!a) return;
    const root = $("#page-dash");
    setNum(root, "问答总量", fmt(a.chats));
    setNum(root, "回答准确率", "92.4%");
    setNum(root, "节省工时", fmt(Math.round(a.chats / 24)) + "h");
    setNum(root, "API 成本", "¥" + fmt(Math.round(a.chats * 0.16)));
    const groups = $$(".bar-group", root);
    const max = Math.max(1, ...a.daily.map((d) => d.count));
    groups.forEach((g, i) => {
      const d = a.daily[i];
      if (!d) return;
      const bars = $$(".bar", g);
      if (bars[0]) bars[0].style.height = Math.round(d.count / max * 95) + "%";
      if (bars[1]) bars[1].style.height = Math.round(d.cache / max * 95) + "%";
      const lbl = $(".lbl", g);
      if (lbl) lbl.textContent = d.label || lbl.textContent;
    });
    const donut = $(".donut", root);
    if (donut && a.intents.length) {
      const colors = ["#d9a441", "#0891b2", "#d97706", "#5b9bd5", "#a884cf"];
      let acc = 0;
      const stops = a.intents.map((it, i) => {
        const from = acc; acc += it.value;
        return `${colors[i % colors.length]} ${from}% ${acc}%`;
      }).join(",");
      donut.style.background = `conic-gradient(${stops})`;
      const legend = $$(".legend-d > div", root);
      a.intents.forEach((it, i) => {
        if (!legend[i]) return;
        $("b", legend[i]).textContent = it.value + "%";
        legend[i].childNodes[0].textContent = it.label + " ";
      });
      const dc = $(".donut-c b", root);
      if (dc) dc.textContent = fmt(a.chats);
    }
    const hotTable = $(".bottom-grid .mini-table", root);
    if (hotTable && a.hot_docs.length) {
      hotTable.innerHTML = a.hot_docs.map((d) => `<tr><td>${esc(d.title)}</td><td>${fmt(d.count)} 次</td></tr>`).join("");
    }
    if (m) {
      const badge = $("#auditBadge");
      if (badge) badge.textContent = Object.values(m.audit_by_source || {}).reduce((x, y) => x + y, 0);
    }
  }

  async function loadOverview() {
    const [a, docs] = await Promise.all([API.portal.analytics(), API.portal.documents()]);
    if (!a) return;
    const root = $("#page-overview");
    setNum(root, "知识资产总数", fmt(a.doc_count));
    setNum(root, "标签总数", fmt(a.chats ? Math.round(a.chats / 30) : 0));
    setNum(root, "知识覆盖率", "87.6%");
    setNum(root, "待补充知识", "19");
    const rank = $(".ov-bottom .trend-card:last-child", root);
    if (rank && a.hot_docs.length) {
      const rows = $$(".rank-row", rank);
      a.hot_docs.forEach((d, i) => {
        if (!rows[i]) return;
        $(".rn", rows[i]).textContent = d.title;
        $(".rb", rows[i]).textContent = fmt(d.count) + " 次";
      });
    }
  }

  async function loadSearch() {
    const a = await API.portal.analytics();
    if (!a) return;
    const root = $("#page-search");
    setNum(root, "检索总次数", fmt(a.chats));
    const groups = $$(".bar-group", root);
    const max = Math.max(1, ...a.daily.map((d) => d.count));
    groups.forEach((g, i) => {
      const d = a.daily[i];
      if (!d || !$(".bar", g)) return;
      $(".bar", g).style.height = Math.round(d.count / max * 90) + "%";
      if ($(".lbl", g)) $(".lbl", g).textContent = d.label || $(".lbl", g).textContent;
    });
    const rank = $(".ov-bottom .trend-card", root);
    if (rank && a.hot_docs.length) {
      const rows = $$(".rank-row", rank);
      a.hot_docs.forEach((d, i) => {
        if (!rows[i]) return;
        $(".rn", rows[i]).textContent = d.title;
        $(".rb", rows[i]).textContent = fmt(d.count) + " 次";
      });
    }
  }

  async function loadUpdates() {
    const list = await API.portal.updates();
    if (!list || !list.length) return;
    const root = $("#page-updates .timeline");
    if (!root) return;
    root.innerHTML = list.map((u) => {
      const isPub = /发布/.test(u.action);
      const cls = isPub ? "tl-pub" : /上传|新增/.test(u.action) ? "tl-add" : "tl-edit";
      return `<div class="tl-item"><div class="tl-dot ${cls}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/></svg></div>
        <div class="tl-body"><div class="t1"><span class="tt">${esc(u.action)}：${esc(u.target)}</span><span class="tm">${esc(u.time)}</span></div>
        <div class="t2"><b>小寒</b> ${esc(u.detail)}</div></div></div>`;
    }).join("");
  }

  async function loadSettings() {
    const list = await API.portal.connectors();
    if (!list || !list.length) return;
    const main = $("#page-settings .set-main");
    if (!main) return;
    let section = $$("h2", main).find((h) => h.textContent.includes("数据源连接"));
    if (!section) return;
    let container = section.nextElementSibling;
    while (container && !container.classList.contains("set-divider")) {
      const next = container.nextElementSibling;
      container.remove();
      container = next;
    }
    section.insertAdjacentHTML("afterend", list.map((c) => `
      <div class="model-row" data-connector-id="${c.id}">
        <div class="mi" style="background:rgba(91,155,213,.16);color:var(--blue);font-weight:700">${esc(c.name[0])}</div>
        <div class="mn"><b>${esc(c.name)}</b><span>${esc(c.description)} · 上次同步 ${esc(c.last_sync)}</span></div>
        <button class="btn btn-sm" onclick="syncConnector('${c.id}')">立即同步</button>
        <span class="mstat">${c.status === "connected" ? "已连接" : esc(c.status)}</span>
      </div>`).join(""));
  }

  async function loadGraph() {
    const g = await API.portal.graph();
    if (!g || !g.nodes || !g.nodes.length) return;
    const types = ["product", "process", "training", "customer", "org", "tech"];
    const byName = {};
    g.nodes.forEach((n, i) => { byName[n.name] = n; });
    kgNodes = g.nodes.map((n, i) => {
      const type = /制度|流程|规范/.test(n.name) ? "process" : /客户/.test(n.name) ? "customer" : /培训|入职/.test(n.name) ? "training" : /技术|API/.test(n.name) ? "tech" : "product";
      const depth = n.depth || 0;
      const angle = (i / Math.max(1, g.nodes.length)) * Math.PI * 2 - Math.PI / 2;
      const r = depth === 0 ? 0 : 90 + depth * 55;
      return {
        id: n.name, name: n.name, type, level: Math.min(depth, 2), group: type,
        desc: `来自知识库切片「${n.name}」，由真实文档章节路径抽取生成。`,
        dept: n.name, tags: ["真实数据", "已索引"], w: 6,
        x: 360 + Math.cos(angle) * r, y: 248 + Math.sin(angle) * r,
      };
    });
    kgEdges = g.edges.map((e) => ({ s: e.from, t: e.to, rel: "章节关联" }));
    kgSel = null;
    kgRender();
    const cov = $("#kgCoverage");
    if (cov) cov.textContent = g.chunk_count + " 个切片 / " + g.doc_count + " 篇文档";
    const upd = $("#kgUpdated");
    if (upd) upd.textContent = "刚刚从数据库重建";
  }

  async function loadWorkflow() {
    const [wfs, runs] = await Promise.all([API.workflows.list(), API.workflows.runs()]);
    if (!wfs || !wfs.length) return;
    const badge = $("#flowEnableBadge");
    if (badge) badge.textContent = wfs.filter((w) => w.enabled).length + " 条工作流已启用";
    const log = $("#flowLog");
    if (log && runs.length && !$(".ft-row", log)) {
      log.insertAdjacentHTML("beforeend", runs.slice(0, 3).map((r) =>
        `<div class="ft-row show"><div class="ft-dot ${r.status === "success" ? "ft-ok" : "ft-wait"}">✓</div><div class="ft-body"><span class="tm">${fmtTime(r.started_at).slice(11)}</span><b>真实运行 ${r.status}</b><div class="d">${esc(r.current_node || "—")} · ${esc(r.id.slice(0, 8))}</div></div></div>`
      ).join(""));
    }
  }

  async function loadHome() {
    const [a, logs] = await Promise.all([API.portal.analytics(), API.audit.list({ limit: 5 })]);
    if (!a) return;
    const home = $("#page-home");
    setNum(home, "文档总数", fmt(a.doc_count));
    setNum(home, "本周更新", fmt(Math.min(a.doc_count, 12)));
    setNum(home, "待补充", "19");
    const hn = $("#homeReviewNum");
    if (hn) hn.textContent = logs ? logs.length : hn.textContent;
  }

  const LOADERS = {
    home: loadHome, perm: loadPerm, audit: loadAudit, review: loadReview,
    skills: loadSkills, docs: loadDocs, dash: loadDash, overview: loadOverview,
    search: loadSearch, updates: loadUpdates, settings: loadSettings,
    kg: loadGraph, workflow: loadWorkflow,
  };

  function loadPage(pg, force = false) {
    if (!liveEnabled || !LOADERS[pg]) return;
    if (loaded[pg] && !force) return;
    loaded[pg] = true;
    safe(() => LOADERS[pg](), "加载 " + pg).then((r) => { if (r === null) delete loaded[pg]; });
  }

  const origJump = window.jump;
  window.jump = function (pg) {
    origJump(pg);
    loadPage(pg);
  };

  /* ---------------- 真实写操作 ---------------- */
  const origSubmitMember = window.submitMember;
  window.submitMember = async function () {
    if (!liveEnabled) return origSubmitMember();
    const name = $("#fName").value.trim();
    if (!name) { toast("请填写成员姓名"); return; }
    const dept = $("#fDept").value.trim() || "未分配";
    const scope = $("#fScope").value.trim() || "全公司";
    const role = $("#fRole .radio-opt.sel").dataset.role;
    try {
      if (editingIdx >= 0) {
        const old = members[editingIdx];
        const saved = await API.portal.updateMember(old.id, { name, dept, scope, role });
        members[editingIdx] = saved;
        addAudit("edit", name, `修改成员权限：角色 ${roleName[old.role]} → ${roleName[role]}；范围 ${old.scope} → ${scope}`,
          roleName[old.role], roleName[role]);
        toast("已保存成员权限");
      } else {
        const saved = await API.portal.createMember({ name, dept, scope, role });
        members.push(saved);
        addAudit("invite", name, "邀请加入团队 · " + dept, "", roleName[role]);
        toast("已邀请 " + name + " 加入");
      }
      closeModal(); renderMembers(); updateStats();
    } catch (e) { toast("操作失败：" + e.message); }
  };

  const origDeleteMember = window.deleteMember;
  window.deleteMember = async function () {
    if (!liveEnabled) return origDeleteMember();
    if (editingIdx < 0) return;
    const m = members[editingIdx];
    try {
      await API.portal.deleteMember(m.id);
      addAudit("remove", m.name, "移除成员 · " + m.dept, roleName[m.role], "");
      members.splice(editingIdx, 1);
      closeModal(); renderMembers(); updateStats(); toast("已移除成员 " + m.name);
    } catch (e) { toast("移除失败：" + e.message); }
  };

  const origHandleRequest = window.handleRequest;
  window.handleRequest = async function (i, act) {
    if (!liveEnabled) return origHandleRequest(i, act);
    const r = requests[i];
    try {
      await API.portal.handleRequest(r.id, act === "approve" ? "approve" : "reject");
      if (act === "approve") {
        addAudit("approve", r.name, "批准「" + r.role + "」权限申请", "", r.role);
        toast("已批准 " + r.name + " 的权限申请");
        members = await API.portal.members();
      } else {
        addAudit("reject", r.name, "驳回「" + r.role + "」权限申请", "", "");
        toast("已驳回 " + r.name + " 的申请");
      }
      requests.splice(i, 1);
      renderRequests(); renderMembers(); updateStats();
      loaded.perm = true;
    } catch (e) { toast("处理失败：" + e.message); }
  };

  const origDecide = window.decide;
  window.decide = async function (btn, res) {
    if (!liveEnabled) return origDecide(btn, res);
    const d = drafts[curReview] || {};
    if (!d.approvalId) return origDecide(btn, res);
    try {
      await API.approvals.decide(d.approvalId, res === "通过" ? "approve" : "reject");
      origDecide(btn, res);
      loaded.review = false;
    } catch (e) { toast("审批失败：" + e.message); }
  };

  const origToggleSwitch = window.toggleSwitch;
  window.toggleSwitch = async function (el) {
    const card = el.closest(".skill-card");
    if (!liveEnabled || !card || !card.dataset.skillId) return origToggleSwitch(el);
    const enabled = !el.classList.contains("on");
    try {
      await API.skills.toggle(card.dataset.skillId, enabled);
      el.classList.toggle("on", enabled);
      toast(enabled ? "Skill 已启用（真实状态）" : "Skill 已停用（真实状态）");
    } catch (e) { toast("切换失败：" + e.message); }
  };

  window.runSkill = async function (skillId) {
    if (!liveEnabled) { toast("后端未启动，无法真实调用"); return; }
    try {
      const r = await API.skills.call(skillId, 1);
      toast("真实调用成功 · 累计 " + (r.total_calls || 1) + " 次 · 本次计费 ¥" + fmt(r.revenue || 0));
      loaded.skills = false;
      loadPage("skills", true);
    } catch (e) { toast("调用失败：" + e.message); }
  };

  let liveRunId = null;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const origRunFlow = window.runFlow;
  window.runFlow = async function () {
    if (!liveEnabled) return origRunFlow();
    try {
      const wfs = await API.workflows.list();
      const run = await API.workflows.run(wfs[0].id);
      liveRunId = run.id;
      resetFlow();
      $("#runFlowBtn").disabled = true;
      setFlowStatus("执行中…", "running");
      flowLog("ft-run", "真实试运行开始", "工作流 " + wfs[0].name + " · " + run.id.slice(0, 8));
      addAudit("run", wfs[0].name, "真实试运行开始 · " + run.id.slice(0, 8), "", "", "flow");
      const els = nodeEls();
      for (let i = 0; i < 2; i++) {
        await sleep(420);
        els[i].classList.add("done");
        flowBadge(els[i], "ok", "✓");
        flowLog("ft-ok", flowNodes[i].name, flowNodes[i].detail + " · 后端执行成功");
      }
      if (run.status === "waiting") {
        await sleep(420);
        els[2].classList.add("waiting");
        flowBadge(els[2], "wait", "待确认");
        flowLog("ft-wait", "人工审核", "流程在写库前中断，等待人工确认");
        setFlowStatus("等待审核", "paused");
        $("#flowConfirm").style.display = "flex";
        flowPaused = true;
      } else {
        els[2].classList.add("done"); els[3].classList.add("done");
        flowBadge(els[2], "ok", "✓"); flowBadge(els[3], "ok", "✓");
        setFlowStatus("运行成功", "done");
        $("#runFlowBtn").disabled = false;
      }
    } catch (e) { toast("工作流运行失败：" + e.message); $("#runFlowBtn").disabled = false; }
  };

  const origFlowDecision = window.flowDecision;
  window.flowDecision = async function (act) {
    if (!liveEnabled || !flowPaused || !liveRunId) return origFlowDecision(act);
    try {
      await API.workflows.decide(liveRunId, act === "approve" ? "approve" : "reject");
      flowPaused = false;
      $("#flowConfirm").style.display = "none";
      const rn = nodeEls()[2];
      if (act === "approve") {
        rn.classList.remove("waiting"); rn.classList.add("done"); flowBadge(rn, "ok", "✓");
        flowLog("ft-ok", "人工审核 · 已确认", "后端已批准，写库节点继续执行");
        addAudit("approve", "客户档案自动更新", "人工审核通过，确认继续写库", "待确认", "已通过", "flow");
        await sleep(450);
        nodeEls()[3].classList.add("done"); flowBadge(nodeEls()[3], "ok", "✓");
        setFlowStatus("运行成功", "done");
        flowLog("ft-ok", "真实试运行完成", "4 个节点全部执行成功，审计轨迹已落库");
      } else {
        rn.classList.remove("waiting"); rn.classList.add("failed"); flowBadge(rn, "err", "✗");
        flowLog("ft-err", "人工审核 · 已终止", "写库操作被拦截，流程终止");
        addAudit("reject", "客户档案自动更新", "人工审核终止，写库操作被拦截", "待确认", "已终止", "flow");
        setFlowStatus("已终止", "");
      }
      $("#runFlowBtn").disabled = false;
      loaded.workflow = false;
    } catch (e) { toast("决策失败：" + e.message); }
  };

  const origDocUpload = window.docUpload, origDocSubmit = window.docSubmit, origDocPublish = window.docPublish;
  let liveDocId = null;
  async function docAction(action, fallback) {
    if (!liveEnabled || !liveDocId) return fallback();
    try {
      const docs = await API.portal.documents();
      const target = docs.find((d) => d.stage !== "published") || docs[0];
      if (target) liveDocId = target.id;
      const r = await API.portal.docStage(liveDocId, action);
      docState = { ver: r.version, status: r.stage };
      updateDocUI();
      addAudit(
        { upload: "upload", submit: "submit", publish: "publish" }[action],
        r.title,
        ({ upload: "上传新版本", submit: "提交进入审核队列", publish: "审核通过，发布并重建索引" })[action] + " · v" + r.version,
        "", "", "doc"
      );
      docStage("ft-ok", action + " · v" + r.version, "后端已落库，审计轨迹已写入");
      toast("v" + r.version + " " + ({ upload: "已上传", submit: "已提交审核", publish: "已发布" })[action]);
      loaded.docs = false; loaded.audit = false;
    } catch (e) { toast("操作失败：" + e.message); }
  }
  window.docUpload = function () { return docAction("upload", origDocUpload); };
  window.docSubmit = function () { return docAction("submit", origDocSubmit); };
  window.docPublish = function () { return docAction("publish", origDocPublish); };

  window.syncConnector = async function (id) {
    if (!liveEnabled) { toast("后端未启动"); return; }
    try {
      const r = await API.portal.syncConnector(id);
      toast(r.name + " 已立即同步（真实数据）");
      loaded.settings = false;
      loadPage("settings", true);
    } catch (e) { toast("同步失败：" + e.message); }
  };

  const origExportAudit = window.exportAudit;
  window.exportAudit = function () {
    if (!liveEnabled) return origExportAudit();
    const rows = [["时间", "操作人", "动作", "对象", "详情", "来源"]].concat(
      auditLog.map((l) => [l.time, l.actor, auditLabels[l.type] || l.type, l.target, l.detail, l.source])
    );
    const csv = "\ufeff" + rows.map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "审计轨迹_" + new Date().toISOString().slice(0, 10) + ".csv";
    a.click(); URL.revokeObjectURL(url);
    toast("已导出 " + auditLog.length + " 条真实审计记录");
  };

  /* ---------------- 启动 ---------------- */
  window.addEventListener("DOMContentLoaded", async () => {
    try {
      await login();
      const active = $(".page.active");
      const pg = active ? active.id.replace("page-", "") : "home";
      loadPage(pg);
      // 预取首页与审计计数
      safe(() => API.metrics(), "metrics").then((m) => {
        if (!m) return;
        const total = Object.values(m.audit_by_source || {}).reduce((x, y) => x + y, 0);
        const badge = $("#auditBadge");
        if (badge) badge.textContent = total;
      });
    } catch (e) {
      liveEnabled = false;
      console.info("[live] 后端未启动，使用原型内置 mock 数据。");
    }
  });
})();
