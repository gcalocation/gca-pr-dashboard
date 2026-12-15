/* GCA 홍보채널 통합 대시보드 (시제품) */
const IS_RECOVERY = /type=recovery/.test(location.hash);
const { createClient } = window.supabase;
const sb = createClient(window.GCA_CONFIG.SUPABASE_URL, window.GCA_CONFIG.SUPABASE_KEY);

const state = {
  session: null, profile: null, profiles: [], channels: [],
  ch: "newsletter", calMonth: "2026-12", planMonth: null,
  editing: {}, presence: null,
};

const ROLE_LABEL = { admin: "관리자", operator: "채널 운영자", contributor: "부서 기여자", partner: "외부 협력", viewer: "열람자" };
const CH_SHORT = { homepage: "H", newsletter: "N", youtube: "Y", instagram: "I", facebook: "F", blog: "B", kakao: "K", x: "X" };
const METRIC_LABEL = {
  open_rate: "오픈율(%)", click_rate: "클릭률(%)", subscribers: "구독자", sends: "발송 성공",
  views: "조회수", visitors: "순방문자", search_share: "검색 유입(%)", revisit_rate: "재방문율(%)",
  follows_net: "순팔로우", interactions: "상호작용", paid_share: "광고·비팔로워 비중(%)", subs_net: "구독자 순증", channel_views: "채널 조회수", watch_hours: "시청 시간(시간)",
};

/* ---------- helpers ---------- */
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const color = (ch) => `var(--c-${ch})`;
const chName = (k) => (state.allChannels || state.channels).find((c) => c.key === k)?.name || k;
const nameOf = (id) => state.profiles.find((p) => p.id === id)?.display_name || (id ? "운영자" : "—");
function fmt(n, unit = "") {
  if (n === null || n === undefined || n === "") return "—";
  const v = Number(n);
  if (unit === "%") return `${v.toFixed(1)}%`;
  if (Math.abs(v) >= 10000) return `${(v / 10000).toFixed(1).replace(/\.0$/, "")}만`;
  return v.toLocaleString("ko-KR");
}
const monthLabel = (d) => `${Number(d.slice(5, 7))}월`;
const fmtDT = (s) => s ? new Date(s).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
function ago(s) {
  const h = (Date.now() - new Date(s).getTime()) / 36e5;
  return h < 1 ? "방금" : h < 24 ? `${Math.floor(h)}시간 전` : `${Math.floor(h / 24)}일 전`;
}
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 3200);
}
const me = () => state.session?.user?.id;
const role = () => state.profile?.role || null;
function canEdit(ch) {
  const p = state.profile; if (!p) return false;
  return p.role === "admin" || (p.role === "operator" && (p.channels.length === 0 || p.channels.includes(ch)));
}
const canEditAny = () => ["admin", "operator"].includes(role());
const canSeeAdminLinks = (ch) => canEdit(ch);
function needLogin(what) {
  return `<div class="card locked"><h3>${esc(what)}은(는) 로그인 후 볼 수 있습니다</h3><p>운영자 계정으로 로그인하면 역할에 맞는 화면이 열립니다.</p><div><button class="primary" onclick="openLogin()">로그인</button></div></div>`;
}

/* ---------- charts (inline SVG) ---------- */
function lineChart({ labels, series, lmax, rmax, lunit = "", runit = "" }) {
  const W = 640, H = 220, L = 48, R = 600, T = 18, B = 186;
  const x = (i) => L + (labels.length === 1 ? 0 : (i * (R - L)) / (labels.length - 1));
  const y = (v, max) => B - (v / max) * (B - T);
  let g = "";
  for (let k = 0; k <= 4; k++) {
    const yy = T + (k * (B - T)) / 4;
    g += `<line x1="${L}" y1="${yy}" x2="${R}" y2="${yy}" stroke="var(--line)"/>`;
    g += `<text x="${L - 6}" y="${yy + 4}" text-anchor="end">${+(lmax * (1 - k / 4)).toFixed(1)}${lunit}</text>`;
    if (rmax) g += `<text x="${R + 6}" y="${yy + 4}">${+(rmax * (1 - k / 4)).toFixed(1)}${runit}</text>`;
  }
  labels.forEach((lb, i) => (g += `<text x="${x(i)}" y="${H - 14}" text-anchor="middle">${esc(lb)}</text>`));
  for (const s of series) {
    const max = s.axis === "r" ? rmax : lmax;
    const pts = s.values.map((v, i) => `${x(i)},${y(v, max)}`).join(" ");
    g += `<polyline fill="none" stroke="${s.color}" stroke-width="2.4" ${s.dash ? 'stroke-dasharray="5 4"' : ""} points="${pts}"/>`;
    const li = s.values.length - 1;
    g += `<circle cx="${x(li)}" cy="${y(s.values[li], max)}" r="4" fill="${s.color}"/>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}" role="img">${g}</svg>`;
}
function barChart({ labels, values, colorV, max, unit = "", hiLast = true }) {
  const W = 640, H = 210, L = 48, R = 630, T = 18, B = 178;
  const step = (R - L) / labels.length, bw = Math.min(40, step * 0.6);
  let g = "";
  for (let k = 0; k <= 3; k++) {
    const yy = T + (k * (B - T)) / 3;
    g += `<line x1="${L}" y1="${yy}" x2="${R}" y2="${yy}" stroke="var(--line)"/><text x="${L - 6}" y="${yy + 4}" text-anchor="end">${fmt(max * (1 - k / 3))}${unit}</text>`;
  }
  values.forEach((v, i) => {
    const h = (Math.min(v, max) / max) * (B - T), cx = L + step * i + step / 2;
    g += `<rect x="${cx - bw / 2}" y="${B - h}" width="${bw}" height="${h}" fill="${colorV}" opacity="${hiLast && i !== values.length - 1 ? 0.55 : 1}"/>`;
    g += `<text x="${cx}" y="${H - 14}" text-anchor="middle">${esc(labels[i])}</text>`;
    if (i === values.length - 1 || v === Math.max(...values)) g += `<text x="${cx}" y="${B - h - 5}" text-anchor="middle">${fmt(v)}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img">${g}</svg>`;
}

/* ---------- data ---------- */
async function loadChannels() {
  const { data, error } = await sb.from("channels").select("*").order("sort");
  if (error) throw error;
  state.allChannels = data; // 상단 바로가기·채널 바로가기용 (홈페이지 포함)
  state.channels = data.filter((c) => c.key !== "homepage"); // 대시보드 지표·운영 화면용
}
async function loadProfile() {
  state.profile = null; state.profiles = [];
  if (!state.session) return;
  const { data } = await sb.from("profiles").select("*").order("created_at");
  state.profiles = data || [];
  state.profile = state.profiles.find((p) => p.id === me()) || null;
}
async function monthly() {
  const { data, error } = await sb.from("channel_monthly").select("*").order("month");
  if (error) throw error;
  return data;
}
const series = (rows, ch, metric) => rows.filter((r) => r.channel_key === ch && r.metric === metric);

/* ---------- chrome ---------- */
function renderTop() {
  $("#shortcuts").innerHTML = (state.allChannels || state.channels).map((c) => `
    <span class="sc ${c.status}">
      <a href="${esc(c.public_url)}" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:6px;color:inherit;text-decoration:none" title="${esc(c.name)} 공개 페이지">
        <i style="background:${color(c.key)}">${CH_SHORT[c.key]}</i>${esc(c.name)}</a>
      ${canSeeAdminLinks(c.key) ? `<a class="adm" href="${esc(c.admin_url)}" target="_blank" rel="noopener" title="${esc(c.name)} 관리자 페이지">관리</a>` : ""}
    </span>`).join("");
  $("#me").innerHTML = state.session
    ? `<span><b>${esc(state.profile?.display_name || state.session.user.email)}</b> · ${ROLE_LABEL[role()] || "프로필 없음"}</span><button onclick="logout()">로그아웃</button>`
    : `<span class="muted">로그인이 필요합니다</span><button class="primary" onclick="openLogin()">로그인</button>`;
}
async function refreshBadge() {
  const b = $("#inboxBadge");
  if (!state.session || !["admin", "operator", "viewer"].includes(role())) { b.hidden = true; return; }
  const { count } = await sb.from("inbox_items").select("id", { count: "exact", head: true }).eq("status", "미응답");
  b.textContent = count || 0; b.hidden = !count;
}

/* ---------- auth ---------- */
window.openLogin = () => {
  openModal(`
    <h2>운영자 로그인</h2>
    <label>이메일<input id="lgEmail" type="email" autocomplete="username" required></label>
    <label>비밀번호<input id="lgPw" type="password" autocomplete="current-password" minlength="6" required></label>
    <label>이름 (처음 가입할 때만)<input id="lgName" placeholder="예: 홍보파트 김○○"></label>
    <p class="muted" style="font-size:.78rem;margin:0">처음 가입한 사람이 관리자가 되고, 이후 가입자는 열람자로 시작합니다. 관리자가 역할을 바꿔 줍니다.</p>
    <div class="row between"><div class="row" style="gap:6px"><button type="button" onclick="doSignup()">처음이면 가입</button><button type="button" class="ghost" onclick="doReset()">비밀번호 재설정</button></div>
    <div class="row"><button value="cancel">닫기</button><button type="button" class="primary" onclick="doLogin()">로그인</button></div></div>`);
};
window.doReset = async () => {
  const email = $("#lgEmail").value.trim();
  if (!email) return toast("이메일을 먼저 입력하세요");
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  if (error) return toast(`메일을 보내지 못했습니다: ${error.message}`);
  $("#modal").close(); toast("비밀번호 재설정 메일을 보냈습니다. 메일의 링크를 누르세요");
};
window.openNewPassword = () => openModal(`<h2>새 비밀번호 설정</h2>
  <label>새 비밀번호 (6자 이상)<input id="npPw" type="password" autocomplete="new-password" minlength="6"></label>
  <div class="row" style="justify-content:flex-end"><button type="button" class="primary" onclick="saveNewPassword()">비밀번호 저장</button></div>`);
window.saveNewPassword = async () => {
  const password = $("#npPw").value;
  if (password.length < 6) return toast("6자 이상 입력하세요");
  const { error } = await sb.auth.updateUser({ password });
  if (error) return toast(`저장하지 못했습니다: ${error.message}`);
  $("#modal").close(); toast("비밀번호를 바꿨습니다");
};
window.doLogin = async () => {
  const { error } = await sb.auth.signInWithPassword({ email: $("#lgEmail").value.trim(), password: $("#lgPw").value });
  if (error) return toast(error.message.includes("Invalid login") ? "이메일 또는 비밀번호가 맞지 않습니다. 기억나지 않으면 비밀번호 재설정을 누르세요" : error.message.includes("not confirmed") ? "이메일 확인이 아직 안 됐습니다. 확인 메일의 링크를 누르세요" : `로그인 실패: ${error.message}`);
  $("#modal").close(); toast("로그인했습니다");
};
window.doSignup = async () => {
  const email = $("#lgEmail").value.trim(), password = $("#lgPw").value;
  if (!email || password.length < 6) return toast("이메일과 6자 이상 비밀번호를 입력하세요");
  const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname, data: { display_name: $("#lgName").value.trim() || email.split("@")[0] } } });
  if (error) return toast(`가입 실패: ${error.message}`);
  $("#modal").close();
  toast(data.session ? "가입하고 로그인했습니다" : "확인 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인하세요");
};
window.logout = async () => { await sb.auth.signOut(); toast("로그아웃했습니다"); };

/* ---------- modal ---------- */
function openModal(html) { $("#modalForm").innerHTML = html; $("#modal").showModal(); }
$("#modal").addEventListener("close", () => { if (state.presence && state.profile) state.presence.track({ name: state.profile.display_name, plan_id: null }); });

/* ---------- views ---------- */
const views = {};

views.overview = async () => {
  const rows = await monthly();
  const S = (ch, m) => series(rows, ch, m);
  const last = (ch, m) => S(ch, m).at(-1);
  const prev = (ch, m) => S(ch, m).at(-2);
  const curMonth = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 7) + "-01"; // 집계 중인 이번 달(KST)
  const partial = (r) => r && r.month === curMonth && !["subscribers", "friends", "followers"].includes(r.metric); // 누적값은 집계 중이어도 비교 가능
  const delta = (ch, m) => { const l = last(ch, m), p = prev(ch, m); return l && p && !partial(l) && !l.is_sample && !p.is_sample && Number(p.value) ? ((l.value - p.value) / Math.abs(p.value)) * 100 : null; };
  const deltaTag = (d) => d === null ? "" : `<span class="delta ${d >= 0 ? "up" : "down"}">${d >= 0 ? "+" : "−"}${Math.abs(d) > 999 ? "999" : Math.abs(d).toFixed(1)}%</span>`;
  const spark = (vals, col) => {
    if (vals.length < 2) return "";
    const W = 200, H = 44, mx = Math.max(...vals), mn = Math.min(...vals), rg = mx - mn || 1;
    const P = vals.map((v, i) => [(i * W) / (vals.length - 1), H - 4 - ((v - mn) / rg) * (H - 10)]);
    const line = P.map((p) => p.join(",")).join(" ");
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <polygon points="0,${H} ${line} ${W},${H}" fill="${col}" opacity=".12"/><polyline points="${line}" fill="none" stroke="${col}" stroke-width="2"/>
      <circle cx="${P.at(-1)[0]}" cy="${P.at(-1)[1]}" r="3.5" fill="${col}"/></svg>`;
  };

  const vCh = ["instagram", "facebook", "blog"]; // 같은 기준(월 조회수)인 채널만 합산. 유튜브는 게시월 기준이라 제외
  // 세 채널 모두 값이 있는 가장 최근 완결 월로 맞춰 합산
  const heroMonth = vCh.map((c) => S(c, "views").filter((r) => !r.is_sample && !partial(r)).at(-1)?.month || "").sort()[0];
  const at = (c, m) => S(c, m).find((r) => r.month === heroMonth);
  const nov = vCh.map((c) => ({ c, v: Number(at(c, "views")?.value || 0), p: Number(at(c, "paid_share")?.value || 0) }));
  const total = nov.reduce((s, x) => s + x.v, 0);
  const paidPct = total ? (nov.reduce((s, x) => s + (x.v * x.p) / 100, 0) / total) * 100 : 0;

  const [{ data: cts }, { data: cal }, { data: plans }] = await Promise.all([
    sb.from("contents").select("*"),
    sb.from("calendar_items").select("*").gte("date", new Date().toISOString().slice(0, 10)).order("date").limit(5),
    sb.from("plan_proposals").select("status,month"),
  ]);
  let inboxN = null, lateN = 0;
  if (["admin", "operator", "viewer"].includes(role())) {
    const { data: inbox } = await sb.from("inbox_items").select("received_at").eq("status", "미응답");
    inboxN = inbox?.length || 0; lateN = (inbox || []).filter((i) => Date.now() - new Date(i.received_at) > 48 * 36e5).length;
  }
  const by = {};
  (cts || []).filter((c) => c.source_id && !c.is_paid).forEach((c) => {
    const o = (by[c.source_id] ||= { title: c.title, views: 0, eng: 0, chs: new Set() });
    o.views += c.views; o.eng += c.likes + c.comments + c.shares + c.saves; o.chs.add(c.channel_key);
  });
  const top = Object.values(by).sort((a, b) => b.views - a.views).slice(0, 5);
  const nextMonth = [...new Set((plans || []).map((p) => p.month))].sort().at(-1);
  const pm = (plans || []).filter((p) => p.month === nextMonth), pmOk = pm.filter((p) => p.status === "approved").length;

  const alerts = [];
  const o4 = S("newsletter", "open_rate").slice(-4).map((r) => +r.value);
  if (o4.length === 4 && o4[3] < o4[2] && o4[2] < o4[1]) alerts.push(["뉴스레터 오픈율이 3개월 연속 내려갔습니다", "#channels", "newsletter"]);
  const ig = last("instagram", "follows_net"); if (ig && ig.value < 0) alerts.push([`인스타그램 팔로워가 ${monthLabel(ig.month)}에 ${Math.abs(ig.value)}명 줄었습니다`, "#channels", "instagram"]);
  const yt = last("youtube", "paid_share"); if (yt) alerts.push([`유튜브 최근 28일 유입의 ${Math.round(yt.value)}%가 광고입니다`, "#contents", "youtube"]);

  const chTile = (ch, m, label, subM, subL, area) => {
    const l = last(ch, m), s = last(ch, subM);
    return `<a class="tile ch-tile ${area}" href="#channels" onclick="state.ch='${ch}'" style="--tc:${color(ch)}">
      <span class="ch-name"><i></i>${esc(chName(ch))}${l?.is_sample ? '<span class="pill sample">예시</span>' : ""}</span>
      <span class="ch-label">${esc(label)}</span>
      <span class="ch-big">${l ? fmt(l.value) : "—"}</span>
      <span class="ch-foot">${deltaTag(delta(ch, m))}<span class="muted">${esc(subL)} ${s ? fmt(s.value) : "—"}</span></span>
      <span class="src-line">${l ? `출처 ${esc(l.source || "")}, ${monthLabel(l.month)}` : ""}${partial(l) ? " · 이번 달 집계 중이라 증감 미표시" : delta(ch, m) === null && l ? " · 전월 실측 없어 증감 미표시" : ""}</span>
      ${spark(S(ch, m).filter((r) => !r.is_sample && !(ch === "blog" && r.month < "2026-02-01")).map((r) => +r.value), color(ch))}
    </a>`;
  };
  const nlO = S("newsletter", "open_rate"), nlC = S("newsletter", "click_rate");
  const blog = S("blog", "views").filter((r) => r.month >= "2026-02-01");
  const dorm = state.channels.filter((c) => c.status === "dormant");

  return `
  <header class="page-h"><h1>통합 개요</h1><p class="muted">채널마다 최신 수집월이 다릅니다(타일 아래 출처 참고). 운영 채널 ${state.channels.length - dorm.length}개와 휴면 채널 ${dorm.length}개</p></header>
  <section class="bento">
    <div class="tile hero b-hero">
      <p class="hero-line hero-line-long">${heroMonth ? monthLabel(heroMonth) : ""} 인스타·페북·블로그에서 <b class="fig">${fmt(total)}</b>번 보였고,<br>그중 <b class="fig">${paidPct.toFixed(0)}%</b>는 광고·비팔로워였습니다.</p>
      <div class="signal" role="img" aria-label="채널별 조회 비중과 광고 비중">
        ${nov.map((x) => `<span class="seg" style="--w:${Math.max((x.v / total) * 100, 0.8)}%;--tc:${color(x.c)}"><span class="paid" style="width:${x.p}%"></span></span>`).join("")}
      </div>
      <ul class="signal-key" style="grid-template-columns:repeat(${nov.length},minmax(0,1fr))">
        ${nov.map((x) => `<li style="--tc:${color(x.c)}"><i></i><span>${esc(chName(x.c))}</span><b class="fig">${fmt(x.v)}</b><small>${x.p ? `비팔로워 ${Math.round(x.p)}%` : "비팔로워 비중 미집계"}</small></li>`).join("")}
      </ul>
      <p class="hero-note"><span class="hatch-swatch"></span> 빗금은 광고·비팔로워 노출입니다. 출처는 Meta 비즈니스 스위트와 블로그 관리자 통계(${heroMonth ? monthLabel(heroMonth) : ""})입니다. 유튜브는 조회수 집계 기준(게시월)이 달라 합산에서 뺐습니다.</p>
    </div>

    <a class="tile b-inbox ${inboxN ? "hot" : ""}" href="#inbox">
      <span class="ch-label">소통함에서 답을 기다리는 글</span>
      <span class="inbox-num fig">${inboxN ?? "—"}<small>${inboxN === null ? "" : "건"}</small></span>
      <span class="muted">${inboxN === null ? "열람 권한이 필요합니다" : lateN ? `${lateN}건은 48시간이 지났습니다` : "48시간을 넘긴 글은 없습니다"}</span>
    </a>

    <a class="tile b-plan" href="#plans">
      <span class="ch-label">${nextMonth ? `${nextMonth.slice(0, 4)}년 ${monthLabel(nextMonth)}` : ""} 홍보계획</span>
      <span class="plan-num"><b class="fig">${pmOk}</b><span>/ ${pm.length}개 채널 승인</span></span>
      <span class="ticks">${pm.map((p) => `<i class="${p.status === "approved" ? "on" : ""}"></i>`).join("")}</span>
    </a>

    ${chTile("youtube", "subscribers", "구독자 수", "subs_net", "이번 달 순증", "b-yt")}
    ${chTile("instagram", "views", "조회수", "follows_net", "순팔로우", "b-ig")}
    ${chTile("facebook", "views", "조회수", "interactions", "상호작용", "b-fb")}

    <div class="tile b-news" style="--tc:${color("newsletter")}">
      <div class="tile-h"><span class="ch-name"><i></i>뉴스레터</span><a href="#channels" onclick="state.ch='newsletter'">채널 상세</a></div>
      <div class="trio">
        <div><span class="ch-label">오픈율</span><b class="fig">${fmt(last("newsletter", "open_rate")?.value, "%")}</b></div>
        <div><span class="ch-label">클릭률</span><b class="fig">${fmt(last("newsletter", "click_rate")?.value, "%")}</b></div>
        <div><span class="ch-label">구독자</span><b class="fig">${Number(last("newsletter", "subscribers")?.value || 0).toLocaleString("ko-KR")}</b></div>
      </div>
      ${lineChart({ labels: nlO.map((r) => monthLabel(r.month)), series: [{ values: nlO.map((r) => +r.value), color: color("newsletter") }, { values: nlC.map((r) => +r.value), color: "var(--signal)", axis: "r", dash: true }], lmax: 20, rmax: 2, lunit: "%", runit: "%" })}
      <div class="legend"><span><i style="background:${color("newsletter")}"></i>오픈율</span><span><i style="background:var(--signal)"></i>클릭률(오른쪽 축)</span><span>출처 스티비 통계 CSV, 11월은 26일까지 발송 1회분</span></div>
    </div>

    <div class="tile b-blog" style="--tc:${color("blog")}">
      <div class="tile-h"><span class="ch-name"><i></i>네이버 블로그</span><span class="small muted">월 조회수</span></div>
      <span class="ch-big">${fmt(last("blog", "views")?.value)}</span>
      <span class="ch-foot">${partial(last("blog", "views")) ? `<span class="muted small">${monthLabel(last("blog", "views").month)} 집계 중</span>` : deltaTag(delta("blog", "views"))}<span class="muted">검색 유입 ${fmt(last("blog", "search_share")?.value, "%")}</span></span>
      <span class="src-line">출처 ${esc(last("blog", "views")?.source || "블로그 관리자 통계")}${partial(last("blog", "views")) ? " · 이번 달 집계 중" : ""}</span>
      ${barChart({ labels: blog.map((r) => monthLabel(r.month)), values: blog.map((r) => +r.value), colorV: color("blog"), max: 1500 })}
      <span class="small muted">1월 비정상 급증(15,849회)은 뺐습니다</span>
    </div>

    <div class="tile b-alert">
      <span class="ch-label">살펴볼 것</span>
      ${alerts.map(([t, h, c]) => `<a href="${h}" class="al" style="--tc:${color(c)}">${esc(t)}</a>`).join("")}
    </div>

    <div class="tile b-dorm">
      <span class="ch-label">휴면 채널</span>
      ${dorm.map((c) => `<div class="dorm" style="--tc:${color(c.key)}"><span class="ch-name"><i></i>${esc(c.name)}</span><span class="small muted">${esc(c.role_desc)}</span></div>`).join("")}
    </div>

    <div class="tile b-top">
      <div class="tile-h"><b>여러 채널에서 함께 읽힌 콘텐츠</b><a href="#contents">콘텐츠 성과</a></div>
      <ol class="rank">${top.map((o) => `<li><span class="rank-t">${esc(o.title)}</span>
        <span class="rank-m">${[...o.chs].map((c) => `<i style="background:${color(c)}" title="${esc(chName(c))}"></i>`).join("")}<b class="fig">${fmt(o.views)}</b><span class="muted">반응 ${fmt(o.eng)}</span></span></li>`).join("")}</ol>
    </div>

    <div class="tile b-cal">
      <div class="tile-h"><b>다가오는 일정</b><a href="#calendar">캘린더</a></div>
      <ul class="upcoming">${(cal || []).map((i) => `<li style="--tc:${color(i.channel_key)}"><span class="date fig">${Number(i.date.slice(5, 7))}.${Number(i.date.slice(8))}</span><i></i><span class="u-t">${esc(i.title)}</span><span class="pill s-${i.status}">${i.status}</span></li>`).join("") || `<li class="muted">예정된 일정이 없습니다</li>`}</ul>
    </div>
  </section>`;
};

views.channels = async () => {
  const rows = await monthly();
  const c = state.channels.find((x) => x.key === state.ch) || state.channels[0];
  const mine = rows.filter((r) => r.channel_key === c.key);
  const months = [...new Set(mine.map((r) => r.month))].sort();
  const metrics = [...new Set(mine.map((r) => r.metric))];
  const main = metrics.includes("views") ? "views" : metrics[0];
  const ms = mine.filter((r) => r.metric === main);
  const { data: cts } = await sb.from("contents").select("*").eq("channel_key", c.key).order("views", { ascending: false });
  const chart = ms.length > 1 ? (main.endsWith("rate") ? lineChart({ labels: ms.map((r) => monthLabel(r.month)), series: [{ values: ms.map((r) => +r.value), color: color(c.key) }], lmax: Math.ceil(Math.max(...ms.map((r) => +r.value)) * 1.2), lunit: "%" })
    : barChart({ labels: ms.map((r) => monthLabel(r.month)), values: ms.map((r) => +r.value), colorV: color(c.key), max: Math.max(...ms.map((r) => +r.value).filter((v, i, a) => c.key !== "blog" || i > 0)) * 1.15 })) : `<p class="muted">월별 추이 데이터가 아직 없습니다. 수집 연결 후 표시됩니다.</p>`;
  return `
    <div class="row between"><h1>채널 상세</h1>
      <select id="chSel" onchange="state.ch=this.value;render()">${state.channels.map((x) => `<option value="${x.key}" ${x.key === c.key ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div>
    <div class="grid g2">
      <div class="card"><div class="row"><span class="dot" style="background:${color(c.key)}"></span><h2>${esc(c.name)}</h2><span class="pill">${c.status === "active" ? "운영 중" : "휴면"}</span></div>
        <div><b>역할</b> ${esc(c.role_desc)}</div><div><b>수집 방식</b> ${esc(c.collect_method)}</div>
        <div class="row"><a href="${esc(c.public_url)}" target="_blank" rel="noopener">공개 페이지</a>${c.public_url2 ? `<a href="${esc(c.public_url2)}" target="_blank" rel="noopener">${esc(c.public_label2)}</a>` : ""}
        ${canSeeAdminLinks(c.key) ? `<a href="${esc(c.admin_url)}" target="_blank" rel="noopener">관리자 페이지</a>` : `<span class="muted">관리자 링크는 담당 운영자에게만 표시</span>`}</div></div>
      <div class="card"><h3>${esc(METRIC_LABEL[main] || main)} 추이</h3>${chart}${c.key === "blog" ? '<div class="legend"><span>1월은 비정상 급증으로 축에서 제외</span></div>' : ""}</div>
    </div>
    ${months.length ? `<div class="tbl"><table><thead><tr><th>지표</th>${months.map((m) => `<th class="r">${monthLabel(m)}</th>`).join("")}</tr></thead><tbody>
      ${metrics.map((m) => `<tr><td>${esc(METRIC_LABEL[m] || m)}</td>${months.map((mo) => { const r = mine.find((x) => x.month === mo && x.metric === m); return `<td class="r num">${r ? (m.endsWith("rate") || m.endsWith("share") ? fmt(r.value, "%") : Number(r.value).toLocaleString("ko-KR")) + (r.is_sample ? '<br><span class="pill sample">예시</span>' : "") : ""}</td>`; }).join("")}</tr>`).join("")}
    </tbody></table></div>` : ""}
    <div class="card"><h3>이 채널 콘텐츠</h3>${contentTable(cts || [])}</div>`;
};

function contentTable(list) {
  if (!list.length) return `<p class="muted">등록된 콘텐츠가 없습니다.</p>`;
  return `<div class="tbl"><table><thead><tr><th>채널</th><th>제목</th><th>형식</th><th>게시일</th><th class="r">조회</th><th class="r">좋아요</th><th class="r">댓글</th><th class="r">공유</th><th class="r">저장</th><th class="r">참여율</th></tr></thead><tbody>
  ${list.map((c) => { const e = c.likes + c.comments + c.shares + c.saves; return `<tr><td><span class="dot" style="background:${color(c.channel_key)}"></span> ${esc(chName(c.channel_key))}</td>
    <td>${esc(c.title)} ${c.is_paid ? '<span class="pill paid">광고</span>' : ""}${c.is_sample ? ' <span class="pill sample">예시</span>' : ""}<br><span class="muted num" style="font-size:.72rem">${esc(c.source_id || "")}</span></td>
    <td>${esc(c.format)}</td><td class="num">${esc(c.published_at)}</td><td class="r num">${fmt(c.views)}</td><td class="r num">${fmt(c.likes)}</td><td class="r num">${fmt(c.comments)}</td><td class="r num">${fmt(c.shares)}</td><td class="r num">${fmt(c.saves)}</td><td class="r num">${c.views ? ((e / c.views) * 100).toFixed(2) + "%" : "—"}</td></tr>`; }).join("")}
  </tbody></table></div>`;
}

views.contents = async () => {
  const f = views.contents.f ||= { ch: "", noPaid: false };
  let q = sb.from("contents").select("*").order("views", { ascending: false });
  if (f.ch) q = q.eq("channel_key", f.ch);
  if (f.noPaid) q = q.eq("is_paid", false);
  const { data } = await q;
  return `<div class="row between"><h1>콘텐츠 성과</h1>
    <div class="row"><select onchange="views.contents.f.ch=this.value;render()"><option value="">전체 채널</option>${state.channels.map((c) => `<option value="${c.key}" ${f.ch === c.key ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
    <label class="row" style="gap:4px"><input type="checkbox" ${f.noPaid ? "checked" : ""} onchange="views.contents.f.noPaid=this.checked;render()"> 광고 제외</label></div></div>
    <p class="muted">참여율 = (좋아요+댓글+공유+저장) ÷ 조회. 광고 영상은 조회는 크지만 참여율이 낮아 따로 표시합니다.</p>
    ${contentTable(data || [])}`;
};

views.plans = async () => {
  const { data } = await sb.from("plan_proposals").select("*").order("month", { ascending: false }).order("id");
  const months = [...new Set((data || []).map((p) => p.month))];
  const m = state.planMonth || months[0];
  const list = (data || []).filter((p) => p.month === m);
  return `<div class="row between"><h1>홍보계획 제안</h1>
    <div class="row"><select onchange="state.planMonth=this.value;render()">${months.map((x) => `<option value="${x}" ${x === m ? "selected" : ""}>${x.slice(0, 4)}년 ${monthLabel(x)}</option>`).join("")}</select>
    ${canEditAny() ? `<button class="primary" onclick="editPlan(null,'${m}')">제안 추가</button>` : ""}</div></div>
    <div class="card" style="background:var(--accent-soft);border-color:transparent"><div><b>초안은 데이터에서 만들고, 승인은 운영자가 합니다.</b> 최근 3개월 채널 성과와 사업 일정을 바탕으로 매월 말 다음 달 초안을 만듭니다. 시제품에는 11월 분석 결과로 만든 2027년 1월 초안이 들어 있습니다. 승인한 제안만 캘린더로 보낼 수 있습니다.</div></div>
    <div class="grid g2">${list.map((p) => {
      const ed = Object.values(state.editing).filter((e) => e.plan_id === p.id && e.uid !== me()).map((e) => e.name);
      return `<div class="card plan" style="border-left-color:${color(p.channel_key)}">
        <div class="row between"><div class="row"><span class="dot" style="background:${color(p.channel_key)}"></span><h3>${esc(chName(p.channel_key))}</h3></div>
        <span class="pill s-${p.status}">${{ draft: "초안", approved: "승인", rejected: "반려" }[p.status]}</span></div>
        ${ed.length ? `<div class="editing">✎ ${esc(ed.join(", "))} 편집 중</div>` : ""}
        <div>${esc(p.proposal)}</div>
        <div class="muted" style="font-size:.82rem"><b>근거</b> ${esc(p.rationale)}</div>
        <div class="meta">${p.approved_by ? `승인 ${esc(nameOf(p.approved_by))} · ${fmtDT(p.approved_at)}` : `최종 수정 ${p.updated_by ? esc(nameOf(p.updated_by)) : "자동 초안"} · ${fmtDT(p.updated_at)}`}</div>
        ${canEdit(p.channel_key) ? `<div class="row"><button onclick="editPlan(${p.id})">수정</button>
          ${p.status !== "approved" ? `<button class="primary" onclick="setPlan(${p.id},'approved','${p.updated_at}')">승인</button>` : `<button onclick="planToCal(${p.id})">캘린더로 보내기</button>`}
          ${p.status === "draft" ? `<button class="ghost" onclick="setPlan(${p.id},'rejected','${p.updated_at}')">반려</button>` : ""}</div>` : ""}
      </div>`; }).join("")}</div>`;
};
window.editPlan = async (id, month) => {
  let p = { channel_key: state.channels[0].key, proposal: "", rationale: "", month };
  if (id) { const { data } = await sb.from("plan_proposals").select("*").eq("id", id).single(); p = data; }
  if (state.presence && id) state.presence.track({ name: state.profile.display_name, plan_id: id });
  openModal(`<h2>${id ? "제안 수정" : "제안 추가"}</h2>
    <label>채널<select id="pCh" ${id ? "disabled" : ""}>${state.channels.filter((c) => canEdit(c.key)).map((c) => `<option value="${c.key}" ${c.key === p.channel_key ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
    <label>제안 내용<textarea id="pPro">${esc(p.proposal)}</textarea></label>
    <label>근거<textarea id="pRat" style="min-height:60px">${esc(p.rationale || "")}</textarea></label>
    <div class="row between"><span class="muted" style="font-size:.75rem">${id ? "저장할 때 다른 운영자가 먼저 고쳤으면 알려 드립니다." : ""}</span>
    <div class="row"><button value="cancel">취소</button><button type="button" class="primary" onclick="savePlan(${id || "null"},'${p.updated_at || ""}','${p.month}')">저장</button></div></div>`);
};
window.savePlan = async (id, ver, month) => {
  const body = { proposal: $("#pPro").value.trim(), rationale: $("#pRat").value.trim() };
  if (!body.proposal) return toast("제안 내용을 입력하세요");
  if (!id) {
    const { error } = await sb.from("plan_proposals").insert({ ...body, month, channel_key: $("#pCh").value, created_by: me(), updated_by: me() });
    if (error) return toast(`저장 실패: ${error.message}`);
  } else {
    const { data, error } = await sb.from("plan_proposals").update(body).eq("id", id).eq("updated_at", ver).select();
    if (error) return toast(`저장 실패: ${error.message}`);
    if (!data.length) { toast("다른 운영자가 먼저 수정했습니다. 최신 내용을 다시 불러옵니다"); $("#modal").close(); return render(); }
  }
  $("#modal").close(); toast("저장했습니다"); render();
};
window.setPlan = async (id, status, ver) => {
  const patch = { status, ...(status === "approved" ? { approved_by: me(), approved_at: new Date().toISOString() } : {}) };
  const { data, error } = await sb.from("plan_proposals").update(patch).eq("id", id).eq("updated_at", ver).select();
  if (error) return toast(`처리 실패: ${error.message}`);
  if (!data.length) toast("다른 운영자가 먼저 수정했습니다. 다시 확인하세요");
  else toast(status === "approved" ? "승인했습니다" : "반려했습니다");
  render();
};
window.planToCal = async (id) => {
  const { data: p } = await sb.from("plan_proposals").select("*").eq("id", id).single();
  const { error } = await sb.from("calendar_items").insert({ date: p.month, channel_key: p.channel_key, title: `[계획] ${p.proposal.slice(0, 40)}`, status: "기획", proposal_id: p.id, created_by: me() });
  if (error) return toast(`실패: ${error.message}`);
  toast(`${p.month.slice(0, 7)} 캘린더에 기획 항목을 만들었습니다`);
};

views.calendar = async () => {
  const [y, mo] = state.calMonth.split("-").map(Number);
  const first = new Date(y, mo - 1, 1), days = new Date(y, mo, 0).getDate();
  const start = `${state.calMonth}-01`, end = `${state.calMonth}-${String(days).padStart(2, "0")}`;
  const { data } = await sb.from("calendar_items").select("*").gte("date", start).lte("date", end).order("date");
  const items = data || [];
  const cells = [];
  for (let i = 0; i < first.getDay(); i++) cells.push(`<div class="d out"></div>`);
  for (let d = 1; d <= days; d++) {
    const ds = `${state.calMonth}-${String(d).padStart(2, "0")}`;
    cells.push(`<div class="d"><span class="n">${d}</span>${items.filter((i) => i.date === ds).map((i) => `<button type="button" class="it st-${i.status}" style="background:${color(i.channel_key)}" onclick="editCal(${i.id})" title="${esc(i.title)} · ${i.status}">${esc(i.title)}</button>`).join("")}</div>`);
  }
  while (cells.length % 7) cells.push(`<div class="d out"></div>`);
  const mine = state.session ? items.filter((i) => i.assignee === me()) : [];
  const nav = (k) => { const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
  return `<div class="row between"><h1>콘텐츠 캘린더</h1>
    <div class="row"><button onclick="state.calMonth='${nav(-1)}';render()">◀</button><b>${y}년 ${mo}월</b><button onclick="state.calMonth='${nav(1)}';render()">▶</button>
    ${canEditAny() ? `<button class="primary" onclick="editCal(null)">항목 추가</button>` : ""}</div></div>
    <div class="legend">${state.channels.map((c) => `<span><i style="background:${color(c.key)}"></i>${esc(c.name)}</span>`).join("")}<span>흐리게 = 게시 완료</span></div>
    <div class="cal">${["일", "월", "화", "수", "목", "금", "토"].map((w) => `<div class="h">${w}</div>`).join("")}${cells.join("")}</div>
    <div class="grid g2">
      <div class="card"><h3>진행 상태</h3><div class="row">${["기획", "제작", "검수", "게시"].map((s) => `<span class="pill s-${s}">${s} ${items.filter((i) => i.status === s).length}</span>`).join("")}</div></div>
      <div class="card"><h3>나에게 배정된 일</h3>${state.session ? (mine.length ? mine.map((i) => `<div><span class="pill s-${i.status}">${i.status}</span> ${esc(i.date.slice(5))} ${esc(i.title)}</div>`).join("") : `<p class="muted">이번 달 배정된 일이 없습니다.</p>`) : `<p class="muted">로그인하면 표시됩니다.</p>`}</div>
    </div>`;
};
window.editCal = async (id) => {
  let it = { date: `${state.calMonth}-01`, channel_key: state.channels[0].key, title: "", format: "", status: "기획", assignee: null, source_id: "" };
  if (id) { const { data } = await sb.from("calendar_items").select("*").eq("id", id).single(); it = data; }
  const editable = !id ? canEditAny() : canEdit(it.channel_key) || (me() && it.assignee === me());
  const dis = editable ? "" : "disabled";
  openModal(`<h2>${id ? "캘린더 항목" : "항목 추가"}</h2>
    <label>제목<input id="cTitle" value="${esc(it.title)}" ${dis}></label>
    <div class="row"><label style="flex:1">날짜<input id="cDate" type="date" value="${it.date}" ${dis}></label>
    <label style="flex:1">채널<select id="cCh" ${dis}>${state.channels.map((c) => `<option value="${c.key}" ${c.key === it.channel_key ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label></div>
    <div class="row"><label style="flex:1">형식<input id="cFmt" value="${esc(it.format || "")}" ${dis}></label>
    <label style="flex:1">상태<select id="cSt" ${dis}>${["기획", "제작", "검수", "게시"].map((s) => `<option ${s === it.status ? "selected" : ""}>${s}</option>`).join("")}</select></label></div>
    <div class="row"><label style="flex:1">담당자<select id="cAs" ${dis}><option value="">미지정</option>${state.profiles.map((p) => `<option value="${p.id}" ${p.id === it.assignee ? "selected" : ""}>${esc(p.display_name)}</option>`).join("")}</select></label>
    <label style="flex:1">원천 콘텐츠 ID<input id="cSrc" value="${esc(it.source_id || "")}" ${dis}></label></div>
    ${!state.session ? `<p class="muted" style="margin:0">수정하려면 로그인하세요.</p>` : !editable ? `<p class="muted" style="margin:0">이 채널의 담당 운영자나 배정된 담당자만 수정할 수 있습니다.</p>` : ""}
    <div class="row between">${id && canEdit(it.channel_key) ? `<button type="button" class="ghost" onclick="delCal(${id})">삭제</button>` : "<span></span>"}
    <div class="row"><button value="cancel">닫기</button>${editable ? `<button type="button" class="primary" onclick="saveCal(${id || "null"})">저장</button>` : ""}</div></div>`);
};
window.saveCal = async (id) => {
  const body = { title: $("#cTitle").value.trim(), date: $("#cDate").value, channel_key: $("#cCh").value, format: $("#cFmt").value.trim(), status: $("#cSt").value, assignee: $("#cAs").value || null, source_id: $("#cSrc").value.trim() || null };
  if (!body.title || !body.date) return toast("제목과 날짜를 입력하세요");
  const { error } = id ? await sb.from("calendar_items").update(body).eq("id", id) : await sb.from("calendar_items").insert({ ...body, created_by: me() });
  if (error) return toast(`저장 실패: ${error.message}`);
  $("#modal").close(); toast("저장했습니다"); render();
};
window.delCal = async (id) => {
  if (!window.confirm("이 항목을 삭제할까요? 변경 이력에는 남습니다.")) return;
  const { error } = await sb.from("calendar_items").delete().eq("id", id);
  if (error) return toast(`삭제 실패: ${error.message}`);
  $("#modal").close(); toast("삭제했습니다"); render();
};

views.inbox = async () => {
  if (!state.session) return `<h1>소통함</h1>` + needLogin("소통함");
  const f = views.inbox.f ||= { st: "미응답" };
  let q = sb.from("inbox_items").select("*").order("received_at", { ascending: true });
  if (f.st) q = q.eq("status", f.st);
  const { data } = await q;
  return `<div class="row between"><h1>소통함</h1>
    <select onchange="views.inbox.f.st=this.value;render()">${["", "미응답", "처리중", "응답완료"].map((s) => `<option value="${s}" ${f.st === s ? "selected" : ""}>${s || "전체"}</option>`).join("")}</select></div>
    <p class="muted">유튜브·인스타·페북·블로그 댓글과 DM을 한곳에 모읍니다. 답글은 각 플랫폼에서 쓰고, 여기서는 담당자와 처리 상태를 관리합니다. 문의는 48시간 안에 답하는 것이 목표입니다. 작성자 정보는 저장하지 않습니다. 지금은 관리자 화면에서 수집한 실제 댓글이며, API를 연결하면 자동으로 들어옵니다.</p>
    <div class="tbl"><table><thead><tr><th>채널</th><th>구분</th><th>콘텐츠</th><th>내용</th><th>받은 시각</th><th>상태</th><th>담당</th><th></th></tr></thead><tbody>
    ${(data || []).map((i) => { const ok = canEdit(i.channel_key) || i.assignee === me(); const late = i.status !== "응답완료" && Date.now() - new Date(i.received_at) > 48 * 36e5;
      const c = state.channels.find((x) => x.key === i.channel_key);
      return `<tr><td><span class="dot" style="background:${color(i.channel_key)}"></span> ${esc(chName(i.channel_key))}</td><td>${esc(i.kind)}<br><span class="pill ${i.category === "문의" ? "s-미응답" : ""}">${esc(i.category || "의견")}</span></td><td>${esc(i.content_title || "—")}</td>
      <td>${esc(i.body)}${i.is_sample ? ' <span class="pill sample">예시</span>' : ""}</td>
      <td class="num">${ago(i.received_at)}${late ? ' <span class="pill s-미응답">48h 초과</span>' : ""}</td>
      <td>${ok ? `<select onchange="setInbox(${i.id},{status:this.value})">${["미응답", "처리중", "응답완료"].map((s) => `<option ${s === i.status ? "selected" : ""}>${s}</option>`).join("")}</select>` : `<span class="pill s-${i.status}">${i.status}</span>`}</td>
      <td>${canEdit(i.channel_key) ? `<select onchange="setInbox(${i.id},{assignee:this.value||null})"><option value="">미지정</option>${state.profiles.filter((p) => ["admin", "operator"].includes(p.role)).map((p) => `<option value="${p.id}" ${p.id === i.assignee ? "selected" : ""}>${esc(p.display_name)}</option>`).join("")}</select>` : esc(nameOf(i.assignee))}</td>
      <td>${canSeeAdminLinks(i.channel_key) && c ? `<a href="${esc(c.admin_url)}" target="_blank" rel="noopener">답글 쓰기</a>` : ""}</td></tr>`; }).join("") || `<tr><td colspan="8" class="muted">해당 상태의 항목이 없습니다.</td></tr>`}
    </tbody></table></div>`;
};
window.setInbox = async (id, patch) => {
  if (patch.status === "응답완료") Object.assign(patch, { handled_by: me(), handled_at: new Date().toISOString() });
  const { error } = await sb.from("inbox_items").update(patch).eq("id", id);
  if (error) return toast(`처리 실패: ${error.message}`);
  toast("반영했습니다"); refreshBadge(); render();
};

views.links = async () => `
  <h1>채널 바로가기</h1>
  <p class="muted">비밀번호는 저장하지 않습니다. 관리자 페이지는 각자 플랫폼에 초대된 본인 계정으로 로그인합니다. 관리자 링크는 해당 채널 담당 운영자와 관리자에게만 보입니다.</p>
  <div class="tbl"><table><thead><tr><th>채널</th><th>상태</th><th>역할</th><th>공개 페이지</th><th>관리자 페이지</th><th>수집 방식</th><th>접근 계정</th></tr></thead><tbody>
  ${(state.allChannels || state.channels).map((c) => `<tr><td><span class="dot" style="background:${color(c.key)}"></span> <b>${esc(c.name)}</b></td><td><span class="pill">${c.key === "homepage" ? "링크만" : c.status === "active" ? "운영 중" : "휴면"}</span></td><td>${esc(c.role_desc)}</td>
    <td><a href="${esc(c.public_url)}" target="_blank" rel="noopener">열기</a>${c.public_url2 ? `<br><a href="${esc(c.public_url2)}" target="_blank" rel="noopener">${esc(c.public_label2)}</a>` : ""}</td>
    <td>${canSeeAdminLinks(c.key) ? `<a href="${esc(c.admin_url)}" target="_blank" rel="noopener">관리자</a>` : `<span class="muted">권한 필요</span>`}</td><td>${esc(c.collect_method)}</td><td>${esc(c.admin_note)}</td></tr>`).join("")}
  </tbody></table></div>`;

views.admin = async () => {
  if (!state.session) return `<h1>운영자·이력</h1>` + needLogin("운영자 관리와 변경 이력");
  const isAdmin = role() === "admin";
  let audit = [];
  if (["admin", "operator", "viewer"].includes(role())) { const { data } = await sb.from("audit_log").select("*").order("at", { ascending: false }).limit(60); audit = data || []; }
  const TBL = { plan_proposals: "홍보계획", calendar_items: "캘린더", inbox_items: "소통함", requests: "홍보 요청", profiles: "운영자", data_uploads: "데이터 업로드" };
  const ACT = { INSERT: "추가", UPDATE: "수정", DELETE: "삭제" };
  return `<h1>운영자·이력</h1>
    <div class="card"><h3>역할별 권한</h3><div class="tbl"><table><thead><tr><th>역할</th><th>지표</th><th>계획 작성·승인</th><th>캘린더</th><th>소통함</th><th>관리자 링크</th><th>운영자 관리</th></tr></thead><tbody>
      <tr><td>관리자</td><td>전체</td><td>전체</td><td>전체</td><td>전체</td><td>전체</td><td>○</td></tr>
      <tr><td>채널 운영자</td><td>전체</td><td>담당 채널</td><td>담당 채널</td><td>담당 채널</td><td>담당 채널</td><td>—</td></tr>
      <tr><td>부서 기여자</td><td>전체</td><td>—</td><td>열람</td><td>배정 건</td><td>—</td><td>—</td></tr>
      <tr><td>외부 협력</td><td>전체</td><td>—</td><td>배정 건만</td><td>배정 건</td><td>—</td><td>—</td></tr>
      <tr><td>열람자</td><td>전체</td><td>—</td><td>열람</td><td>열람</td><td>—</td><td>—</td></tr>
    </tbody></table></div><p class="muted" style="margin:0;font-size:.78rem">채널 운영자의 담당 채널을 비워 두면 모든 채널을 담당합니다. 권한은 화면뿐 아니라 데이터베이스(RLS)에서 강제됩니다.</p></div>
    <div class="card"><h3>운영자 ${state.profiles.length}명</h3><div class="tbl"><table><thead><tr><th>이름</th><th>이메일</th><th>부서</th><th>역할</th><th>담당 채널</th><th>가입</th></tr></thead><tbody>
      ${state.profiles.map((p) => `<tr><td>${esc(p.display_name)}${p.id === me() ? " (나)" : ""}</td><td>${esc(p.email || "")}</td><td>${esc(p.dept || "")}</td>
      <td>${isAdmin && p.id !== me() ? `<select onchange="setProfile('${p.id}',{role:this.value})">${Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}" ${k === p.role ? "selected" : ""}>${v}</option>`).join("")}</select>` : ROLE_LABEL[p.role]}</td>
      <td>${p.role === "operator" ? (isAdmin ? `<button onclick="editChannels('${p.id}')">${p.channels.length ? p.channels.map(chName).join(", ") : "전체"}</button>` : (p.channels.length ? p.channels.map(chName).join(", ") : "전체")) : "—"}</td>
      <td class="num">${fmtDT(p.created_at)}</td></tr>`).join("")}
    </tbody></table></div>${isAdmin ? `<p class="muted" style="margin:0;font-size:.78rem">새 운영자는 로그인 화면에서 가입하면 열람자로 추가되고, 여기서 역할을 바꿔 줍니다.</p>` : ""}</div>
    <div class="card"><h3>변경 이력 (최근 60건, 수정·삭제 불가)</h3>${audit.length ? `<div class="tbl"><table><thead><tr><th>시각</th><th>누가</th><th>무엇을</th><th>내용</th></tr></thead><tbody>
      ${audit.map((a) => `<tr><td class="num">${fmtDT(a.at)}</td><td>${esc(a.actor_name || "시스템")}</td><td>${TBL[a.table_name] || a.table_name} #${esc(a.row_id)} ${ACT[a.action]}</td>
      <td class="muted" style="font-size:.75rem">${esc(Object.entries(a.summary || {}).filter(([k]) => !["id", "created_by", "updated_at", "updated_by"].includes(k)).slice(0, 4).map(([k, v]) => `${k}: ${typeof v === "string" ? v.slice(0, 40) : JSON.stringify(v)}`).join(" · "))}</td></tr>`).join("")}
    </tbody></table></div>` : `<p class="muted">아직 기록이 없습니다. 계획·캘린더·소통함을 바꾸면 여기에 남습니다.</p>`}</div>`;
};
window.setProfile = async (id, patch) => {
  const { error } = await sb.from("profiles").update(patch).eq("id", id);
  if (error) return toast(`실패: ${error.message}`);
  toast("반영했습니다"); await loadProfile(); render();
};
window.editChannels = (id) => {
  const p = state.profiles.find((x) => x.id === id);
  openModal(`<h2>${esc(p.display_name)} 담당 채널</h2><p class="muted" style="margin:0">아무것도 고르지 않으면 모든 채널을 담당합니다.</p>
    <div class="row">${state.channels.map((c) => `<label class="row" style="gap:4px;flex-direction:row"><input type="checkbox" name="pc" value="${c.key}" ${p.channels.includes(c.key) ? "checked" : ""}> ${esc(c.name)}</label>`).join("")}</div>
    <div class="row" style="justify-content:flex-end"><button value="cancel">취소</button><button type="button" class="primary" onclick="setProfile('${id}',{channels:[...document.querySelectorAll('input[name=pc]:checked')].map(x=>x.value)});document.querySelector('#modal').close()">저장</button></div>`);
};

/* ---------- router ---------- */
async function render() {
  const v = (location.hash.slice(1) || "overview");
  const key = views[v] ? v : "overview";
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.v === key));
  renderTop();
  if (!state.session) {
    $("#view").innerHTML = `<section class="landing">
      <div class="tile hero">
        <p class="hero-line">경기콘텐츠진흥원의 모든 홍보채널을 한 화면에서 봅니다.</p>
        <div class="signal" aria-hidden="true">${["newsletter", "youtube", "instagram", "facebook", "blog"].map((c, i) => `<span class="seg" style="--w:${[18, 28, 22, 20, 12][i]}%;--tc:${color(c)}"></span>`).join("")}</div>
        <p class="hero-note">뉴스레터, 유튜브, 인스타그램, 페이스북, 블로그의 성과와 홍보계획, 콘텐츠 캘린더, 소통함을 함께 관리합니다.</p>
        <div><button class="primary" style="background:#fff;color:var(--main);border-color:#fff" onclick="openLogin()">운영자 로그인</button></div>
      </div>
      <div class="tile landing-side"><h3>처음 쓰시나요?</h3>
        <p style="margin:0">로그인 창에서 <b>처음이면 가입</b>을 누르고, 확인 메일의 링크를 누른 뒤 로그인하세요. 가입하면 열람자로 시작하고 관리자가 역할을 정해 줍니다.</p></div>
    </section>`;
    return;
  }
  try { $("#view").innerHTML = await views[key](); }
  catch (e) { console.error(e); $("#view").innerHTML = `<div class="card"><h3>데이터를 불러오지 못했습니다</h3><p class="muted">${esc(e.message)}. 네트워크를 확인하고 새로고침하세요.</p></div>`; }
}
window.render = render;
window.state = state;
window.views = views;

function setupRealtime() {
  let t;
  const again = () => { clearTimeout(t); t = setTimeout(() => { refreshBadge(); const v = location.hash.slice(1) || "overview"; if (["plans", "calendar", "inbox", "overview", "admin"].includes(v) && !$("#modal").open) render(); }, 400); };
  sb.channel("db-changes")
    .on("postgres_changes", { event: "*", schema: "public", table: "plan_proposals" }, again)
    .on("postgres_changes", { event: "*", schema: "public", table: "calendar_items" }, again)
    .on("postgres_changes", { event: "*", schema: "public", table: "inbox_items" }, again)
    .subscribe();
}
function setupPresence() {
  if (state.presence) { sb.removeChannel(state.presence); state.presence = null; state.editing = {}; }
  if (!state.profile) return;
  const ch = sb.channel("plan-editing", { config: { presence: { key: me() } } });
  ch.on("presence", { event: "sync" }, () => {
    const s = ch.presenceState(); state.editing = {};
    Object.entries(s).forEach(([uid, metas]) => { const m = metas[metas.length - 1]; if (m?.plan_id) state.editing[uid] = { uid, name: m.name, plan_id: m.plan_id }; });
    if ((location.hash.slice(1) === "plans") && !$("#modal").open) render();
  }).subscribe(async (st) => { if (st === "SUBSCRIBED") await ch.track({ name: state.profile.display_name, plan_id: null }); });
  state.presence = ch;
}

(async function init() {
  const { data } = await sb.auth.getSession();
  state.session = data.session;
  const loadAll = async () => {
    state.channels = []; state.allChannels = [];
    if (!state.session) return true;
    try { await loadChannels(); await loadProfile(); return true; }
    catch (e) { $("#view").innerHTML = `<div class="card"><h3>서버에 연결하지 못했습니다</h3><p class="muted">${esc(e.message)}</p></div>`; return false; }
  };
  if (!(await loadAll())) return;
  sb.auth.onAuthStateChange(async (event, session) => {
    if (event === "PASSWORD_RECOVERY" && !$("#modal").open) setTimeout(() => { if (!$("#modal").open) window.openNewPassword(); }, 300);
    if ((session?.user?.id || null) === (state.session?.user?.id || null)) { state.session = session; return; }
    state.session = session; await loadAll(); setupPresence(); refreshBadge(); render();
  });
  window.addEventListener("hashchange", render);
  setupRealtime(); setupPresence(); refreshBadge(); render();
  if (IS_RECOVERY && state.session) { history.replaceState(null, "", location.pathname + "#overview"); window.openNewPassword(); }
})();
