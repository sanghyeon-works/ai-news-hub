// node 내장 SQLite 저장소 (네이티브 빌드 불필요)
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = resolve(__dirname, '..', 'data', 'news.db');

mkdirSync(dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS items (
    id           TEXT PRIMARY KEY,   -- guid/link 기반 고유키 (중복 방지)
    source_id    TEXT NOT NULL,
    source_name  TEXT NOT NULL,
    category     TEXT NOT NULL,
    title        TEXT NOT NULL,
    link         TEXT NOT NULL,
    author       TEXT,
    summary      TEXT,
    published_at INTEGER,            -- epoch ms
    fetched_at   INTEGER NOT NULL    -- epoch ms (처음 수집된 시각)
  );
  CREATE INDEX IF NOT EXISTS idx_items_published ON items(published_at DESC);
  CREATE INDEX IF NOT EXISTS idx_items_source ON items(source_id);

  CREATE TABLE IF NOT EXISTS fetch_runs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at  INTEGER NOT NULL,
    finished_at INTEGER,
    new_count   INTEGER DEFAULT 0,
    ok_sources  INTEGER DEFAULT 0,
    err_sources INTEGER DEFAULT 0,
    detail      TEXT                 -- 소스별 결과 JSON
  );
`);

// 기존 DB 에도 새 컬럼을 붙이기 위한 간단한 마이그레이션
function ensureColumn(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
ensureColumn('items', 'content', 'TEXT');      // 요약용 원문(영상 설명 등, 최대 수천 자)
ensureColumn('items', 'ai_summary', 'TEXT');   // claude 가 만든 한국어 요약
ensureColumn('items', 'ai_status', 'TEXT');    // null(대기) | done | skip(원문 부족) | error
ensureColumn('items', 'ai_tries', 'INTEGER');  // 요약 시도 횟수 (3회 실패하면 포기)
ensureColumn('items', 'saved_at', 'INTEGER');  // 보관함에 넣은 시각 (null 이면 보관 안 함, 보관된 글은 정리 대상 제외)
ensureColumn('items', 'seen_at', 'INTEGER');   // 마지막으로 소스에서 보인 시각 (날짜 없는 스크래핑 글 정리용)
ensureColumn('items', 'title_ko', 'TEXT');     // claude 가 번역한 한국어 제목
ensureColumn('items', 'summary_ko', 'TEXT');   // claude 가 번역한 한국어 설명 (summary 번역)
ensureColumn('items', 'tr_status', 'TEXT');    // null(대기) | done | skip(이미 한국어) | error
ensureColumn('items', 'tr_tries', 'INTEGER');  // 번역 시도 횟수 (3회 실패하면 포기)

// 보관 기간 (일). 발행일 기준으로 이보다 오래된 글은 저장하지 않고, 저장된 글도 정리함
export const RETENTION_DAYS = parseInt(process.env.RETENTION_DAYS) || 14;

const insertStmt = db.prepare(`
  INSERT OR IGNORE INTO items
    (id, source_id, source_name, category, title, link, author, summary, content, published_at, fetched_at, seen_at)
  VALUES
    (?,  ?,         ?,           ?,        ?,     ?,    ?,      ?,       ?,       ?,            ?,          ?)
`);

const seenStmt = db.prepare('UPDATE items SET seen_at = ? WHERE id = ?');

// 이미 있는 글인데 summary/content 가 비어 있으면 채움 (수집 로직이 나중에 보강된 경우 대비)
const backfillStmt = db.prepare(`
  UPDATE items
  SET summary = COALESCE(summary, ?), content = COALESCE(content, ?)
  WHERE id = ? AND (summary IS NULL OR content IS NULL)
`);

// 새 아이템들을 저장. 이미 있는 id 는 무시(INSERT OR IGNORE). 새로 들어간 개수 반환.
// node:sqlite 에는 better-sqlite3 식 db.transaction() 이 없어 BEGIN/COMMIT 으로 직접 처리.
export function saveItems(items) {
  const now = Date.now();
  let inserted = 0;
  if (!items.length) return 0;
  db.exec('BEGIN');
  try {
    for (const it of items) {
      const summary = typeof it.summary === 'string' ? it.summary : null;
      const content = typeof it.content === 'string' ? it.content : null;
      const res = insertStmt.run(
        it.id,
        it.source_id,
        it.source_name,
        it.category,
        it.title,
        it.link,
        typeof it.author === 'string' ? it.author : null, // 피드마다 author 형태가 달라 문자열만 허용
        summary,
        content,
        it.published_at ?? null,
        now,
        now
      );
      if (res.changes > 0) inserted += 1;
      else {
        if (summary || content) backfillStmt.run(summary, content, it.id);
        seenStmt.run(now, it.id);
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return inserted;
}

// 필터: { category, source_id, q(검색어), saved(보관함만) } → WHERE 절과 파라미터
function filterClause({ category, source_id, q, saved = false } = {}) {
  const where = [];
  const params = [];
  if (saved) where.push('saved_at IS NOT NULL');
  if (category && category !== 'all') { where.push('category = ?'); params.push(category); }
  if (source_id && source_id !== 'all') { where.push('source_id = ?'); params.push(source_id); }
  if (q) {
    where.push('(title LIKE ? OR summary LIKE ? OR ai_summary LIKE ? OR title_ko LIKE ? OR summary_ko LIKE ?)');
    params.push(...Array(5).fill(`%${q}%`));
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

// 필터 + 페이지(limit, offset)로 목록 조회
export function getItems({ limit = 100, offset = 0, ...filter } = {}) {
  const { clause, params } = filterClause(filter);
  const saved = !!filter.saved;
  // content(원문)는 화면에 안 쓰므로 응답에서 제외
  const sql = `
    SELECT id, source_id, source_name, category, title, link, author, summary,
           ai_summary, title_ko, summary_ko, published_at, fetched_at, saved_at
    FROM items
    ${clause}
    ORDER BY ${saved ? 'saved_at DESC' : 'COALESCE(published_at, fetched_at) DESC'}, id  -- id: 같은 시각 글의 순서 고정 (더 보기 중복 방지)
    LIMIT ? OFFSET ?
  `;
  return db.prepare(sql).all(...params, limit, offset);
}

export function countItems(filter) {
  const { clause, params } = filterClause(filter);
  return db.prepare(`SELECT COUNT(*) AS n FROM items ${clause}`).get(...params).n;
}

// ── 보관함 ──
// 보관(saved=true) / 해제. 해당 글이 없으면 false
export function setSaved(id, saved) {
  const res = db.prepare('UPDATE items SET saved_at = ? WHERE id = ?').run(saved ? Date.now() : null, id);
  return res.changes > 0;
}

export function countSaved() {
  return db.prepare('SELECT COUNT(*) AS n FROM items WHERE saved_at IS NOT NULL').get().n;
}

// 소스별 아이템 수 + 최근 글 시각
export function sourceStats() {
  return db.prepare(`
    SELECT source_id, source_name, category,
           COUNT(*) AS count,
           MAX(COALESCE(published_at, fetched_at)) AS latest
    FROM items
    GROUP BY source_id
    ORDER BY count DESC
  `).all();
}

export function startRun() {
  const res = db.prepare('INSERT INTO fetch_runs (started_at) VALUES (?)').run(Date.now());
  return res.lastInsertRowid;
}

export function finishRun(id, { newCount, okSources, errSources, detail }) {
  db.prepare(`
    UPDATE fetch_runs
    SET finished_at = ?, new_count = ?, ok_sources = ?, err_sources = ?, detail = ?
    WHERE id = ?
  `).run(Date.now(), newCount, okSources, errSources, JSON.stringify(detail ?? []), id);
}

export function lastRun() {
  return db.prepare('SELECT * FROM fetch_runs ORDER BY id DESC LIMIT 1').get();
}

// ── AI 요약 ──
// 요약 대기 중인 글 (지정한 소스, 최신순, 보관함 글 우선). 실패는 3회까지 재시도. limit -1 = 제한 없음
// content 가 비어 있는 글(스크래핑·피드에 본문 없음)은 요약할 때 기사 페이지에서 본문을 받아옴
const SUM_PENDING = `ai_summary IS NULL AND COALESCE(ai_status, '') <> 'skip' AND COALESCE(ai_tries, 0) < 3`;

export function pendingSummaries(sourceIds, limit) {
  if (!sourceIds.length) return [];
  const marks = sourceIds.map(() => '?').join(',');
  return db.prepare(`
    SELECT id, source_id, source_name, title, link, content
    FROM items
    WHERE source_id IN (${marks}) AND ${SUM_PENDING}
    ORDER BY saved_at IS NULL, COALESCE(published_at, fetched_at) DESC
    LIMIT ?
  `).all(...sourceIds, limit);
}

export function saveSummary(id, text) {
  db.prepare(`
    UPDATE items SET ai_summary = ?, ai_status = 'done', ai_tries = COALESCE(ai_tries, 0) + 1
    WHERE id = ?
  `).run(text, id);
}

// status: 'skip'(요약할 원문 없음, 다시 시도 안 함) | 'error'(재시도 대상)
export function markSummary(id, status) {
  db.prepare(`
    UPDATE items SET ai_status = ?, ai_tries = COALESCE(ai_tries, 0) + 1
    WHERE id = ?
  `).run(status, id);
  // 요약을 끝내 못 만들게 된 글은 설명이 그대로 보이는데, 번역 때는 요약이 생길 줄 알고 설명을 건너뛰었음
  // → 번역 대기로 되돌려 설명까지 다시 번역
  db.prepare(`
    UPDATE items SET tr_status = NULL, tr_tries = 0
    WHERE id = ? AND (ai_status = 'skip' OR ai_tries >= 3)
      AND tr_status = 'done' AND summary IS NOT NULL AND summary_ko IS NULL
  `).run(id);
}

export function summaryStats(sourceIds) {
  if (!sourceIds.length) return { done: 0, pending: 0 };
  const marks = sourceIds.map(() => '?').join(',');
  return db.prepare(`
    SELECT
      SUM(CASE WHEN ai_summary IS NOT NULL THEN 1 ELSE 0 END) AS done,
      SUM(CASE WHEN ${SUM_PENDING} THEN 1 ELSE 0 END) AS pending
    FROM items WHERE source_id IN (${marks})
  `).get(...sourceIds);
}

// ── 번역 ──
// 번역 대기 글 (최신순, 보관함 글 우선). 실패는 3회까지 재시도.
const TR_PENDING = `tr_status IS NULL OR (tr_status = 'error' AND COALESCE(tr_tries, 0) < 3)`;

export function pendingTranslations(limit) {
  return db.prepare(`
    SELECT id, source_id, title, summary, ai_status, ai_tries
    FROM items
    WHERE ${TR_PENDING}
    ORDER BY saved_at IS NULL, COALESCE(published_at, fetched_at) DESC
    LIMIT ?
  `).all(limit);
}

export function saveTranslation(id, titleKo, summaryKo) {
  db.prepare(`
    UPDATE items SET title_ko = ?, summary_ko = ?, tr_status = 'done', tr_tries = COALESCE(tr_tries, 0) + 1
    WHERE id = ?
  `).run(titleKo, summaryKo, id);
}

// status: 'skip'(이미 한국어 등, 다시 시도 안 함) | 'error'(재시도 대상)
export function markTranslation(id, status) {
  db.prepare(`
    UPDATE items SET tr_status = ?, tr_tries = COALESCE(tr_tries, 0) + 1
    WHERE id = ?
  `).run(status, id);
}

export function translationStats() {
  return db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN tr_status = 'done' THEN 1 ELSE 0 END), 0) AS done,
      COALESCE(SUM(CASE WHEN ${TR_PENDING} THEN 1 ELSE 0 END), 0) AS pending
    FROM items
  `).get();
}

// 소스 목록에서 빼거나 끈 소스의 글 정리 (보관함에 넣은 글은 제외)
export function pruneInactive(activeIds) {
  if (!activeIds.length) return 0;
  const marks = activeIds.map(() => '?').join(',');
  return Number(db.prepare(`
    DELETE FROM items WHERE saved_at IS NULL AND source_id NOT IN (${marks})
  `).run(...activeIds).changes);
}

// 오래된 글 정리 (보관함에 넣은 글은 제외)
//   - 발행일 있는 글: 발행일이 보관 기간보다 오래되면 삭제
//   - 날짜 없는 스크래핑 글: 소스 목록에서 사라진 지(seen_at) 보관 기간이 지나면 삭제.
//     수집 시각 기준으로 지우면 목록에 아직 남은 글이 다음 수집 때 '신규'로 다시 들어오기 때문
export function prune(days = RETENTION_DAYS) {
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const res = db.prepare(`
    DELETE FROM items
    WHERE saved_at IS NULL
      AND CASE WHEN published_at IS NOT NULL THEN published_at
               ELSE COALESCE(seen_at, fetched_at) END < ?
  `).run(cutoff);
  return res.changes;
}

export default db;
