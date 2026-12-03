/* 데이터 업로드: API가 없거나 아직 연결하지 않은 채널의 통계 파일·수기 입력 */

const UP_METRICS = {
  homepage: ["views", "visitors"],
  newsletter: ["sends", "open_rate", "click_rate", "subscribers", "unsubscribes"],
  youtube: ["views", "subscribers", "watch_hours"],
  instagram: ["views", "follows_net", "interactions", "paid_share"],
  facebook: ["views", "follows_net", "interactions", "paid_share"],
  blog: ["views", "visitors", "revisit_rate", "search_share"],
  kakao: ["friends", "friends_net", "message_sends", "message_clicks"],
  x: ["followers", "posts", "impressions"],
};
Object.assign(METRIC_LABEL, {
  unsubscribes: "수신거부", watch_hours: "시청 시간(시간)", friends: "친구 수", friends_net: "친구 증감",
  message_sends: "메시지 발송", message_clicks: "메시지 클릭", followers: "팔로워", posts: "게시물 수", impressions: "노출수",
});
const RATE = new Set(["open_rate", "click_rate", "revisit_rate", "search_share", "paid_share"]);
const SNAPSHOT = new Set(["subscribers", "friends", "followers"]);
const up = { ch: "blog", file: null, rows: null, header: null, preset: null, result: null, map: {}, dateCol: null };

/* ---------- 파싱 도우미 ---------- */
const toNum = (v) => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/[,%\s"]/g, ""));
  return Number.isFinite(n) ? n : null;
};
function toMonth(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" && v > 20000 && v < 80000) { // 엑셀 날짜 일련번호
    const d = new Date(Math.round((v - 25569) * 864e5));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
  }
  const m = String(v).match(/(20\d{2})\D{0,3}(\d{1,2})/);
  if (!m || +m[2] < 1 || +m[2] > 12) return null;
  return `${m[1]}-${m[2].padStart(2, "0")}-01`;
}
async function readFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".txt")) {
    const buf = await file.arrayBuffer();
    let text = new TextDecoder("utf-8").decode(buf);
    if (text.includes("�")) text = new TextDecoder("euc-kr").decode(buf); // 엑셀에서 저장한 CSV
    const wb = XLSX.read(text.replace(/^﻿/, ""), { type: "string", raw: true });
    return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" });
  }
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" });
}

/* 스티비 '기간별 통계' CSV: '월간' 구역을 읽는다 */
function parseStibee(rows) {
  const i = rows.findIndex((r) => String(r[0]).trim() === "월간");
  if (i < 0) return null;
  const head = rows[i + 1] || [];
  const months = head.slice(1).map(toMonth);
  const MAP = { "발송성공": "sends", "오픈율": "open_rate", "클릭률": "click_rate", "구독자": "subscribers", "수신거부": "unsubscribes" };
  const out = [];
  for (let r = i + 2; r < rows.length && String(rows[r][0]).trim(); r++) {
    const metric = MAP[String(rows[r][0]).trim()];
    if (!metric) continue;
    rows[r].slice(1).forEach((v, k) => { const n = toNum(v); if (months[k] && n !== null) out.push({ month: months[k], metric, value: n }); });
  }
  return out.length ? out : null;
}

/* 일반 표: 날짜 열 + 지표 열을 월별로 모은다 */
function aggregate(rows, dateCol, map) {
  const acc = {};
  rows.forEach((r) => {
    const mo = toMonth(r[dateCol]); if (!mo) return;
    Object.entries(map).forEach(([col, metric]) => {
      if (!metric) return; const n = toNum(r[col]); if (n === null) return;
      const k = `${mo}|${metric}`; const a = (acc[k] ||= { month: mo, metric, sum: 0, n: 0, last: null, lastKey: "" });
      a.sum += n; a.n += 1;
      const key = String(r[dateCol]); if (key >= a.lastKey) { a.last = n; a.lastKey = key; }
    });
  });
  return Object.values(acc).map((a) => ({ month: a.month, metric: a.metric,
    value: RATE.has(a.metric) ? +(a.sum / a.n).toFixed(2) : SNAPSHOT.has(a.metric) ? a.last : a.sum }))
    .sort((x, y) => x.month.localeCompare(y.month) || x.metric.localeCompare(y.metric));
}
function guessMetric(h, ch) {
  const s = String(h).replace(/\s/g, "");
  const rules = [[/조회|페이지뷰|pv/i, "views"], [/순방문|방문자|uv/i, "visitors"], [/재방문/, "revisit_rate"], [/오픈율/, "open_rate"], [/클릭률/, "click_rate"],
    [/발송성공|발송수/, "sends"], [/구독자/, "subscribers"], [/수신거부/, "unsubscribes"], [/친구.*증감|친구추가/, "friends_net"], [/친구/, "friends"],
    [/메시지.*클릭/, "message_clicks"], [/메시지.*발송|발송/, "message_sends"], [/팔로워/, "followers"], [/노출|impression/i, "impressions"]];
  const hit = rules.find(([re]) => re.test(s));
  return hit && UP_METRICS[ch].includes(hit[1]) ? hit[1] : "";
}

/* ---------- 화면 ---------- */
views.uploads = async () => {
  if (!state.session) return `<h1>데이터 업로드</h1>` + needLogin("데이터 업로드");
  const editable = state.channels.filter((c) => canEdit(c.key));
  if (!editable.length) return `<h1>데이터 업로드</h1><div class="card locked"><h3>업로드 권한이 없습니다</h3><p>채널 운영자나 관리자만 올릴 수 있습니다. 관리자에게 역할 변경을 요청하세요.</p></div>`;
  if (!editable.some((c) => c.key === up.ch)) up.ch = editable[0].key;
  const { data: logs } = await sb.from("data_uploads").select("*").order("uploaded_at", { ascending: false }).limit(20);
  const st = (await sb.rpc("stibee_status")).data;
  const chOpts = (sel) => editable.map((c) => `<option value="${c.key}" ${c.key === sel ? "selected" : ""}>${esc(c.name)}</option>`).join("");
  const mOpts = (ch, sel) => `<option value="">가져오지 않음</option>` + UP_METRICS[ch].map((m) => `<option value="${m}" ${m === sel ? "selected" : ""}>${esc(METRIC_LABEL[m] || m)}</option>`).join("");

  let mapping = "";
  if (up.rows && !up.preset) {
    const cols = up.header.map((h, i) => ({ h: String(h || `열 ${i + 1}`), i }));
    mapping = `<div class="card"><h3>열 연결</h3>
      <p class="muted small" style="margin:0">날짜가 든 열과, 대시보드 지표로 가져올 열을 고르세요. 일별 자료는 월별로 합칩니다. 비율은 평균, 구독자·친구·팔로워 같은 누적 수치는 그달 마지막 값을 씁니다. 순방문자를 일별 파일로 올리면 일별 합계가 되어 월 순방문자보다 커지니, 가능하면 월간으로 내려받으세요.</p>
      <label>날짜 열<select id="upDate" onchange="up.dateCol=+this.value;upCompute()">${cols.map((c) => `<option value="${c.i}" ${c.i === up.dateCol ? "selected" : ""}>${esc(c.h)}</option>`).join("")}</select></label>
      <div class="tbl"><table><thead><tr><th>파일의 열</th><th>예시 값</th><th>대시보드 지표</th></tr></thead><tbody>
      ${cols.filter((c) => c.i !== up.dateCol).map((c) => `<tr><td>${esc(c.h)}</td><td class="muted">${esc(String(up.rows[0]?.[c.i] ?? "")).slice(0, 24)}</td><td><select onchange="up.map[${c.i}]=this.value;upCompute()">${mOpts(up.ch, up.map[c.i] || "")}</select></td></tr>`).join("")}
      </tbody></table></div></div>`;
  }
  const res = up.result;
  const preview = res ? `<div class="card"><div class="row between"><h3>저장할 내용 ${res.length}건</h3>
      <div class="row"><button onclick="upReset()">취소</button><button class="primary" ${res.length ? "" : "disabled"} onclick="upSave()">${esc(chName(up.ch))}에 저장</button></div></div>
      ${up.preset ? `<p class="muted small" style="margin:0">${esc(up.preset)} 형식으로 읽었습니다.</p>` : ""}
      ${res.length ? `<div class="tbl"><table><thead><tr><th>월</th><th>지표</th><th class="r">값</th></tr></thead><tbody>
      ${res.slice(0, 60).map((r) => `<tr><td class="num">${r.month.slice(0, 7)}</td><td>${esc(METRIC_LABEL[r.metric] || r.metric)}</td><td class="r num">${RATE.has(r.metric) ? r.value + "%" : Number(r.value).toLocaleString("ko-KR")}</td></tr>`).join("")}
      </tbody></table></div>${res.length > 60 ? `<p class="muted small">외 ${res.length - 60}건</p>` : ""}
      <p class="muted small" style="margin:0">같은 달·같은 지표의 기존 값은 이 값으로 바뀝니다. 바뀐 내용은 업로드 이력에 남습니다.</p>`
      : `<p class="muted">가져올 값이 없습니다. 날짜 열과 지표 열을 확인하세요.</p>`}</div>` : "";

  return `<header class="page-h"><h1>데이터 업로드</h1><p class="muted">공식 API가 없거나 아직 연결하지 않은 채널의 통계를 파일이나 직접 입력으로 넣습니다.</p></header>
    <div class="grid g2">
      <div class="card"><h3>파일 올리기</h3>
        <label>채널<select id="upCh" onchange="up.ch=this.value;upReset()">${chOpts(up.ch)}</select></label>
        <label>통계 파일 (CSV, XLSX)<input id="upFile" type="file" accept=".csv,.txt,.xlsx,.xls" onchange="upLoad(this.files[0])"></label>
        <p class="muted small" style="margin:0">${{
          blog: "블로그 관리 → 내 블로그 통계 → 지표 다운로드에서 받은 엑셀을 올리세요.",
          newsletter: "스티비 → 통계 → 기간별 통계에서 내려받은 CSV는 자동으로 읽습니다.",
          kakao: "카카오톡 채널 관리자센터 → 통계에서 받은 파일을 올리세요. 사내망에서 막히면 외부망에서 받아 오세요.",
          instagram: "Meta 비즈니스 스위트 → 인사이트 → 데이터 내보내기 파일을 올리세요.",
          facebook: "Meta 비즈니스 스위트 → 인사이트 → 데이터 내보내기 파일을 올리세요.",
          youtube: "YouTube 스튜디오 → 분석 → 고급 모드 → 내보내기 파일을 올리세요.",
          homepage: "GA4 → 보고서 → 공유 → 파일 다운로드(CSV)를 올리세요.",
          x: "X 애널리틱스에서 내려받은 CSV를 올리세요.",
        }[up.ch] || ""}</p>
      </div>
      <div class="card"><h3>직접 입력</h3>
        <p class="muted small" style="margin:0">파일이 없는 휴면 채널이나 한두 개 값만 고칠 때 씁니다.</p>
        <label>채널<select id="mnCh" onchange="document.getElementById('mnMetric').innerHTML=UP_METRICS[this.value].map(m=>'<option value='+m+'>'+(METRIC_LABEL[m]||m)+'</option>').join('')">${chOpts(up.ch)}</select></label>
        <div class="row"><label style="flex:1">월<input id="mnMonth" type="month" value="2026-11"></label>
        <label style="flex:1">지표<select id="mnMetric">${UP_METRICS[up.ch].map((m) => `<option value="${m}">${esc(METRIC_LABEL[m] || m)}</option>`).join("")}</select></label>
        <label style="flex:1">값<input id="mnVal" inputmode="decimal" placeholder="예: 1044"></label></div>
        <div><button class="primary" onclick="upManual()">값 저장</button></div>
      </div>
    </div>
    ${mapping}${preview}
    <div class="card"><h3>업로드 이력</h3>${(logs || []).length ? `<div class="tbl"><table><thead><tr><th>시각</th><th>채널</th><th>방법</th><th>파일</th><th class="r">건수</th><th>기간</th><th>올린 사람</th></tr></thead><tbody>
      ${logs.map((l) => `<tr><td class="num">${fmtDT(l.uploaded_at)}</td><td><span class="dot" style="background:${color(l.channel_key)}"></span> ${esc(chName(l.channel_key))}</td><td>${{ file: "파일", manual: "직접 입력", api: "자동 연결" }[l.method]}</td><td>${esc(l.filename || "")}${l.preset ? `<br><span class="muted small">${esc(l.preset)}</span>` : ""}</td><td class="r num">${l.row_count}</td><td class="num">${esc(l.months || "")}</td><td>${l.uploaded_by ? esc(nameOf(l.uploaded_by)) : "예약 실행"}</td></tr>`).join("")}
    </tbody></table></div>` : `<p class="muted">아직 올린 기록이 없습니다.</p>`}</div>
    <div class="card" id="stibeeCard"><div class="row between"><h3>뉴스레터 자동 연결 (스티비 API)</h3>${st ? `<span class="pill ${st.has_key ? "s-approved" : "s-draft"}">${st.has_key ? "키 등록됨" : "키 미등록"}</span>` : ""}</div>
      <p style="margin:0">매일 새벽 3시에 스티비에서 이메일별 발송·오픈·클릭·수신거부와 현재 구독자 수를 가져와 월별 지표로 저장합니다. 이메일별 성과는 콘텐츠 성과 화면에 들어갑니다.</p>
      ${st ? `<p class="muted small" style="margin:0">${st.has_key ? `키 등록 ${fmtDT(st.key_updated_at)}` : "아직 키가 없습니다"} · 마지막 가져오기 ${st.last_sync ? fmtDT(st.last_sync) : "없음"}</p>` : ""}
      ${role() === "admin" ? `<details${st && !st.has_key ? " open" : ""}><summary>API 키 ${st?.has_key ? "바꾸기" : "등록하기"}</summary>
        <ol class="small" style="margin:8px 0;padding-left:18px"><li>스티비 → 워크스페이스 설정 → API 키 → 새로 만들기</li><li>만든 키를 아래에 붙여넣고 저장합니다. 2025년 1월 21일 이전에 만든 키는 쓸 수 없습니다.</li></ol>
        <div class="row"><input id="stKey" type="password" autocomplete="off" placeholder="스티비 API 키" style="flex:1;min-width:220px"><button class="primary" onclick="stSaveKey()">키 저장</button></div>
        <p class="muted small" style="margin:6px 0 0">저장한 키는 서버에만 보관되고 화면이나 다른 운영자에게 다시 보이지 않습니다.</p></details>` : `<p class="muted small" style="margin:0">API 키 등록은 관리자만 할 수 있습니다.</p>`}
      ${canEdit("newsletter") ? `<div class="row"><button onclick="stSync(this)" ${st?.has_key ? "" : "disabled"}>지금 가져오기</button><span id="stMsg" class="muted small"></span></div>` : ""}
    </div>`;
};

window.upReset = () => { Object.assign(up, { file: null, rows: null, header: null, preset: null, result: null, map: {}, dateCol: null }); render(); };
window.upLoad = async (file) => {
  if (!file) return;
  if (typeof XLSX === "undefined") return toast("파일 읽기 도구를 불러오지 못했습니다. 새로고침 후 다시 시도하세요");
  try {
    const rows = (await readFile(file)).filter((r) => r.some((v) => String(v).trim() !== ""));
    up.file = file.name;
    const st = up.ch === "newsletter" ? parseStibee(rows) : null;
    if (st) { Object.assign(up, { rows, header: null, preset: "스티비 기간별 통계", result: st }); return render(); }
    const hi = rows.findIndex((r) => r.filter((v) => String(v).trim()).length >= 2);
    const header = rows[hi] || [];
    const body = rows.slice(hi + 1);
    const dateCol = Math.max(0, header.findIndex((h, i) => /날짜|일자|기간|date|월/i.test(String(h)) || body.slice(0, 5).some((r) => toMonth(r[i]))));
    const map = {}; header.forEach((h, i) => { if (i !== dateCol) map[i] = guessMetric(h, up.ch); });
    Object.assign(up, { rows: body, header, preset: null, dateCol, map });
    upCompute();
  } catch (e) { console.error(e); toast(`파일을 읽지 못했습니다: ${e.message}`); }
};
window.upCompute = () => { up.result = aggregate(up.rows, up.dateCol, up.map); render(); };
window.upSave = async () => {
  const rows = up.result.map((r) => ({ channel_key: up.ch, month: r.month, metric: r.metric, value: r.value, is_sample: false, source: `파일 업로드 (${up.file})` }));
  const { error } = await sb.from("channel_monthly").upsert(rows, { onConflict: "channel_key,month,metric" });
  if (error) return toast(`저장하지 못했습니다: ${error.message}`);
  const ms = [...new Set(rows.map((r) => r.month.slice(0, 7)))].sort();
  await sb.from("data_uploads").insert({ channel_key: up.ch, method: "file", filename: up.file, preset: up.preset, row_count: rows.length, months: ms.length > 1 ? `${ms[0]} ~ ${ms.at(-1)}` : ms[0], uploaded_by: me() });
  toast(`${chName(up.ch)}에 ${rows.length}건을 저장했습니다`); upReset();
};
window.upManual = async () => {
  const ch = $("#mnCh").value, month = `${$("#mnMonth").value}-01`, metric = $("#mnMetric").value, value = toNum($("#mnVal").value);
  if (!$("#mnMonth").value || value === null) return toast("월과 숫자 값을 입력하세요");
  const { error } = await sb.from("channel_monthly").upsert({ channel_key: ch, month, metric, value, is_sample: false, source: "직접 입력" }, { onConflict: "channel_key,month,metric" });
  if (error) return toast(`저장하지 못했습니다: ${error.message}`);
  await sb.from("data_uploads").insert({ channel_key: ch, method: "manual", row_count: 1, months: month.slice(0, 7), preset: METRIC_LABEL[metric] || metric, uploaded_by: me() });
  toast(`${chName(ch)} ${METRIC_LABEL[metric] || metric} 값을 저장했습니다`); render();
};
window.up = up;
window.UP_METRICS = UP_METRICS;

window.stSaveKey = async () => {
  const k = $("#stKey").value.trim();
  if (k.length < 10) return toast("스티비 API 키를 붙여넣으세요");
  const { error } = await sb.rpc("set_stibee_key", { p_key: k });
  if (error) return toast(`키를 저장하지 못했습니다: ${error.message}`);
  toast("API 키를 저장했습니다. 지금 가져오기로 연결을 확인하세요"); render();
};
window.stSync = async (btn) => {
  btn.disabled = true; $("#stMsg").textContent = "스티비에서 가져오는 중입니다. 1분 정도 걸릴 수 있습니다";
  const { data, error } = await sb.functions.invoke("stibee-sync", { body: {} });
  let msg = data?.error;
  if (error) { try { msg = (await error.context.json()).error; } catch { msg = error.message; } }
  btn.disabled = false;
  if (msg) { $("#stMsg").textContent = msg; return toast(msg); }
  toast(data.message || `이메일 ${data.emails}건, ${data.months}개월 지표를 가져왔습니다`); render();
};
