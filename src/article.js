// 기사 페이지에서 본문 텍스트만 뽑기 (AI 요약용, best-effort)
// 메뉴·푸터·스크립트를 걷어내고 article → main → body 순으로 문단(p, 제목, 목록)을 모음
import * as cheerio from 'cheerio';
import { fetchText } from './collector.js';

const MAX = 8000; // claude 에 넘길 최대 글자 수 (구독 사용량·시간 초과 방지)
const BLOCKS = 'h1, h2, h3, h4, p, li, blockquote';

function textOf($, $root) {
  const lines = [];
  $root.find(BLOCKS).each((_, el) => {
    const $el = $(el);
    // 목록 안의 문단처럼 겹치는 요소는 바깥 것만 (같은 글이 두 번 들어가지 않게)
    if ($el.parents(BLOCKS).length) return;
    const t = $el.text().replace(/\s+/g, ' ').trim();
    if (t.length >= 2 && t !== lines[lines.length - 1]) lines.push(t);
  });
  return lines.join('\n');
}

export async function fetchArticleText(url) {
  const html = await fetchText(url, 'text/html');
  const $ = cheerio.load(html);
  $('script, style, noscript, template, svg, iframe, nav, header, footer, aside, form, button, pre, code').remove();

  let text = '';
  for (const sel of ['article', 'main', '[role="main"]', 'body']) {
    const $root = $(sel).first();
    if (!$root.length) continue;
    text = textOf($, $root);
    if (text.length >= 500) break;
  }
  return text.length > MAX ? text.slice(0, MAX) : text;
}
