(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.DirayaSearch = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function normalize(value) {
    return String(value || '')
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[إأآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }
  function terms(value) {
    return normalize(value).split(' ').filter(Boolean);
  }
  function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function highlight(text, query, mode) {
    const wanted = mode === 'phrase' ? [normalize(query)] : terms(query);
    if (!wanted.length || !wanted[0]) return escapeHtml(text);
    // Highlight on normalized comparison while preserving original text, word by word.
    return String(text || '').split(/(\s+)/).map(part => {
      const n = normalize(part);
      const hit = wanted.some(w => w && (n === w || n.includes(w) || w.includes(n) && n.length > 2));
      return hit ? '<mark>' + escapeHtml(part) + '</mark>' : escapeHtml(part);
    }).join('');
  }
  function snippet(text, query, mode, radius) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    const wanted = mode === 'phrase' ? [normalize(query)] : terms(query);
    const words = clean.split(' ');
    let at = words.findIndex(w => wanted.some(q => normalize(w).includes(q)));
    if (at < 0) at = 0;
    const start = Math.max(0, at - (radius || 18));
    const end = Math.min(words.length, at + (radius || 18) + 8);
    return (start ? '… ' : '') + words.slice(start, end).join(' ') + (end < words.length ? ' …' : '');
  }
  function search(records, options) {
    const opts = Object.assign({query:'', exclude:'', mode:'all', sections:['hadith','rijal','sunni']}, options || {});
    const qTerms = terms(opts.query);
    const phrase = normalize(opts.query);
    const excluded = terms(opts.exclude);
    if (!qTerms.length) return [];
    return records.filter(record => {
      if (!opts.sections.includes(record.section)) return false;
      const hay = normalize([record.book, record.title, record.text].join(' '));
      if (excluded.some(term => hay.includes(term))) return false;
      if (opts.mode === 'phrase') return hay.includes(phrase);
      if (opts.mode === 'any') return qTerms.some(term => hay.includes(term));
      return qTerms.every(term => hay.includes(term));
    }).map(record => Object.assign({}, record, {
      snippet: snippet(record.text, opts.query, opts.mode),
      score: qTerms.reduce((sum, term) => sum + (normalize(record.text).split(term).length - 1), 0)
    })).sort((a, b) => b.score - a.score);
  }
  // --- Full-data inverted index (lazy shards) ---
  function decodePostings(encoded) {
    if (!encoded) return [];
    const out = []; let prev = 0;
    for (const part of String(encoded).split('.')) { prev += parseInt(part, 36); out.push(prev); }
    return out;
  }
  function expandTerm(vocab, term) {
    // Tokens containing the term, preserving the old substring semantics
    // (e.g. سلمان also matches والسلمان) without scanning every record.
    return vocab.filter(token => token.includes(term));
  }
  function shardKey(token) { return token.slice(0, 2); }
  function resolveShardKey(token, indexShards) {
    // Shards start at 2 chars and split further when large; longest prefix wins.
    let best = null;
    for (const key of Object.keys(indexShards || {})) {
      if (token.startsWith(key) && (!best || key.length > best.length)) best = key;
    }
    return best;
  }
  function termIds(vocab, shardsByKey, term) {
    const ids = new Set();
    for (const token of expandTerm(vocab, term)) {
      const shard = shardsByKey[resolveShardKey(token, shardsByKey)] || {};
      for (const id of decodePostings(shard[token])) ids.add(id);
    }
    return ids;
  }
  function indexSearch(vocab, shardsByKey, options) {
    const opts = Object.assign({query:'', exclude:'', mode:'all',
      sections:['hadith','rijal','sunni'], sectionRanges:{}}, options || {});
    const qTerms = terms(opts.query).filter(t => t.length >= 2);
    if (!qTerms.length) return [];
    const perTerm = qTerms.map(term => termIds(vocab, shardsByKey, term));
    const scores = new Map();
    if (opts.mode === 'any') {
      for (const ids of perTerm) for (const id of ids) scores.set(id, (scores.get(id) || 0) + 1);
    } else { // all + phrase candidates (phrase verified against full text later)
      const [first, ...rest] = perTerm;
      for (const id of first) if (rest.every(ids => ids.has(id))) scores.set(id, qTerms.length);
    }
    for (const term of terms(opts.exclude).filter(t => t.length >= 2)) {
      for (const id of termIds(vocab, shardsByKey, term)) scores.delete(id);
    }
    const inSections = id => opts.sections.some(section => {
      const range = opts.sectionRanges[section];
      return range && id >= range[0] && id <= range[1];
    });
    return [...scores.entries()]
      .filter(([id]) => inSections(id))
      .map(([i, score]) => ({i, score}))
      .sort((a, b) => b.score - a.score || a.i - b.i);
  }
  // --- Pagination + grouping (pure, testable) ---
  function paginate(items, page, perPage) {
    const list = items || [];
    const size = Math.max(1, perPage || 100);
    const pages = Math.max(1, Math.ceil(list.length / size));
    const current = Math.min(Math.max(1, page || 1), pages);
    const start = (current - 1) * size;
    const pageItems = list.slice(start, start + size);
    return {items: pageItems, page: current, pages, perPage: size,
      total: list.length, start: list.length ? start + 1 : 0,
      end: start + pageItems.length,
      hasPrev: current > 1, hasNext: current < pages};
  }
  function bookForId(books, id) {
    for (const book of books || [])
      for (const [a, b] of book.ranges || [])
        if (id >= a && id <= b) return book;
    return null;
  }
  function summarizeHits(hits, books) {
    // Counts for the whole hit list from id ranges only: no record loading.
    const bySection = {}, byBookMap = new Map();
    for (const hit of hits || []) {
      const book = bookForId(books, hit.i);
      const section = book ? book.section : 'unknown';
      const title = book ? book.title : 'غير معروف';
      bySection[section] = (bySection[section] || 0) + 1;
      const key = section + '|' + title;
      if (!byBookMap.has(key)) byBookMap.set(key, {section, book: title, count: 0});
      byBookMap.get(key).count++;
    }
    const byBook = [...byBookMap.values()]
      .sort((a, b) => b.count - a.count || a.book.localeCompare(b.book, 'ar'));
    return {total: (hits || []).length, bySection, byBook};
  }
  function groupRecords(records) {
    // Group one displayed page by section+book. Groups keep the order of
    // their best-ranked result; records keep ranking order inside a group.
    const groups = [], byKey = new Map();
    for (const record of records || []) {
      const key = record.section + '|' + record.book;
      if (!byKey.has(key)) {
        const group = {section: record.section, book: record.book, records: []};
        byKey.set(key, group); groups.push(group);
      }
      byKey.get(key).records.push(record);
    }
    return groups;
  }
  function toggleBookmark(storage, record) {
    const key = 'diraya-bookmarks-v1';
    let items = [];
    try { items = JSON.parse(storage.getItem(key) || '[]'); } catch (_) { items = []; }
    const exists = items.some(item => item.id === record.id);
    items = exists ? items.filter(item => item.id !== record.id)
      : items.concat([{id:record.id, book:record.book, part:record.part, page:record.page, title:record.title, savedAt:new Date().toISOString()}]);
    storage.setItem(key, JSON.stringify(items));
    return {saved: !exists, items};
  }
  function bookmarks(storage) {
    try { return JSON.parse(storage.getItem('diraya-bookmarks-v1') || '[]'); } catch (_) { return []; }
  }
  return {normalize, terms, escapeHtml, highlight, snippet, search, toggleBookmark, bookmarks,
    decodePostings, expandTerm, shardKey, resolveShardKey, termIds, indexSearch,
    paginate, bookForId, summarizeHits, groupRecords};
});
