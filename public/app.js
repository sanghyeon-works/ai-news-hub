const state = { category: 'all', source: 'all', q: '' };
let categories = [];
let sources = [];

const $ = (sel) => document.querySelector(sel);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}

function timeAgo(epoch) {
  if (!epoch) return '';
  const diff = Date.now() - epoch;
  const m = Math.floor(diff / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}일 전`;
  return new Date(epoch).toLocaleDateString('ko-KR');
}

function toast(msg, ms = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (el.hidden = true), ms);
}

// ── 상태줄 + 수집 로그 ──
async function loadStatus() {
  try {
    const s = await (await fetch('/api/status')).json();
    const human = { '0 */2 * * *': '2시간마다' }[s.cron] || s.cron;
    const last = s.lastRun?.finished_at ? timeAgo(s.lastRun.finished_at) : '아직 없음';
    $('#statusline').textContent = `전체 ${s.total.toLocaleString()}건 · 자동수집 ${human} · 마지막 ${last}`;

    const rb = $('#runbox');
    if (s.lastRun) {
      const r = s.lastRun;
      const rows = (r.detail || [])
        .map((d) =>
          `<div class="rrow"><span>${esc(d.name)}</span>` +
          (d.ok
            ? `<span class="ok">+${d.new}</span>`
            : `<span class="err" title="${esc(d.error)}">실패</span>`) +
          `</div>`
        )
        .join('');
      rb.innerHTML =
        `<div class="rrow"><strong>마지막 수집</strong><span>${r.finished_at ? new Date(r.finished_at).toLocaleString('ko-KR') : '진행 중'}</span></div>` +
        `<div class="rrow"><span>신규</span><span>${r.new_count ?? 0}건</span></div>` +
        (s.summary?.enabled
          ? `<div class="rrow"><span>AI 요약</span><span>${s.summary.done ?? 0}건 완료 · 대기 ${s.summary.pending ?? 0}</span></div>`
          : '') +
        rows;
    }
  } catch (e) {
    $('#statusline').textContent = '상태를 불러오지 못했습니다.';
  }
}

// ── 소스/카테고리 ──
async function loadSources() {
  const data = await (await fetch('/api/sources')).json();
  sources = data.sources;
  categories = data.categories;
  renderTabs();
  renderSourceList();
}

function renderTabs() {
  const tabs = ['all', ...categories];
  $('#tabs').innerHTML = tabs
    .map(
      (c) =>
        `<button class="tab ${state.category === c ? 'active' : ''}" data-cat="${esc(c)}">${
          c === 'all' ? '전체' : esc(c)
        }</button>`
    )
    .join('');
  $('#tabs').querySelectorAll('.tab').forEach((b) =>
    b.addEventListener('click', () => {
      state.category = b.dataset.cat;
      state.source = 'all';
      renderTabs();
      renderSourceList();
      loadItems();
    })
  );
}

function renderSourceList() {
  const list = state.category === 'all'
    ? sources
    : sources.filter((s) => s.category === state.category);

  const allRow =
    `<div class="srow ${state.source === 'all' ? 'active' : ''}" data-src="all">` +
    `<span class="dot"></span><span class="nm">전체 소스</span>` +
    `<span class="cnt">${list.reduce((a, s) => a + s.count, 0)}</span></div>`;

  const rows = list
    .map(
      (s) =>
        `<div class="srow ${s.source === s.id ? '' : ''} ${state.source === s.id ? 'active' : ''} ${s.enabled ? '' : 'off'}" data-src="${esc(s.id)}" title="${esc(s.name)}${s.enabled ? '' : ' (비활성)'}">` +
        `<span class="dot ${s.enabled ? '' : 'off'}"></span>` +
        `<span class="nm">${esc(s.name)}</span>` +
        `<span class="cnt">${s.count}</span></div>`
    )
    .join('');

  $('#sourcelist').innerHTML = allRow + rows;
  $('#sourcelist').querySelectorAll('.srow').forEach((r) =>
    r.addEventListener('click', () => {
      state.source = r.dataset.src;
      renderSourceList();
      loadItems();
    })
  );
}

// ── 피드 ──
async function loadItems() {
  const p = new URLSearchParams();
  if (state.category !== 'all') p.set('category', state.category);
  if (state.source !== 'all') p.set('source', state.source);
  if (state.q) p.set('q', state.q);
  p.set('limit', '150');

  const feed = $('#feed');
  try {
    const data = await (await fetch('/api/items?' + p)).json();
    if (!data.items.length) {
      feed.innerHTML = `<div class="empty">표시할 뉴스가 없습니다.<br/>“지금 수집”을 눌러 보세요.</div>`;
      return;
    }
    feed.innerHTML = data.items
      .map((it) => {
        const when = it.published_at || it.fetched_at;
        return (
          `<article class="card">` +
          `<div class="meta">` +
          `<span class="badge">${esc(it.source_name)}</span>` +
          `<span class="cat">${esc(it.category)}</span>` +
          `<span class="time">${timeAgo(when)}</span>` +
          `</div>` +
          `<h3><a href="${esc(it.link)}" target="_blank" rel="noopener">${esc(it.title)}</a></h3>` +
          (it.ai_summary
            ? `<div class="ai"><span class="ai-label">AI 요약</span><p>${esc(it.ai_summary)}</p></div>`
            : it.summary ? `<p>${esc(it.summary)}</p>` : '') +
          `</article>`
        );
      })
      .join('');
  } catch (e) {
    feed.innerHTML = `<div class="empty">뉴스를 불러오지 못했습니다.</div>`;
  }
}

// ── 지금 수집 ──
$('#refreshBtn').addEventListener('click', async () => {
  const btn = $('#refreshBtn');
  btn.disabled = true;
  btn.textContent = '수집 중…';
  try {
    const r = await (await fetch('/api/refresh', { method: 'POST' })).json();
    if (r.error) toast('⚠ ' + r.error);
    else toast(`✓ 신규 ${r.newCount}건 · 성공 ${r.ok} · 실패 ${r.err}`);
    await Promise.all([loadStatus(), loadSources(), loadItems()]);
  } catch (e) {
    toast('⚠ 수집 요청 실패');
  } finally {
    btn.disabled = false;
    btn.textContent = '↻ 지금 수집';
  }
});

// ── 검색 (디바운스) ──
let st;
$('#search').addEventListener('input', (e) => {
  clearTimeout(st);
  st = setTimeout(() => {
    state.q = e.target.value.trim();
    loadItems();
  }, 300);
});

// 초기 로드 + 60초마다 상태 갱신
(async function init() {
  await loadSources();
  await Promise.all([loadStatus(), loadItems()]);
  setInterval(loadStatus, 60000);
})();
