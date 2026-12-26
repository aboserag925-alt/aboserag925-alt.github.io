'use strict';
const S = window.DirayaSearch;
const $ = id => document.getElementById(id);
const sectionNames = {hadith:'كتب الحديث', rijal:'كتب الرجال', sunni:'رواة أهل السنة'};
const PAGE_SIZE = 100, PHRASE_VERIFY_LIMIT = 5000;
let manifest = null, vocab = null, sectionRanges = {};
let current = null, currentQuery = '', currentMode = 'all';
let searchState = null;
const recordShardCache = new Map(), indexShardCache = new Map();

async function fetchJson(path){
  const r = await fetch(path);
  if (!r.ok) throw new Error(path + ' ' + r.status);
  return r.json();
}
function updateBookmarkCount(){ $('bookmarkCount').textContent = S.bookmarks(localStorage).length; }
function bookMeta(record){
  return (manifest.books || []).find(b => b.section === record.section && b.title === record.book) || {};
}
async function loadRecord(i){
  const shardNo = Math.floor(i / manifest.recordsPerShard);
  if (!recordShardCache.has(shardNo))
    recordShardCache.set(shardNo, fetchJson('data/full/' + manifest.recordShards[shardNo].file));
  const shard = await recordShardCache.get(shardNo);
  return shard.find(r => r.i === i) || null;
}
async function ensureVocab(){
  if (!vocab) vocab = await fetchJson('data/full/' + manifest.vocabFile);
  return vocab;
}
async function loadIndexShardsFor(terms){
  await ensureVocab();
  const keys = new Set();
  for (const term of terms)
    for (const token of S.expandTerm(vocab, term)) {
      const key = S.resolveShardKey(token, manifest.indexShards);
      if (key) keys.add(key);
    }
  const shardsByKey = {};
  await Promise.all([...keys].map(async key => {
    if (!indexShardCache.has(key))
      indexShardCache.set(key, fetchJson('data/full/' + manifest.indexShards[key].file));
    shardsByKey[key] = await indexShardCache.get(key);
  }));
  return shardsByKey;
}
function bookRangeOf(record){
  const book = bookMeta(record);
  return (book.ranges || []).find(([a, b]) => record.i >= a && record.i <= b) || [record.i, record.i];
}
async function openRecord(record, query, mode){
  current = record; currentQuery = query || ''; currentMode = mode || 'all';
  $('readerSection').textContent = sectionNames[record.section] || record.section;
  $('readerTitle').textContent = record.title || record.book;
  $('metaBook').textContent = record.book;
  $('metaPart').textContent = record.part;
  $('metaPage').textContent = record.page;
  $('metaEdition').textContent = bookMeta(record).edition || 'بيانات الطبعة غير متوفرة في المستخرج';
  $('readerText').innerHTML = S.highlight(record.text, currentQuery, currentMode);
  $('bookPages').hidden = true;
  const [start, end] = bookRangeOf(record);
  $('saveBtn').disabled = false; $('fullBookBtn').disabled = false;
  $('prevBtn').disabled = record.i <= start;
  $('nextBtn').disabled = record.i >= end;
  $('prevBtn').onclick = async () => { const r = await loadRecord(record.i - 1); if (r) openRecord(r, currentQuery, currentMode); };
  $('nextBtn').onclick = async () => { const r = await loadRecord(record.i + 1); if (r) openRecord(r, currentQuery, currentMode); };
  $('saveBtn').textContent = S.bookmarks(localStorage).some(b => b.id === record.id) ? 'إلغاء حفظ الصفحة' : 'حفظ الصفحة';
  localStorage.setItem('diraya-last-reading', record.id);
  document.querySelector('.reader').scrollIntoView({behavior:'smooth', block:'start'});
}
function renderGrouped(records, query, mode){
  const box = $('results');
  box.innerHTML = records.length ? '' : '<p class="empty">لا نتائج مطابقة بعد تطبيق الأقسام والاستبعاد.</p>';
  for (const group of S.groupRecords(records)) {
    const head = document.createElement('h3');
    head.className = 'group-head';
    head.innerHTML = S.escapeHtml(sectionNames[group.section] || group.section) + ' · ' +
      S.escapeHtml(group.book) + ' <span>(' + group.records.length.toLocaleString('ar-EG') + ' في هذه الصفحة)</span>';
    box.appendChild(head);
    for (const record of group.records) {
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'result';
      btn.innerHTML = '<div class="meta">' + S.escapeHtml(sectionNames[record.section]) + ' · ' + S.escapeHtml(record.book) + ' · جزء ' + S.escapeHtml(record.part) + ' · صفحة ' + S.escapeHtml(record.page) + '</div>' +
        '<h3>' + S.highlight(record.title || record.book, query, mode) + '</h3><p>' + S.highlight(S.snippet(record.text, query, mode), query, mode) + '</p>';
      btn.onclick = () => openRecord(record, query, mode);
      box.appendChild(btn);
    }
  }
}
function renderSummary(summary, label){
  const box = $('groupSummary');
  if (!summary || !summary.total) { box.hidden = true; box.innerHTML = ''; return; }
  const chips = [];
  for (const section of ['hadith', 'rijal', 'sunni'])
    if (summary.bySection[section])
      chips.push('<span class="chip"><strong>' + S.escapeHtml(sectionNames[section]) + '</strong> ' +
        summary.bySection[section].toLocaleString('ar-EG') + '</span>');
  for (const item of summary.byBook.slice(0, 8))
    chips.push('<span class="chip">' + S.escapeHtml(item.book) + ' ' + item.count.toLocaleString('ar-EG') + '</span>');
  if (summary.byBook.length > 8)
    chips.push('<span class="chip">+' + (summary.byBook.length - 8).toLocaleString('ar-EG') + ' كتابًا آخر</span>');
  box.innerHTML = (label ? '<span class="chip"><strong>' + S.escapeHtml(label) + '</strong></span>' : '') + chips.join('');
  box.hidden = false;
}
function renderPagination(info){
  for (const id of ['paginationTop', 'paginationBottom']) {
    const nav = $(id);
    if (!info || info.total <= PAGE_SIZE && !info.hasNext) { nav.hidden = true; nav.innerHTML = ''; continue; }
    nav.hidden = false;
    nav.innerHTML = '';
    const mk = (text, page, disabled) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.disabled = disabled;
      b.onclick = () => showPage(page).catch(showSearchError);
      nav.appendChild(b);
    };
    mk('الأولى', 1, !info.hasPrev);
    mk('السابق', info.page - 1, !info.hasPrev);
    const span = document.createElement('span'); span.className = 'page-info';
    span.textContent = 'صفحة ' + info.page.toLocaleString('ar-EG') +
      (info.pages ? ' من ' + info.pages.toLocaleString('ar-EG') : ' (يوجد المزيد)') +
      ' · يعرض ' + info.start.toLocaleString('ar-EG') + '–' + info.end.toLocaleString('ar-EG');
    nav.appendChild(span);
    mk('التالي', info.page + 1, !info.hasNext);
    if (info.pages) mk('الأخيرة', info.pages, !info.hasNext);
  }
}
function setCount(text){ $('resultCount').textContent = text; }
async function ensurePhraseVerified(needed){
  const st = searchState, phrase = S.normalize(st.query);
  const limit = Math.min(st.hits.length, PHRASE_VERIFY_LIMIT);
  while (st.verified.length < needed && st.scanned < limit) {
    const batch = st.hits.slice(st.scanned, Math.min(limit, st.scanned + 50));
    st.scanned += batch.length;
    const records = await Promise.all(batch.map(h => loadRecord(h.i)));
    for (const record of records)
      if (record && S.normalize(record.book + ' ' + record.title + ' ' + record.text).includes(phrase))
        st.verified.push(record);
  }
  st.exhausted = st.scanned >= limit;
}
async function showPage(page){
  const st = searchState;
  if (!st) return;
  $('results').innerHTML = '<p class="empty">جاري تحميل الصفحة…</p>';
  if (st.kind === 'phrase') {
    await ensurePhraseVerified(page * PAGE_SIZE);
    let pg = S.paginate(st.verified, page, PAGE_SIZE);
    if (!pg.items.length && pg.page > 1) pg = S.paginate(st.verified, pg.pages, PAGE_SIZE);
    st.page = pg.page;
    const more = !st.exhausted || st.verified.length > pg.end;
    renderGrouped(pg.items, st.query, st.mode);
    renderSummary(S.summarizeHits(st.verified.map(r => ({i: r.i})), manifest.books),
      st.exhausted ? 'تجميع النتائج' : 'تجميع ما تم التحقق منه حتى الآن');
    renderPagination({page: pg.page, pages: st.exhausted ? pg.pages : null,
      start: pg.start, end: pg.end, total: st.verified.length,
      hasPrev: pg.hasPrev, hasNext: more});
    setCount(st.verified.length.toLocaleString('ar-EG') + (st.exhausted ? '' : '+') + ' نتيجة عبارة مطابقة' +
      (st.hits.length > PHRASE_VERIFY_LIMIT ? ' · التحقق بحد أول ' + PHRASE_VERIFY_LIMIT.toLocaleString('ar-EG') + ' مرشحًا' : '') +
      (st.elapsedMs != null ? ' · زمن أول عرض ' + (st.elapsedMs / 1000).toFixed(1) + ' ث' : ''));
    return;
  }
  const source = st.kind === 'records' ? st.records : st.hits;
  const pg = S.paginate(source, page, PAGE_SIZE);
  st.page = pg.page;
  const records = st.kind === 'records' ? pg.items
    : (await Promise.all(pg.items.map(h => loadRecord(h.i)))).filter(Boolean);
  renderGrouped(records, st.query, st.mode);
  renderSummary(S.summarizeHits(
    (st.kind === 'records' ? st.records : st.hits).map(x => ({i: x.i})), manifest.books), 'تجميع النتائج');
  renderPagination({page: pg.page, pages: pg.pages, start: pg.start, end: pg.end,
    total: pg.total, hasPrev: pg.hasPrev, hasNext: pg.hasNext});
  setCount(pg.total.toLocaleString('ar-EG') + ' نتيجة' +
    (st.note ? ' · ' + st.note : '') +
    (st.elapsedMs != null ? ' · زمن أول عرض ' + (st.elapsedMs / 1000).toFixed(1) + ' ث' : ''));
}
function showSearchError(){
  $('results').innerHTML = '<p class="empty">تعذر تحميل الفهرس. شغّل المعاينة عبر خادم محلي كما في README.</p>';
}
async function runSearch(query, exclude, mode, sections){
  const started = performance.now();
  const qTerms = S.terms(query).filter(t => t.length >= 2);
  const exTerms = S.terms(exclude).filter(t => t.length >= 2);
  if (!qTerms.length) {
    searchState = null;
    $('results').innerHTML = '<p class="empty">اكتب كلمة من حرفين على الأقل للبحث في البيانات الكاملة.</p>';
    setCount(''); renderSummary(null); renderPagination(null);
    return;
  }
  $('results').innerHTML = '<p class="empty">جاري البحث في الفهرس…</p>';
  const shardsByKey = await loadIndexShardsFor(qTerms.concat(exTerms));
  const hits = S.indexSearch(vocab, shardsByKey, {query, exclude, mode, sections, sectionRanges});
  searchState = mode === 'phrase'
    ? {kind:'phrase', hits, verified:[], scanned:0, exhausted:false, query, mode, page:1, elapsedMs:null}
    : {kind:'hits', hits, query, mode, page:1, elapsedMs:null};
  await showPage(1);
  searchState.elapsedMs = performance.now() - started;
  await showPage(1); // re-render count with timing; records/shards are cached
}
async function init(){
  manifest = await fetchJson('data/full/manifest.json');
  let at = 0;
  for (const section of ['rijal', 'hadith', 'sunni']) {
    sectionRanges[section] = [at, at + manifest.counts[section] - 1];
    at += manifest.counts[section];
  }
  $('dataHint').textContent = 'البيانات الكاملة مربوطة بفهرس وتحميل كسول: ' +
    manifest.totalRecords.toLocaleString('ar-EG') + ' سجلًا (رجال ' +
    manifest.counts.rijal.toLocaleString('ar-EG') + '، حديث ' +
    manifest.counts.hadith.toLocaleString('ar-EG') + '، رواة أهل السنة ' +
    manifest.counts.sunni.toLocaleString('ar-EG') + ')، ولا تُحمّل كلها في المتصفح مرة واحدة.';
  updateBookmarkCount();
  const m = /^rec-(\d+)$/.exec(localStorage.getItem('diraya-last-reading') || '');
  if (m) { const r = await loadRecord(Number(m[1])); if (r) openRecord(r, '', 'all'); }
}
$('searchForm').addEventListener('submit', event => {
  event.preventDefault();
  const query = $('query').value, exclude = $('exclude').value;
  const mode = document.querySelector('input[name=mode]:checked').value;
  const sections = [...document.querySelectorAll('input[name=section]:checked')].map(x => x.value);
  runSearch(query, exclude, mode, sections).catch(showSearchError);
});
$('saveBtn').addEventListener('click', () => {
  if (!current) return;
  const result = S.toggleBookmark(localStorage, current); updateBookmarkCount();
  $('saveBtn').textContent = result.saved ? 'إلغاء حفظ الصفحة' : 'حفظ الصفحة';
});
$('fullBookBtn').addEventListener('click', () => {
  if (!current) return;
  const book = bookMeta(current), box = $('bookPages');
  box.hidden = false;
  box.innerHTML = '<strong>صفحات الكتاب (' + (book.count || 0).toLocaleString('ar-EG') + ' سجلًا) — تُحمّل عند الطلب:</strong> ';
  const [start, end] = bookRangeOf(current);
  const showEnd = Math.min(end, start + 199);
  for (let i = start; i <= showEnd; i++) {
    const b = document.createElement('button'); b.type = 'button';
    b.textContent = 'سجل ' + (i - start + 1);
    b.onclick = async () => { const r = await loadRecord(i); if (r) openRecord(r, currentQuery, currentMode); };
    box.appendChild(b);
  }
  if (end > showEnd) {
    const more = document.createElement('span');
    more.textContent = ' … وباقي الصفحات بالتنقل السابق/التالي من صفحة القراءة.';
    box.appendChild(more);
  }
});
$('bookmarksBtn').addEventListener('click', async () => {
  const saved = [];
  for (const b of S.bookmarks(localStorage)) {
    const m = /^rec-(\d+)$/.exec(b.id || '');
    if (m) { const r = await loadRecord(Number(m[1])); if (r) saved.push(r); }
  }
  searchState = {kind:'records', records:saved, query:'', mode:'all', page:1,
    elapsedMs:null, note:'صفحة محفوظة'};
  showPage(1).catch(showSearchError);
});
$('fontSize').addEventListener('input', e => { $('readerText').style.fontSize = e.target.value + 'px'; });
init().catch(() => { $('results').innerHTML = '<p class="empty">تعذر تحميل بيانات المكتبة الكاملة. شغّل المعاينة عبر خادم محلي كما في README.</p>'; });
