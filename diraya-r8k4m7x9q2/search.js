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
  function cleanWord(part) {
    return normalize(part).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  }
  function wordParts(text) {
    const parts = String(text || '').split(/(\s+)/);
    const wordAt = [];
    parts.forEach((part, i) => { if (/[\p{L}\p{N}]/u.test(part)) wordAt.push(i); });
    return {parts, wordAt, clean: wordAt.map(i => cleanWord(parts[i]))};
  }
  function nameMarkedParts(parts, wordAt, phrase) {
    const wanted = terms(phrase);
    const marked = new Set();
    if (!wanted.length) return marked;
    for (let s = 0; s + wanted.length <= wordAt.length; s++) {
      let ok = true;
      for (let k = 0; k < wanted.length; k++)
        if (cleanWord(parts[wordAt[s + k]]) !== wanted[k]) { ok = false; break; }
      if (ok) for (let k = 0; k < wanted.length; k++) marked.add(wordAt[s + k]);
    }
    if (!marked.size) {
      // لا عبارة متصلة (اختلاف إملائي مثلًا): لوّن الكلمات المميزة وحدها.
      const distinctive = wanted.filter(w => w.length >= 3 && w !== 'بن' && w !== 'ابن');
      for (const i of wordAt)
        if (distinctive.includes(cleanWord(parts[i]))) marked.add(i);
    }
    return marked;
  }
  function highlightPhrase(text, phrase) {
    // تلوين الاسم كعبارة متصلة داخل صفحة ترجمته، لا كل كلمة منه على حدة
    // (حتى لا تتلون «بن» في كل موضع). المقارنة على النص المطبّع
    // مع الحفاظ على النص الأصلي كما هو.
    const raw = String(text || '');
    if (!terms(phrase).length) return escapeHtml(raw);
    const {parts, wordAt} = wordParts(raw);
    const marked = nameMarkedParts(parts, wordAt, phrase);
    return parts.map((part, i) => marked.has(i)
      ? '<mark class="narrator-name-mark">' + escapeHtml(part) + '</mark>'
      : escapeHtml(part)).join('');
  }
  // ألفاظ الحكم المعروفة في كتب الرجال: تتلون تلقائيًا داخل نص الترجمة.
  // أخضر للتوثيق والمدح، وأحمر للتضعيف والذم، وبنفسجي لما بين بين
  // كالمجهول و«يعرف وينكر». العبارات الأطول تُطابق أولًا، فلا تتلون
  // «وثاقته» توثيقًا داخل «لم تثبت وثاقته» مثلًا.
  const JUDGMENT_TERM_DEFS = [
    ['positive', 'ثقة ثقة'], ['positive', 'ثقة صحيح الحديث'],
    ['positive', 'صحيح الحديث'], ['positive', 'صحيح الرواية'],
    ['positive', 'حسن الحديث'], ['positive', 'جليل القدر'],
    ['positive', 'عظيم الشأن'], ['positive', 'كبير المنزلة'],
    ['positive', 'من أجلاء أصحابنا'], ['positive', 'أجلاء أصحابنا'],
    ['positive', 'وجه من وجوه أصحابنا'], ['positive', 'وجه أصحابنا'],
    ['positive', 'لا بأس به'], ['positive', 'لا بأس بروايته'],
    ['positive', 'لا يحتاج إلى توثيق'], ['positive', 'مقبول الرواية'],
    ['positive', 'صالح الحديث'], ['positive', 'مستقيم الحديث'],
    ['positive', 'نقي الحديث'],
    ['positive', 'ثقة'], ['positive', 'ثقات'], ['positive', 'صدوق'],
    ['positive', 'موثق'], ['positive', 'موثوق'], ['positive', 'التوثيق'],
    ['positive', 'توثيقه'], ['positive', 'وثاقة'], ['positive', 'وثاقته'],
    ['positive', 'عدالة'], ['positive', 'العدالة'], ['positive', 'عدالته'],
    ['positive', 'الوثاقة'], ['positive', 'عادل'],
    ['positive', 'حسن'], ['positive', 'حسنه'], ['positive', 'صحيح'],
    ['positive', 'صحيحة'], ['positive', 'جليل'], ['positive', 'الأجلة'],
    ['positive', 'أجلاء'], ['positive', 'الأجلاء'], ['positive', 'عين'], ['positive', 'وجه'],
    ['positive', 'فاضل'], ['positive', 'عالم'], ['positive', 'فقيه'],
    ['positive', 'ممدوح'], ['positive', 'مقبول'], ['positive', 'ثبت'],
    ['positive', 'حجة'], ['positive', 'صالح'], ['positive', 'مستقيم'],
    ['positive', 'سليم'],
    ['negative', 'يروي عن الضعفاء كثيرا'], ['negative', 'يروي عن الضعفاء'],
    ['negative', 'روى عن الضعفاء كثيرا'], ['negative', 'روى عن الضعفاء'],
    ['negative', 'ضعيف جدا'], ['negative', 'ضعيف الحديث'],
    ['negative', 'ضعيف في الحديث'], ['negative', 'ضعيف في حديثه'],
    ['negative', 'ضعيف في روايته'], ['negative', 'منكر الحديث'],
    ['negative', 'فاسد المذهب'], ['negative', 'فاسد الحديث'],
    ['negative', 'فاسد العقيدة'], ['negative', 'مضطرب الحديث'],
    ['negative', 'مختلط الأمر'], ['negative', 'لا يعول عليه'],
    ['negative', 'لا يلتفت إليه'], ['negative', 'لا يلتفت إلى مصنفاته'],
    ['negative', 'يضع الحديث'], ['negative', 'يرمى بالغلو'],
    ['negative', 'مطعون عليه'], ['negative', 'ليس بثقة'],
    ['negative', 'غير ثقة'], ['negative', 'لم تثبت وثاقته'],
    ['negative', 'لا تدل على وثاقته'], ['negative', 'لا يدل على التوثيق'],
    ['negative', 'لا تدل على التوثيق'], ['negative', 'لا تدل على العدالة'],
    ['negative', 'لا يدل على العدالة'],
    ['negative', 'لا تدل على وثاقته ولا حسنه'],
    ['negative', 'لا يدل لا على التوثيق ولا على العدالة'],
    ['negative', 'لا تكشف عن العدالة'],
    ['negative', 'لا يعتمد عليه'], ['negative', 'تضعيف'],
    ['negative', 'ضعيف'], ['negative', 'ضعيفا'], ['negative', 'ضعفه'],
    ['negative', 'تضعيفه'], ['negative', 'كذاب'], ['negative', 'وضاع'],
    ['negative', 'غال'], ['negative', 'غاليا'], ['negative', 'غالي'],
    ['negative', 'الغلو'], ['negative', 'مضطرب'], ['negative', 'مضطربا'],
    ['negative', 'مختلط'], ['negative', 'مخلط'], ['negative', 'مخلطا'],
    ['negative', 'مطعون'], ['negative', 'ملعون'], ['negative', 'متهم'],
    ['negative', 'فاسد'], ['negative', 'منكر'], ['negative', 'واقفي'],
    ['negative', 'فطحي'], ['negative', 'بتري'], ['negative', 'ناصبي'],
    ['negative', 'مرجئ'], ['negative', 'زيدي'],
    ['mixed', 'يعرف حديثه تارة وينكر أخرى'], ['mixed', 'حديثه يعرف وينكر'],
    ['mixed', 'يعرف حديثه وينكر'], ['mixed', 'يعرف وينكر'],
    ['mixed', 'بين بين'], ['mixed', 'مجهول الحال'],
    ['mixed', 'ضعفه لم يثبت'], ['mixed', 'لا تدل على ضعفه'],
    ['mixed', 'مختلف فيه'], ['mixed', 'مجهول'], ['mixed', 'مجهولا'],
    ['mixed', 'مهمل']
  ].map(([kind, term]) => ({kind, term, words: terms(term)}))
    .sort((a, b) => b.words.length - a.words.length
      || b.term.length - a.term.length);
  const JUDGMENT_TERMS = JUDGMENT_TERM_DEFS.map(x => x.term);
  // ألفاظ قد تكون أسماء أشخاص (حسن بن فلان، عين...) فلا تتلون في سياق الاسم.
  const JUDGMENT_NAME_GUARD = new Set(['حسن', 'عين', 'وجه', 'فاضل',
    'عالم', 'صالح', 'سليم', 'ثبت', 'حجة']);
  function judgmentMatches(text, phrase) {
    const {parts, wordAt, clean} = wordParts(text);
    const nameMarked = new Set([...nameMarkedParts(parts, wordAt, phrase)]
      .map(i => wordAt.indexOf(i)));
    const matches = [];
    for (let s = 0; s < wordAt.length;) {
      if (nameMarked.has(s)) { s++; continue; }
      let hit = null;
      for (const def of JUDGMENT_TERM_DEFS) {
        const n = def.words.length;
        if (s + n > wordAt.length) continue;
        let ok = true;
        for (let k = 0; k < n; k++) {
          const word = clean[s + k];
          const wanted = def.words[k];
          // واو/فاء العطف ملتصقة بأول اللفظ: «وضعيف»، «فثقة».
          const prefixed = k === 0 && word.length === wanted.length + 1
            && (word[0] === 'و' || word[0] === 'ف')
            && word.slice(1) === wanted;
          if (word !== wanted && !prefixed) { ok = false; break; }
          if (nameMarked.has(s + k)) { ok = false; break; }
        }
        if (!ok) continue;
        if (n === 1 && JUDGMENT_NAME_GUARD.has(def.words[0])
            && (clean[s - 1] === 'بن' || clean[s - 1] === 'ابن'
              || clean[s + 1] === 'بن' || clean[s + 1] === 'ابن')) continue;
        hit = def;
        break;
      }
      if (hit) {
        matches.push({start: s, end: s + hit.words.length, kind: hit.kind,
          term: hit.term,
          text: wordAt.slice(s, s + hit.words.length)
            .map(i => parts[i]).join(' ')});
        s += hit.words.length;
      } else s++;
    }
    return {parts, wordAt, nameMarked, matches};
  }
  function judgmentTermsIn(text) {
    return judgmentMatches(text, '').matches
      .map(({term, kind, text: found}) => ({term, kind, text: found}));
  }
  function highlightJudgmentTerms(text, phrase) {
    // نص الترجمة: اسم الراوي بلونه، وألفاظ الحكم بلونها حسب نوعها،
    // دون تداخل بين التلوينين ودون تغيير النص الأصلي.
    const {parts, wordAt, nameMarked, matches} = judgmentMatches(text, phrase);
    const kindAt = new Map();
    for (const m of matches)
      for (let s = m.start; s < m.end; s++) kindAt.set(s, m.kind);
    const wordIndex = new Map(wordAt.map((partIndex, s) => [partIndex, s]));
    const kindLabel = {positive: 'لفظ توثيق أو مدح',
      negative: 'لفظ تضعيف أو ذم', mixed: 'لفظ حكم بين بين'};
    return parts.map((part, i) => {
      const s = wordIndex.get(i);
      if (s === undefined) return escapeHtml(part);
      if (nameMarked.has(s))
        return '<mark class="narrator-name-mark">' + escapeHtml(part) + '</mark>';
      const kind = kindAt.get(s);
      return kind
        ? '<mark class="judgment-term judgment-' + kind + '" title="'
          + kindLabel[kind] + '">' + escapeHtml(part) + '</mark>'
        : escapeHtml(part);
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
  // --- Browse books/parts/pages + isnad narrator linking (pure, testable) ---
  function nameKey(value) {
    return normalize(value)
      .replace(/^[\d\s\-ـ*()[\]]+/, '')
      .replace(/[()[\]{}*،,:؛.!؟"'«»]/g, ' ')
      .replace(/\s+ابن\s+/g, ' بن ')
      .replace(/(^|\s)(أبي|ابي|أبا|ابا)(\s|$)/g, '$1ابو$3')
      .replace(/عبدال/g, 'عبد ال')
      .replace(/\s+عليه السلام\s*$/, '')
      .replace(/\s+/g, ' ').trim();
  }
  function cleanNarratorName(raw) {
    let name = String(raw || '')
      .replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ')
      .replace(/\s+/g, ' ').trim()
      .replace(/^[،,و]\s*/, '')
      .replace(/^(أخبرنا|اخبرنا|حدثنا|روى|روي|وبهذا الاسناد|وبهذا الإسناد)\s+/, '')
      .replace(/\s+(جميعا|جميعًا|وغيره|رفعه|عليه السلام|رضي الله عنه)$/, '')
      .replace(/[،,:؛.]+$/, '').trim();
    return name;
  }
  function splitConjoined(part) {
    // «محمد بن الحسن وعلي بن محمد» اسمان، دون كسر أسماء مثل «عبد الرحمن».
    const out = [];
    let rest = part.trim();
    while (rest) {
      const m = /\s+و(?=(?:أبو|ابو|أبي|ابن|علي|محمد|أحمد|الحسين|الحسن|إبراهيم|ابراهيم|عبد|جعفر|موسى|يونس|حماد|صفوان|سهل|إسماعيل|اسماعيل|القاسم|الفضل|هشام|زرارة|بشير|سيف|إدريس|ادريس|النوفلي|السكوني|ال)\S*(?:\s+بن\s+|\s|$))/.exec(rest);
      if (!m || m.index < 3) { out.push(rest); break; }
      out.push(rest.slice(0, m.index).trim());
      rest = rest.slice(m.index + 2).trim();
    }
    return out;
  }
  function extractIsnads(text) {
    const chains = [];
    for (const rawPara of String(text || '').split(/\n+/)) {
      let para = rawPara.replace(/\s+/g, ' ').trim();
      if (!para.includes(' عن ')) continue;
      const numbered = /(?:^|\s)(\d+\s*[-ـ]\s*)/.exec(para);
      if (numbered && numbered.index > 0) para = para.slice(numbered.index).trim();
      const firstAn = para.indexOf(' عن ');
      const looksLikeChain = /^\d+\s*[-ـ]/.test(para)
        || /^(أخبرنا|اخبرنا|حدثنا|روى|روي|وبهذا|عدة من أصحابنا|وفي رواية|وفي حديث)/.test(para)
        || (firstAn >= 0 && firstAn < 220 && /\sقال[:\s]/.test(para));
      if (!looksLikeChain) continue;
      let end = para.length;
      const endMatch = /\s(?:قال[:\s]|قال:|يقول|سمعت|رفعه قال)/.exec(para.slice(firstAn));
      if (endMatch) end = firstAn + endMatch.index;
      const chainText = para.slice(0, end).replace(/^\d+\s*[-ـ]\s*/, '').trim();
      if (!chainText.includes(' عن ') && !/^(أخبرنا|حدثنا)/.test(chainText)) continue;
      const narrators = [];
      for (const segment of chainText.split(/\s*،?\s+عن\s+/)) {
        for (const piece of splitConjoined(segment)) {
          const name = cleanNarratorName(piece);
          if (name.length >= 2 && name.length <= 60
              && !/^(باب|كتاب)\b/.test(name)
              && !/عليه السلام$/.test(name)) {
            const endpoint = /^(أبي|ابي|أبو|ابو) (عبدالله|عبد الله|جعفر)$/.test(name)
              || /^(آبائه|ابائه|أبيه|ابيه|أبوه|ابوه)$/.test(name);
            narrators.push(endpoint ? {name, endpoint: true} : name);
          }
        }
      }
      if (narrators.length >= 2) chains.push({text: chainText, narrators});
    }
    return chains;
  }
  const INLINE_NARRATOR_BOOKS = ['الكافي', 'وسائل الشيعة', 'الاستبصار', 'من لا يحضره الفقيه'];
  function narratorOccurrences(text, book) {
    // مواضع أسماء الرواة داخل نص الصفحة نفسه، بترتيب ورودها في الأسانيد،
    // حتى تُضغط مباشرة أثناء تصفح الكافي والوسائل والاستبصار والفقيه.
    if (!INLINE_NARRATOR_BOOKS.includes(book)) return [];
    const source = String(text || '');
    const occurrences = [];
    let cursor = 0;
    for (const chain of extractIsnads(source)) {
      const names = chain.narrators.map(n => typeof n === 'string' ? n : n.name);
      chain.narrators.forEach((item, idx) => {
        const name = names[idx];
        const endpoint = typeof item !== 'string' && !!item.endpoint;
        const start = source.indexOf(name, cursor);
        if (start < 0) return;
        const end = start + name.length;
        cursor = end;
        if (!endpoint) occurrences.push({start, end, name,
          context: {prev: idx ? names[idx - 1] : null,
            next: names[idx + 1] || null, book}});
      });
    }
    return occurrences;
  }
  const BOOK_PRIORITY = {'معجم رجال الحديث': 0, 'تنقيح المقال في علم الرجال': 1,
    'رجال النجاشي': 2, 'اختيار معرفة الرجال': 3, 'رجال الشيخ الطوسي': 4,
    'رجال الطوسي': 5, 'رجال ابن داود': 6, 'رجال البرقي': 7,
    'الرجال لابن الغضائري': 8, 'رجال الخاقاني': 9};
  function clueList(entry, index) {
    const clues = entry && entry[7];
    if (!clues || !clues[index]) return [];
    return String(clues[index]).split('|').filter(Boolean);
  }
  function keysMatch(a, b) {
    // مطابقة اسمين بمفتاحيهما: تطابق، أو أحدهما بداية الآخر بحد كلمة،
    // مع تجاهل «ال» التعريف في اللقب المفرد (السكوني/سكوني).
    if (!a || !b) return false;
    const strip = k => k.replace(/^ال/, '');
    if (a === b || strip(a) === strip(b)) return true;
    if (a.startsWith(b + ' ') || b.startsWith(a + ' ')) return true;
    // لقب مفرد داخل اسم كامل: النوفلي داخل الحسين بن يزيد النوفلي.
    if (!a.includes(' ') && b.split(' ').includes(a)) return true;
    if (!b.includes(' ') && a.split(' ').includes(b)) return true;
    return false;
  }
  function contextScore(candidate, context) {
    // سياق السند: prev = الراوي عنه، next = المروي عنه، book = كتاب الرواية.
    // النقاط من عبارات صريحة في الترجمة فقط (شيوخ/تلاميذ/لقب)، مع سبب لكل نقطة.
    const ctx = context || {};
    const prevKey = ctx.prev ? nameKey(ctx.prev) : '';
    const nextKey = ctx.next ? nameKey(ctx.next) : '';
    let score = 0;
    const reasons = [];
    let direct = false;
    // كنية صريحة في السند تقابل الاسم في الترجمة: أبو عبدالله = جعفر الصادق.
    const teacherMatch = t => keysMatch(t, nextKey)
      || (nextKey === 'ابو عبد الله' && ['جعفر الصادق', 'جعفر بن محمد', 'الصادق'].includes(t));
    if (nextKey && candidate.teachers.some(teacherMatch)) {
      score += 4; direct = true;
      reasons.push('ترجمته تذكر أنه يروي عن «' + ctx.next + '» وهو المروي عنه في هذا السند');
    }
    if (prevKey && candidate.students.some(s => keysMatch(s, prevKey))) {
      score += 4; direct = true;
      reasons.push('ترجمته تذكر أن «' + ctx.prev + '» يروي عنه وهو الراوي عنه في هذا السند');
    }
    if (!prevKey && ctx.book === 'الكافي'
        && candidate.students.some(s => keysMatch(s, 'الكليني') || keysMatch(s, 'محمد بن يعقوب'))) {
      score += 3;
      reasons.push('في أول سند الكافي، وترجمته تذكر رواية الكليني (محمد بن يعقوب) عنه');
    }
    // مكافأة اللقب فقط إن كان اللقب هو الاسم نفسه تمامًا، مع مطابقة
    // عنوان أو شيخ/تلميذ، حتى لا يتصدر لقب عابر أو هوية أطول من الاسم.
    if (candidate.aliasExact && candidate.aliases.some(a => keysMatch(a, nameKey(ctx.name || '')))
        && candidate.aliases.some(a => a === nameKey(ctx.name || ''))
        && (candidate.score >= 1 || direct)) {
      score += 2;
      reasons.push('الاسم لقب/عنوان صريح في ترجمته: «' + candidate.title + '»');
    }
    return {score, reasons, direct};
  }
  function explicitVerdicts(list) {
    // غياب الحكم في مصدر مستخرج/قائمة لا يلغي حكمًا صريحًا وحيدًا
    // في مصدر آخر بنفس العنوان التام؛ التعارض الصريح وحده يمنع الحسم.
    return [...new Set((list || []).map(c => c.verdict)
      .filter(v => v && v !== 'غير محسوم'))];
  }
  function matchNarrator(name, narratorData, context) {
    const key = nameKey(name);
    const books = (narratorData && narratorData.books) || [];
    const candidates = [];
    if (key.length >= 3) {
      for (const e of (narratorData && narratorData.entries) || []) {
        const titleKey = nameKey(e[1]);
        let score = 0;
        if (titleKey === key) score = 3;
        else if (titleKey.startsWith(key + ' ')) score = 2;
        else if (titleKey.includes(key)) score = 1;
        const aliases = clueList(e, 0);
        const aliasExact = aliases.some(a => keysMatch(a, key));
        // اللقب وحده لا يعطي درجة عنوان؛ قد يكون لقب شخص آخر مذكور في النص.
        if (!score && !aliasExact) continue;
        const candidate = {i: e[0], title: e[1], book: books[e[2]] || '',
          part: e[3], page: e[4], pages: [e[4]], verdict: e[5], evidence: e[6] || '',
          sourceNote: e[8] || '', score,
          aliases, teachers: clueList(e, 1), students: clueList(e, 2),
          aliasExact, contextScore: 0, reasons: []};
        const ctx = contextScore(candidate, Object.assign({}, context, {name}));
        candidate.contextScore = ctx.score;
        candidate.reasons = ctx.reasons;
        candidate.direct = ctx.direct;
        candidate.total = ctx.score + candidate.score * 2;
        candidates.push(candidate);
      }
    }
    // مواضع قائمة البرقي لنفس الاسم تُعرض مرشحًا واحدًا بصفحاته،
    // حتى لا تزحم قائمة المرشحين ولا تُحسب ترجمات مستقلة.
    const deduped = [], barqiSeen = new Map();
    for (const candidate of candidates) {
      if (candidate.book === 'رجال البرقي' && candidate.sourceNote.includes('قائمة أصحاب')) {
        const dedupeKey = nameKey(candidate.title) + '|' + candidate.verdict;
        if (barqiSeen.has(dedupeKey)) {
          barqiSeen.get(dedupeKey).pages.push(candidate.page);
          continue;
        }
        barqiSeen.set(dedupeKey, candidate);
      }
      deduped.push(candidate);
    }
    candidates.length = 0;
    candidates.push(...deduped);
    const hasContext = !!(context && (context.prev || context.next || context.book));
    candidates.sort((a, b) => (hasContext ? b.total - a.total : b.score - a.score)
      || b.score - a.score || b.contextScore - a.contextScore
      || (BOOK_PRIORITY[a.book] ?? 99) - (BOOK_PRIORITY[b.book] ?? 99)
      || a.title.length - b.title.length || a.i - b.i);
    const top = candidates.slice(0, 8);
    // كل أقوال كتب الرجال في هذا الاسم للوحة المنبثقة: عنوان يبدأ بالاسم
    // أو لقب صريح، دون أقارب يرد الاسم داخل عناوينهم. مواضع قائمة البرقي
    // المجموعة تُحسب بعدد صفحاتها، فيظهر عدد صريح لكل كتاب.
    const sayings = candidates
      .filter(c => c.score >= 2 || c.aliasExact)
      .sort((a, b) => (BOOK_PRIORITY[a.book] ?? 99) - (BOOK_PRIORITY[b.book] ?? 99) || a.i - b.i);
    const countsMap = new Map();
    for (const c of sayings)
      countsMap.set(c.book, (countsMap.get(c.book) || 0) + (c.pages ? c.pages.length : 1));
    const countsByBook = [...countsMap.entries()]
      .map(([book, count]) => ({book, count}));
    const withSayings = result => Object.assign(result, {sayings, countsByBook});
    if (!top.length) return {name, status: 'none', verdict: 'غير محسوم', candidates: [], sayings: [], countsByBook: []};
    // نتيجة الاسم وحده قبل السياق، حتى لا يلغي سياق ضعيف حكمًا كان محسومًا.
    const byTitle = [...candidates].sort((a, b) => b.score - a.score
      || (BOOK_PRIORITY[a.book] ?? 99) - (BOOK_PRIORITY[b.book] ?? 99)
      || a.title.length - b.title.length || a.i - b.i);
    const baseBest = byTitle.filter(c => c.score === byTitle[0].score);
    const baseVerdicts = explicitVerdicts(baseBest);
    const baseMatched = byTitle[0].score >= 2 && (baseBest.length === 1 || (byTitle[0].score === 3 && baseVerdicts.length === 1))
      && !(!key.includes(' ') && byTitle[0].score < 3);
    const baseVerdict = baseVerdicts.length === 1 ? baseVerdicts[0] : 'غير محسوم';
    if (hasContext && baseMatched
        && !(top[0].i === byTitle[0].i && top[0].direct && top[0].contextScore >= 4)
        && !(top[0].i !== byTitle[0].i && top[0].direct && top[0].contextScore >= 8)) {
      const ordered = [byTitle[0], ...top.filter(c => c.i !== byTitle[0].i)].slice(0, 8);
      return withSayings({name, status: 'matched', verdict: baseVerdict !== 'غير محسوم' ? baseVerdict : byTitle[0].verdict,
        confidence: 'عالية', reasons: byTitle[0].reasons, candidates: ordered});
    }
    // تمييز بالسياق: مطابقة شيخ/تلميذ مباشرة وفارق واضح عن الثاني.
    // عندها تُعرف الهوية ولو بقي الحكم نفسه «غير محسوم/مختلف فيه».
    // وإن تقارب مرشحان يبدوان لنفس الشخص (لقب مميز مشترك) فالهوية مميزة
    // والأحكام معروضة من مصدريهما دون فرض حكم واحد.
    if (hasContext && top[0].direct && top[0].contextScore >= 4) {
      const rivals = top.slice(1).filter(c => c.contextScore > top[0].contextScore - 3);
      const nameTokens = new Set(key.split(' '));
      const distinctive = c => nameKey(c.title).split(' ')
        .filter(t => t.length >= 4 && !nameTokens.has(t) && t !== 'بن');
      const samePerson = rivals.length > 0 && rivals.every(c =>
        distinctive(c).some(t => distinctive(top[0]).includes(t)));
      if (!rivals.length || samePerson) {
        const verdicts = [...new Set([top[0], ...rivals].map(c => c.verdict)
          .filter(v => v !== 'غير محسوم'))];
        return withSayings({name, status: 'distinguished',
          verdict: verdicts.length === 1 ? verdicts[0]
            : verdicts.length > 1 ? 'مختلف فيه' : 'غير محسوم',
          confidence: top[0].contextScore >= 7 ? 'عالية' : 'متوسطة',
          reasons: top[0].reasons.concat(samePerson
            ? ['أقرب المرشحين مصادر أخرى تبدو لنفس الشخص باللقب المميز المشترك، وأحكامها معروضة عند كل مصدر'] : []),
          candidates: top});
      }
    }
    if (hasContext) {
      // بلا تمييز كافٍ: مرشحون مرتبون بالأقرب سياقيًا، ولا حكم مفروض.
      // لكن مطابقة عنوان تام وحيدة الحكم لا يلغيها السياق الضعيف.
      const exact = candidates.filter(c => c.score === 3);
      const exactVerdicts = explicitVerdicts(exact);
      const single = exact.length === 1 && top[0] === exact[0];
      if (single || (top[0].score === 3 && exactVerdicts.length === 1)) {
        return withSayings({name, status: 'matched',
          verdict: exactVerdicts.length === 1 ? exactVerdicts[0] : top[0].verdict,
          confidence: 'عالية', reasons: top[0].reasons, candidates: top});
      }
      return withSayings({name, status: 'ambiguous',
        verdict: baseVerdict !== 'غير محسوم' ? baseVerdict : 'غير محسوم',
        confidence: 'غير محسومة', reasons: top[0].reasons, candidates: top});
    }
    // لقب مفرد مثل «السكوني» قد يطابق غير المقصود: لا حكم إلا بعنوان مطابق تمامًا.
    if (!key.includes(' ') && top[0].score < 3)
      return withSayings({name, status: 'ambiguous', verdict: 'غير محسوم', candidates: top});
    const bestScore = top[0].score;
    const best = candidates.filter(c => c.score === bestScore);
    const verdicts = explicitVerdicts(best);
    const ambiguous = best.length > 1 && !(bestScore === 3 && verdicts.length === 1);
    return withSayings({name, status: ambiguous ? 'ambiguous' : 'matched',
      verdict: verdicts.length === 1 ? verdicts[0]
        : best.length === 1 ? best[0].verdict : 'غير محسوم',
      candidates: top});
  }

  // --- مدخل واحد مجمّع للكتب الرجالية الشيعية وصفحة الراوي ---
  const RIJAL_JUNK_KEYS = new Set(['والاستبصار', 'والتهذيب', 'الا ان فيه',
    'قوله اعلي الله مقامه', 'رجال النجاشي ص', '']);
  function rijalEntries(narratorData) {
    const books = (narratorData && narratorData.books) || [];
    return ((narratorData && narratorData.entries) || []).map(e => ({
      i: e[0], title: e[1], book: books[e[2]] || '', part: e[3],
      page: e[4], pages: [e[4]], positions: 1, verdict: e[5], evidence: e[6] || '',
      sourceNote: e[8] || '', key: nameKey(e[1]),
      aliases: clueList(e, 0), teachers: clueList(e, 1), students: clueList(e, 2)
    })).filter(e => e.key.length >= 3 && !RIJAL_JUNK_KEYS.has(e.key)
      && e.key.split(' ').length <= 10 && !/^باب\s/.test(e.key));
  }
  function rijalBookStats(narratorData) {
    const entries = rijalEntries(narratorData);
    return ((narratorData && narratorData.books) || []).map(book => ({
      book, entries: entries.filter(e => e.book === book).length
    })).sort((a, b) => (BOOK_PRIORITY[a.book] ?? 99) - (BOOK_PRIORITY[b.book] ?? 99));
  }
  function verdictSummary(entries) {
    const known = [...new Set(entries.map(e => e.verdict)
      .filter(v => v && v !== 'غير محسوم'))];
    if (!known.length) return 'غير محسوم';
    if (known.length === 1) return known[0];
    return 'أحكام متعددة';
  }
  function searchRijalNarrators(query, narratorData, limit) {
    const key = nameKey(query);
    if (key.length < 3) return [];
    const qTokens = key.split(' ');
    const groups = new Map();
    for (const entry of rijalEntries(narratorData)) {
      let score = 0;
      if (entry.key === key) score = 100;
      else if (entry.key.startsWith(key + ' ')) score = 80;
      else if (qTokens.every(t => entry.key.split(' ').includes(t))) score = 60;
      else if (entry.key.startsWith(qTokens[0] + ' ')) score = 35;
      else if (entry.key.includes(key)) score = 25;
      if (!score) continue;
      if (!groups.has(entry.key)) groups.set(entry.key, {key: entry.key, entries: [], score: 0});
      const group = groups.get(entry.key);
      group.entries.push(entry);
      group.score = Math.max(group.score, score);
    }
    return [...groups.values()].map(group => {
      group.entries.sort((a, b) =>
        (BOOK_PRIORITY[a.book] ?? 99) - (BOOK_PRIORITY[b.book] ?? 99) || a.i - b.i);
      // مواضع البرقي المتكررة لنفس الاسم تُجمع عرضًا واحدًا بصفحاتها؛
      // التجميع للعرض فقط ولا يعني حسم اتحاد الشخص في كل قائمة.
      const displayEntries = [], barqiByKey = new Map();
      for (const entry of group.entries) {
        if (entry.book === 'رجال البرقي' && entry.sourceNote.includes('قائمة أصحاب')) {
          if (barqiByKey.has(entry.key)) {
            const first = barqiByKey.get(entry.key);
            first.pages.push(entry.page);
            first.positions++;
            continue;
          }
          barqiByKey.set(entry.key, entry);
        }
        displayEntries.push(entry);
      }
      group.entries = displayEntries;
      const titles = group.entries.map(e => e.title);
      group.name = titles.sort((a, b) => a.length - b.length)[0];
      group.books = [...new Set(group.entries.map(e => e.book))];
      group.verdict = verdictSummary(group.entries);
      group.ambiguous = group.entries.length > 1;
      return group;
    }).sort((a, b) => b.score - a.score || b.entries.length - a.entries.length
      || a.name.length - b.name.length).slice(0, limit || 30);
  }
  function browseTarget(browse, section, title, part, page) {
    const book = ((browse && browse.books) || [])
      .find(b => b.section === section && b.title === title);
    if (!book) return null;
    const wantedPage = Math.max(1, Number(page) || 1);
    if (book.reliablePart) {
      const unit = book.units.find(u => String(u.part) === String(part)) || book.units[0];
      const clamped = Math.min(Math.max(wantedPage, unit.pageStart), unit.pageEnd);
      return {book, unit, exact: String(unit.part) === String(part) && clamped === wantedPage,
        page: clamped, recordI: unit.start + (clamped - unit.pageStart),
        sequenceRecordI: null};
    }
    // حقل الجزء هنا وحدة/باب يصل 255، لا جزء مطبوع موثوق: أقرب وحدة
    // بنفس القيمة، مع سجل التسلسل داخل الكتاب إن وُجد، دون ادعاء صفحة جزء.
    const unit = book.units.find(u => String(u.part) === String(part)) || book.units[0];
    const clamped = Math.min(Math.max(wantedPage, unit.pageStart), unit.pageEnd);
    const sequenceRecordI = book.start + wantedPage - 1 <= book.end
      ? book.start + wantedPage - 1 : null;
    return {book, unit, exact: false, page: clamped,
      recordI: unit.start + (clamped - unit.pageStart), sequenceRecordI};
  }
  return {normalize, terms, escapeHtml, highlight, highlightPhrase,
    highlightJudgmentTerms, judgmentTermsIn, JUDGMENT_TERMS,
    snippet, search, toggleBookmark, bookmarks,
    decodePostings, expandTerm, shardKey, resolveShardKey, termIds, indexSearch,
    paginate, bookForId, summarizeHits, groupRecords,
    nameKey, cleanNarratorName, extractIsnads, narratorOccurrences, INLINE_NARRATOR_BOOKS,
    matchNarrator, contextScore, browseTarget,
    rijalEntries, rijalBookStats, verdictSummary, searchRijalNarrators};
});
