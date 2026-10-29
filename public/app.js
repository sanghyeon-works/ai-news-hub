const state = { category: 'all', source: 'all', q: '', saved: false, original: false };
let categories = [];
let sources = [];
let savedCount = 0;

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

// 카테고리별 색 클래스 (styles.css 의 .cat-0 ~ .cat-5)
const catClass = (c) => `cat-${Math.max(0, categories.indexOf(c)) % 6}`;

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
    $('#statusline').textContent =
      `전체 ${s.total.toLocaleString()}건 · 자동수집 ${human} · ${s.retentionDays}일 보관 · 마지막 ${last}`;
    setSavedCount(s.saved);

    const stat = (n, label, extra = '') => `<div class="stat"><b>${n}${extra}</b><span>${label}</span></div>`;
    $('#stats').innerHTML =
      stat(s.total.toLocaleString(), '전체 뉴스') +
      stat((s.lastRun?.new_count ?? 0).toLocaleString(), '마지막 신규') +
      (s.translation?.enabled
        ? stat(s.translation.done, 'AI 번역', s.translation.pending ? ` <small>+${s.translation.pending} 대기</small>` : '')
        : '') +
      (s.summary?.enabled
        ? stat(s.summary.done ?? 0, 'AI 요약', s.summary.pending ? ` <small>+${s.summary.pending} 대기</small>` : '')
        : '');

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
      const fails = (r.detail || []).filter((d) => !d.ok).length;
      rb.innerHTML =
        `<details><summary>소스별 결과 · ${r.finished_at ? new Date(r.finished_at).toLocaleString('ko-KR') : '진행 중'}` +
        (fails ? ` · <span class="err">실패 ${fails}</span>` : '') +
        `</summary>${rows}</details>`;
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
  $('#tabs').innerHTML =
    tabs
      .map(
        (c) =>
          `<button class="tab ${!state.saved && state.category === c ? 'active' : ''}" data-cat="${esc(c)}">` +
          (c === 'all' ? '전체' : `<span class="tdot ${catClass(c)}"></span>${esc(c)}`) +
          `</button>`
      )
      .join('') +
    `<button class="tab tab-saved ${state.saved ? 'active' : ''}" data-saved="1">` +
    `<span class="star">★</span> 보관함 <span class="saved-count">${savedCount}</span></button>`;
  $('#tabs').querySelectorAll('.tab').forEach((b) =>
    b.addEventListener('click', () => {
      state.saved = !!b.dataset.saved;
      state.category = b.dataset.cat || 'all';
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
        `<div class="srow ${catClass(s.category)} ${state.source === s.id ? 'active' : ''} ${s.enabled ? '' : 'off'}" data-src="${esc(s.id)}" title="${esc(s.name)}${s.enabled ? '' : ' (비활성)'}">` +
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
  if (state.saved) p.set('saved', '1');
  p.set('limit', '150');

  const feed = $('#feed');
  try {
    const data = await (await fetch('/api/items?' + p)).json();
    setSavedCount(data.saved);
    renderFeedHead(data.items.length);
    if (!data.items.length) {
      feed.innerHTML = state.saved
        ? `<div class="empty"><span class="big">★</span>보관함이 비어 있습니다.<br/>뉴스 카드의 “보관” 체크박스를 눌러 담아 보세요.</div>`
        : `<div class="empty"><span class="big">📭</span>표시할 뉴스가 없습니다.<br/>“지금 수집”을 눌러 보세요.</div>`;
      return;
    }
    feed.innerHTML = data.items
      .map((it) => {
        const when = it.published_at || it.fetched_at;
        // 번역이 있으면 한국어 제목을 크게, 원문 제목은 작게. '원문 보기' 상태면 원문만
        const ko = !state.original && it.title_ko;
        const desc = state.original ? it.summary : it.summary_ko || it.summary;
        return (
          `<article class="card ${catClass(it.category)} ${it.saved_at ? 'saved' : ''}">` +
          `<div class="avatar">${esc(initial(it.source_name))}</div>` +
          `<div class="body">` +
          `<div class="meta">` +
          `<span class="src">${esc(it.source_name)}</span><span class="sep">·</span>` +
          `<span class="cat">${esc(it.category)}</span><span class="sep">·</span>` +
          `<span class="time">${timeAgo(when)}</span>` +
          `<label class="keep" title="체크하면 보관함에 넣고, 보관 기간이 지나도 삭제하지 않습니다">` +
          `<input type="checkbox" data-id="${esc(it.id)}" ${it.saved_at ? 'checked' : ''} /> 보관</label>` +
          `</div>` +
          `<h3><a href="${esc(it.link)}" target="_blank" rel="noopener">${esc(ko || it.title)}</a></h3>` +
          (ko ? `<div class="orig">${esc(it.title)}</div>` : '') +
          (it.ai_summary && !state.original
            ? `<div class="ai"><span class="ai-label">✦ AI 요약</span><p>${esc(it.ai_summary)}</p></div>`
            : desc ? `<p class="desc">${esc(desc)}</p>` : '') +
          `</div></article>`
        );
      })
      .join('');
  } catch (e) {
    feed.innerHTML = `<div class="empty">뉴스를 불러오지 못했습니다.</div>`;
  }
}

// 소스 이름 첫 글자 ("YouTube · OpenAI" → O, "ollama/ollama 릴리스" → o)
function initial(name) {
  const last = String(name).split(/[·/]/).pop().trim();
  return (last[0] || '?').toUpperCase();
}

function renderFeedHead(n) {
  const title = state.saved ? '★ 보관함' : state.category === 'all' ? '최신 뉴스' : state.category;
  const src = state.source !== 'all' ? sources.find((s) => s.id === state.source)?.name : '';
  $('#feedHead').innerHTML =
    `<h2>${esc(title)}</h2><span>${src ? esc(src) + ' · ' : ''}${state.q ? `“${esc(state.q)}” 검색 · ` : ''}${n}건</span>`;
}

// ── 보관함 ──
function setSavedCount(n) {
  if (typeof n !== 'number') return;
  savedCount = n;
  const el = document.querySelector('.saved-count');
  if (el) el.textContent = n;
}

$('#feed').addEventListener('change', async (e) => {
  const cb = e.target.closest('.keep input');
  if (!cb) return;
  const card = cb.closest('.card');
  const saved = cb.checked;
  cb.disabled = true;
  try {
    const res = await fetch('/api/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: cb.dataset.id, saved }),
    });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error);
    setSavedCount(r.saved);
    card.classList.toggle('saved', saved);
    toast(saved ? '★ 보관함에 넣었습니다' : '보관함에서 뺐습니다');
    if (state.saved && !saved) {
      card.remove();
      if (!$('#feed .card')) loadItems();
    }
  } catch (err) {
    cb.checked = !saved; // 실패하면 되돌림
    toast('⚠ ' + (err.message || '보관 처리 실패'));
  } finally {
    cb.disabled = false;
  }
});

// ── 번역/원문 전환 (이 브라우저에 기억) ──
try { state.original = localStorage.getItem('original') === '1'; } catch { /* ignore */ }
function renderLangBtn() {
  $('#langBtn').textContent = state.original ? '번역 보기' : '원문 보기';
}
$('#langBtn').addEventListener('click', () => {
  state.original = !state.original;
  try { localStorage.setItem('original', state.original ? '1' : '0'); } catch { /* ignore */ }
  renderLangBtn();
  loadItems();
});
renderLangBtn();

// ── 지금 수집 ──
$('#refreshBtn').addEventListener('click', async () => {
  const btn = $('#refreshBtn');
  btn.disabled = true;
  btn.querySelector('span').textContent = '수집 중…';
  try {
    const r = await (await fetch('/api/refresh', { method: 'POST' })).json();
    if (r.error) toast('⚠ ' + r.error);
    else toast(`✓ 신규 ${r.newCount}건 · 성공 ${r.ok} · 실패 ${r.err}`);
    await Promise.all([loadStatus(), loadSources(), loadItems()]);
  } catch (e) {
    toast('⚠ 수집 요청 실패');
  } finally {
    btn.disabled = false;
    btn.querySelector('span').textContent = '지금 수집';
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
