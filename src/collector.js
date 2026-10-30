// 소스별 수집기: RSS/Atom 파싱 + RSS 없는 사이트 스크래핑
import Parser from 'rss-parser';
import * as cheerio from 'cheerio';
import { enabledSources } from './sources.js';
import { saveItems, startRun, finishRun, prune, pruneInactive, RETENTION_DAYS } from './storage.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0 Safari/537.36 AI-News-Hub/1.0';

const rss = new Parser({
  customFields: {
    item: [
      ['media:group', 'mediaGroup'],
      ['media:description', 'mediaDescription'],
    ],
  },
});

function toEpoch(dateStr) {
  if (!dateStr) return null;
  const t = Date.parse(dateStr);
  return Number.isNaN(t) ? null : t;
}

// author 가 문자열이 아니라 객체({name}) 인 피드가 있어 안전하게 문자열로 변환
function authorOf(it) {
  const a = it.creator || it.author || it['dc:creator'];
  if (!a) return null;
  if (typeof a === 'string') return a.trim() || null;
  if (typeof a === 'object') return (a.name || a._ || null);
  return null;
}

function clean(text, max = 400) {
  if (!text) return null;
  const s = String(text).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) + '…' : s;
}

// 요약용 원문: HTML 만 걷어내고 줄바꿈은 살림
function plain(text, max = 5000) {
  if (!text) return null;
  const s = String(text).replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

// http(s) 링크만 허용 (피드가 javascript: 같은 링크를 넣어도 대시보드에서 실행되지 않게). 아니면 null
function httpUrl(href, base) {
  try {
    const u = new URL(href, base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}

// YouTube 피드는 설명이 <media:group><media:description> 안에 들어 있음
function mediaDescriptionOf(it) {
  const d = it.mediaDescription || it.mediaGroup?.['media:description']?.[0];
  return typeof d === 'string' ? d : (d?._ || null);
}

// 타임아웃 있는 GET. fetch 는 gzip 응답을 자동으로 풀어줌 (기사 본문 추출 src/article.js 도 사용)
export async function fetchText(url, accept) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept }, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// ── RSS/Atom ───────────────────────────────────────────────
// rss.parseURL 은 압축 해제를 안 해서, 요청하지 않아도 gzip 으로 주는 서버(DeepMind)에서 깨짐
// → fetch 로 받은 뒤 parseString
async function collectRss(source) {
  const xml = await fetchText(source.url, 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*');
  const feed = await rss.parseString(xml);
  return (feed.items || []).map((it) => {
    const guid = it.guid || it.id || it.link;
    const mediaDesc = mediaDescriptionOf(it);
    const summary =
      clean(it.contentSnippet) ||
      clean(mediaDesc) ||
      clean(it['content:encodedSnippet']) ||
      clean(it.summary) ||
      clean(it.content);
    const link = httpUrl(it.link)?.toString() || null;
    return {
      id: `${source.id}::${guid || link}`,
      source_id: source.id,
      source_name: source.name,
      category: source.category,
      title: clean(it.title, 300) || '(제목 없음)',
      link,
      author: authorOf(it),
      summary,
      // 요약용 원문 (피드에 본문이 통째로 들어 있으면 기사 페이지를 따로 받지 않아도 됨)
      content: source.summarize !== false ? plain(mediaDesc || it['content:encoded'] || it.content || it.summary) : null,
      published_at: toEpoch(it.isoDate || it.pubDate),
    };
  }).filter((it) => it.link);
}

// 릴리스 노트 블록 맨 앞의 "October 14" / "Oct 14, 2026" 같은 날짜 → epoch. 연도가 없으면 올해(미래면 작년)
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function leadingDate(text) {
  const m = /^\s*([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?/.exec(text);
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  if (month < 0) return null;
  const now = new Date();
  let t = new Date(m[3] ? +m[3] : now.getFullYear(), month, +m[2]).getTime();
  if (!m[3] && t > now.getTime() + 864e5) t = new Date(now.getFullYear() - 1, month, +m[2]).getTime();
  return t;
}

// ── RSS 없는 사이트 스크래핑 ───────────────────────────────
// 두 가지 방식 지원 (source 설정에 따라 자동 선택):
//   1) 셀렉터 방식(권장): itemSelector 로 각 항목(또는 제목 요소)을 고르고,
//        - titleSelector 있으면 그 안의 텍스트를, 없으면 항목 자체 텍스트를 제목으로.
//        - linkSelector 있으면 그 안의 <a>, 없으면 항목이 <a>면 자기 자신,
//          아니면 가장 가까운 상위 <a> → 내부 첫 <a> 순으로 링크를 찾음.
//      (Anthropic 처럼 제목에 data-component 같은 안정적 표식이 있을 때 깔끔함)
//      entryUp 이 있으면 제목에서 그만큼 위 블록의 글을 본문(content)으로, 맨 앞 날짜를 발행일로 씀
//   2) 링크패턴 방식(fallback): linkPattern 에 맞는 href 링크를 글로 추출.
async function collectScrape(source) {
  const html = await fetchText(source.url, 'text/html');

  const $ = cheerio.load(html);
  const base = source.base || source.url;
  const linkRe = source.linkPattern ? new RegExp(source.linkPattern) : null;
  const seen = new Set();
  const items = [];

  const push = (href, titleRaw, extra = {}) => {
    const u = href && httpUrl(href, base);
    if (!u) return;
    const abs = u.toString();
    const path = u.pathname;
    if (linkRe && !linkRe.test(path)) return; // 패턴이 지정된 경우만 필터
    if (seen.has(abs)) return;
    seen.add(abs);

    const title = (titleRaw || '').replace(/\s+/g, ' ').trim();
    if (!title || title.length < 3) return;

    items.push({
      id: `${source.id}::${abs}`,
      source_id: source.id,
      source_name: source.name,
      category: source.category,
      title: title.length > 300 ? title.slice(0, 300) + '…' : title,
      link: abs,
      author: null,
      summary: null,
      content: extra.content || null,
      published_at: extra.published_at ?? null, // 목록 스크래핑은 날짜가 없는 경우가 많음 → 수집 시각 사용
    });
  };

  if (source.itemSelector) {
    // 1) 셀렉터 방식
    $(source.itemSelector).each((_, el) => {
      const $el = $(el);
      let $a;
      if (source.linkSelector) $a = $el.find(source.linkSelector).first();
      else if ($el.is('a[href]')) $a = $el;
      else {
        $a = $el.closest('a[href]');
        if (!$a.length) $a = $el.find('a[href]').first();
      }
      const titleRaw = source.titleSelector
        ? $el.find(source.titleSelector).first().text()
        : $el.text();
      let extra;
      if (source.entryUp) {
        const entry = $el.parents().eq(source.entryUp - 1).text().replace(/[ \t]+/g, ' ').trim();
        extra = { content: plain(entry), published_at: leadingDate(entry) };
      }
      push($a.attr('href'), titleRaw, extra);
    });
  } else {
    // 2) 링크패턴 방식 (fallback)
    $('a[href]').each((_, el) => {
      push($(el).attr('href'), $(el).attr('aria-label') || $(el).text());
    });
  }

  return items.slice(0, 40);
}

async function collectSource(source) {
  const items = source.type === 'scrape' ? await collectScrape(source) : await collectRss(source);
  if (!source.keywords) return items;
  // 범용 소스는 제목에 AI 관련 단어가 있는 글만
  return items.filter((it) => source.keywords.test(it.title));
}

// 전체 수집 1회 실행. 자동 수집(cron)과 '지금 수집'이 겹치면 나중 것은 CollectBusyError
export class CollectBusyError extends Error {
  constructor() { super('이미 수집이 진행 중입니다.'); }
}

let collecting = false;
export async function collectAll(opts = {}) {
  if (collecting) throw new CollectBusyError();
  collecting = true;
  try {
    return await runCollect(opts);
  } finally {
    collecting = false;
  }
}

async function runCollect({ quiet = false } = {}) {
  const sources = enabledSources();
  const runId = startRun();
  const detail = [];
  let newCount = 0;
  let ok = 0;
  let err = 0;

  const log = (...a) => { if (!quiet) console.log(...a); };
  log(`\n[${new Date().toLocaleString('ko-KR')}] 수집 시작 — 소스 ${sources.length}개`);

  // 보관 기간보다 오래된 글은 처음부터 저장하지 않음 (OpenAI·HF 피드가 과거 글 천여 건을 통째로 내려줌)
  const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;

  const results = await Promise.allSettled(
    sources.map(async (s) => {
      const items = await collectSource(s);
      const inserted = saveItems(items.filter((it) => !it.published_at || it.published_at >= cutoff));
      return { source: s, fetched: items.length, inserted };
    })
  );

  for (let i = 0; i < results.length; i++) {
    const s = sources[i];
    const r = results[i];
    if (r.status === 'fulfilled') {
      ok += 1;
      newCount += r.value.inserted;
      detail.push({ id: s.id, name: s.name, ok: true, fetched: r.value.fetched, new: r.value.inserted });
      log(`  ✓ ${s.name.padEnd(28)} 받음 ${String(r.value.fetched).padStart(3)} · 신규 ${r.value.inserted}`);
    } else {
      err += 1;
      const msg = r.reason?.message || String(r.reason);
      detail.push({ id: s.id, name: s.name, ok: false, error: msg });
      log(`  ✗ ${s.name.padEnd(28)} 실패: ${msg}`);
    }
  }

  const pruned = prune() + pruneInactive(sources.map((s) => s.id));
  finishRun(runId, { newCount, okSources: ok, errSources: err, detail });
  log(`수집 완료 — 신규 ${newCount}건 · 성공 ${ok} · 실패 ${err}${pruned ? ` · 정리 ${pruned}건` : ''}`);

  return { newCount, ok, err, detail };
}
