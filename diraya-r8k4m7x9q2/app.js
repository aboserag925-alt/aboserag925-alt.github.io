'use strict';
const S = window.DirayaSearch;
const $ = id => document.getElementById(id);
const sectionNames = {hadith:'كتب الحديث', rijal:'كتب الرجال', sunni:'رواة أهل السنة'};
const PAGE_SIZE = 100, PHRASE_VERIFY_LIMIT = 5000;
let manifest = null, vocab = null, sectionRanges = {};
let browseData = null, narratorData = null, narratorPromise = null;
let browseState = {section:'hadith', bookTitle:'الكافي', unitIndex:0, pageRangeStart:1};
let narrationReturn = null;
let rijalCandidates = [];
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
// أطول بداية من عنوان الترجمة موجودة فعلًا متصلة في نص الصفحة،
// حتى يقف التلوين عند عنوان الترجمة نفسه لا عند ذكر سابق للاسم،
// وحتى لو انقطع العنوان عند آخر الصفحة (كترجمة حفص بن غياث في النجاشي).
function presentNamePhrase(record, titleOrName){
  const tokens = S.terms(titleOrName);
  while (tokens.length && !/[\p{L}]/u.test(tokens[0])) tokens.shift();
  const hay = S.normalize(record && record.text);
  for (let len = Math.min(7, tokens.length); len >= Math.min(3, tokens.length); len--) {
    const phrase = tokens.slice(0, len).join(' ');
    if (phrase && hay.includes(phrase)) return phrase;
  }
  return tokens.slice(0, 3).join(' ') || String(titleOrName || '');
}
function renderReaderText(record){
  const box = $('readerText');
  const occurrences = S.narratorOccurrences(record.text, record.book);
  if (!occurrences.length) {
    box.innerHTML = record.section === 'rijal'
      ? S.highlightJudgmentTerms(record.text, currentQuery)
      : currentMode === 'phrase'
        ? S.highlightPhrase(record.text, currentQuery)
        : S.highlight(record.text, currentQuery, currentMode);
    return;
  }
  let html = '', cursor = 0;
  occurrences.forEach((occ, i) => {
    html += S.highlight(record.text.slice(cursor, occ.start), currentQuery, currentMode);
    html += '<button type="button" class="inline-narrator" data-inline-narrator="' + i
      + '" title="اضغط لعرض ترجمة الراوي وحكمه">'
      + S.highlight(record.text.slice(occ.start, occ.end), currentQuery, currentMode)
      + '</button>';
    cursor = occ.end;
  });
  html += S.highlight(record.text.slice(cursor), currentQuery, currentMode);
  box.innerHTML = html;
  box.querySelectorAll('[data-inline-narrator]').forEach(btn => {
    const occ = occurrences[Number(btn.dataset.inlineNarrator)];
    btn.onclick = () => showNarrator(occ.name, record, null, occ.context)
      .catch(() => {
        openNarratorOverlay();
        $('narratorPanel').innerHTML = '<p class="empty">تعذر تحميل ترجمة الراوي.</p>';
      });
  });
}
async function openRecord(record, query, mode, options){
  current = record; currentQuery = query || ''; currentMode = mode || 'all';
  $('readerSection').textContent = sectionNames[record.section] || record.section;
  $('readerTitle').textContent = record.title || record.book;
  $('metaBook').textContent = record.book;
  $('metaPart').textContent = record.part;
  $('metaPage').textContent = record.page;
  $('metaEdition').textContent = bookMeta(record).edition || 'بيانات الطبعة غير متوفرة في المستخرج';
  renderReaderText(record);
  $('bookPages').hidden = true;
  const [bookStart, bookEnd] = bookRangeOf(record);
  const start = options && options.rangeStart != null ? options.rangeStart : bookStart;
  const end = options && options.rangeEnd != null ? options.rangeEnd : bookEnd;
  $('saveBtn').disabled = false; $('fullBookBtn').disabled = false;
  $('prevBtn').disabled = record.i <= start;
  $('nextBtn').disabled = record.i >= end;
  $('prevBtn').onclick = async () => { const r = await loadRecord(record.i - 1); if (r) openRecord(r, currentQuery, currentMode, options); };
  $('nextBtn').onclick = async () => { const r = await loadRecord(record.i + 1); if (r) openRecord(r, currentQuery, currentMode, options); };
  $('saveBtn').textContent = S.bookmarks(localStorage).some(b => b.id === record.id) ? 'إلغاء حفظ الصفحة' : 'حفظ الصفحة';
  localStorage.setItem('diraya-last-reading', record.id);
  renderIsnad(record).catch(() => { $('isnadPanel').hidden = true; });
  document.querySelector('.reader').scrollIntoView({behavior:'smooth', block:'start'});
  if (options && options.scrollToHighlight) {
    // الوصول لموضع الراوي في صفحة ترجمته: الاسم ملوّن ونقف عنده مباشرة.
    requestAnimationFrame(() => {
      const mark = document.querySelector('#readerText .narrator-name-mark')
        || document.querySelector('#readerText mark');
      if (mark) mark.scrollIntoView({behavior:'smooth', block:'center'});
    });
  }
}

function verdictClass(verdict){
  if (verdict === 'ثقة') return 'verdict-thiqa';
  if (verdict === 'ضعيف') return 'verdict-daif';
  if (verdict === 'مجهول/مهمل') return 'verdict-majhul';
  if (verdict === 'حسن') return 'verdict-hasan';
  return 'verdict-unknown';
}
function verdictBadge(verdict){
  return '<span class="verdict ' + verdictClass(verdict) + '">' + S.escapeHtml(verdict) + '</span>';
}
function judgmentLegendHtml(){
  return '<p class="meta judgment-legend">ألفاظ الحكم ملوّنة تلقائيًا في نص الترجمة: ' +
    '<mark class="judgment-term judgment-positive">توثيق ومدح</mark> ' +
    '<mark class="judgment-term judgment-negative">تضعيف وذم</mark> ' +
    '<mark class="judgment-term judgment-mixed">بين بين ومجهول</mark></p>';
}
async function ensureNarrators(){
  if (!narratorPromise) narratorPromise = fetchJson('data/full/narrators.json')
    .then(data => { narratorData = data; return data; });
  return narratorPromise;
}
async function renderIsnad(record){
  const panel = $('isnadPanel'), box = $('isnadChains');
  closeNarratorOverlay(false);
  if (record.section === 'sunni') { panel.hidden = true; return; }
  const chains = S.extractIsnads(record.text);
  if (!chains.length) { panel.hidden = true; box.innerHTML = ''; return; }
  panel.hidden = false;
  box.innerHTML = '<p class="empty">جاري تحميل فهرس الرواة والحكم…</p>';
  await ensureNarrators();
  if (current !== record) return;
  box.innerHTML = '';
  chains.forEach((chain, chainIndex) => {
    const row = document.createElement('div'); row.className = 'isnad-chain';
    const label = document.createElement('strong');
    label.textContent = 'سند ' + (chainIndex + 1) + ':';
    row.appendChild(label);
    chain.narrators.forEach((item, idx) => {
      if (idx) {
        const arrow = document.createElement('span');
        arrow.className = 'isnad-arrow'; arrow.textContent = 'عن';
        row.appendChild(arrow);
      }
      const name = typeof item === 'string' ? item : item.name;
      if (typeof item !== 'string' && item.endpoint) {
        const chip = document.createElement('span');
        chip.className = 'narrator-endpoint'; chip.textContent = name;
        chip.title = 'موضع إحالة/إمام في السند، لا ترجمة رجالية مستقلة هنا';
        row.appendChild(chip); return;
      }
      const chainNames = chain.narrators.map(n => typeof n === 'string' ? n : n.name);
      const context = {prev: idx ? chainNames[idx - 1] : null,
        next: chainNames[idx + 1] || null, book: record.book};
      const match = S.matchNarrator(name, narratorData, context);
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'narrator-btn';
      btn.title = 'الحكم: ' + match.verdict
        + (match.status === 'distinguished' ? ' · مميَّز بسياق السند بثقة ' + match.confidence : '')
        + (match.reasons && match.reasons.length ? ' · ' + match.reasons[0] : '')
        + ' — اضغط لعرض الترجمة فورًا';
      btn.innerHTML = '<span>' + S.escapeHtml(name) + '</span>' + verdictBadge(match.verdict)
        + (match.status === 'distinguished'
          ? '<span class="verdict verdict-distinguished">مميَّز بالسياق</span>' : '');
      btn.onclick = () => showNarrator(name, record, null, context).catch(() => {
        openNarratorOverlay();
        $('narratorPanel').innerHTML = '<p class="empty">تعذر تحميل ترجمة الراوي.</p>';
      });
      row.appendChild(btn);
    });
    box.appendChild(row);
  });
}
// سبورة الراوي: لوحة منبثقة فوق مكان القراءة، فلا تتحرك الشاشة عن
// الصفحة والسند، والإغلاق يرجع لنفس الموضع والزر الذي فُتحت منه.
let narratorReturnScroll = null, narratorReturnFocus = null;
function openNarratorOverlay(){
  const panel = $('narratorPanel');
  if (panel.hidden || panel.classList.contains('narrator-inline')) {
    narratorReturnScroll = window.scrollY;
    narratorReturnFocus = document.activeElement;
  }
  panel.classList.remove('narrator-inline');
  panel.hidden = false;
  const backdrop = $('narratorBackdrop');
  if (backdrop) backdrop.hidden = false;
  document.body.classList.add('narrator-open');
}
function closeNarratorOverlay(restore){
  const panel = $('narratorPanel');
  if (!panel) return;
  panel.hidden = true;
  panel.classList.remove('narrator-inline');
  const backdrop = $('narratorBackdrop');
  if (backdrop) backdrop.hidden = true;
  document.body.classList.remove('narrator-open');
  if (restore && narratorReturnScroll != null) {
    window.scrollTo(0, narratorReturnScroll);
    if (narratorReturnFocus && narratorReturnFocus.focus)
      narratorReturnFocus.focus({preventScroll: true});
  }
  narratorReturnScroll = null; narratorReturnFocus = null;
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('narratorPanel').hidden
      && !$('narratorPanel').classList.contains('narrator-inline'))
    closeNarratorOverlay(true);
});
async function showNarrator(name, narrationRecord, chosen, context){
  await ensureNarrators();
  const match = S.matchNarrator(name, narratorData, context);
  const panel = $('narratorPanel');
  const candidate = chosen || match.candidates[0] || null;
  const sayings = match.sayings || [];
  const counts = match.countsByBook || [];
  const totalPositions = counts.reduce((sum, x) => sum + x.count, 0);
  let head = '<div class="panel-head"><h3>ترجمة: ' + S.escapeHtml(name) + '</h3>' +
    verdictBadge(match.verdict) +
    '<button type="button" id="narratorClose" class="narrator-close" aria-label="إغلاق اللوحة والرجوع لمكان القراءة">✕ إغلاق</button></div>';
  if (match.status === 'none') {
    head += '<p><strong>مجهول/غير محسوم:</strong> لا توجد مطابقة مؤكدة لهذا الاسم في عناوين كتب الرجال المتاحة، فلا نعرض ترجمة مخترعة.</p>';
  } else if (match.status === 'distinguished') {
    head += '<p><strong>مميَّز بسياق السند بثقة ' + S.escapeHtml(match.confidence) + ':</strong> ' +
      S.escapeHtml((match.reasons || []).join('؛ ')) +
      '. الحكم نفسه من عبارات صريحة في الترجمة، وقد يبقى «غير محسوم» أو «مختلف فيه» ولو عُرفت الهوية.</p>';
  } else if (match.status === 'ambiguous') {
    head += '<p><strong>غير محسوم:</strong> توجد أكثر من ترجمة محتملة بهذا الاسم/اللقب، وسياق السند لا يكفي وحده للتمييز. المرشحون مرتبون بالأقرب سياقيًا مع سبب قرب كل واحد، واختر من القائمة للتحقق؛ لا حكم مفروض من الاسم وحده.</p>';
  } else {
    head += '<p>مطابقة عنوان/موضع مفهرس في كتب الرجال. الحكم مستخرج من عبارة صريحة في الترجمة إن ظهرت، وإلا فهو غير محسوم؛ وغياب الحكم في مصدر مستخرج أو قائمة أصحاب لا يلغي حكمًا صريحًا وحيدًا في مصدر آخر بنفس العنوان.</p>';
  }
  head += judgmentLegendHtml();
  if (counts.length) {
    head += '<h4 class="sayings-title">كل أقوال كتب الرجال فيه — ' +
      totalPositions.toLocaleString('ar-EG') + ' موضعًا مفهرسًا</h4>' +
      '<div class="group-summary narrator-counts">' + counts.map(x =>
        '<span class="chip"><strong>' + S.escapeHtml(x.book) + '</strong>: ' +
        x.count.toLocaleString('ar-EG') + (x.count === 1 ? ' موضع' : ' مواضع') +
        '</span>').join('') + '</div>' +
      '<p class="meta">مواضع قائمة أصحاب البرقي المتكررة معروضة مجمّعة بصفحاتها ومحسوبة بعددها في العدد أعلاه.</p>';
  }
  let candidatesHtml = '';
  if (match.candidates.length) {
    candidatesHtml = '<div class="candidate-list">' + match.candidates.map(c =>
      '<button type="button" class="candidate" data-narrator-i="' + c.i + '">' +
      '<strong>' + S.escapeHtml(c.title) + '</strong> ' + verdictBadge(c.verdict) +
      '<br><span class="meta">' + S.escapeHtml(c.book) + ' · جزء ' + S.escapeHtml(c.part) +
      ' · صفحة ' + S.escapeHtml((c.pages || [c.page]).join('، ')) + '</span>' +
      (c.sourceNote ? '<br><span class="meta">مصدر الفهرسة: ' + S.escapeHtml(c.sourceNote) + '</span>' : '') +
      '<br><span class="meta">اضغط الكارت للدخول إلى موضع الترجمة في الكتاب</span>' +
      (c.reasons && c.reasons.length
        ? '<br><span class="meta">سبب القرب سياقيًا: ' + S.escapeHtml(c.reasons.join('؛ ')) + '</span>' : '') +
      '</button>').join('') + '</div>';
  }
  const sayingsHtml = sayings.length
    ? '<div class="narrator-sayings">' + sayings.map(c =>
      '<article class="rijal-source narrator-saying' +
      (candidate && c.i === candidate.i ? ' narrator-saying-chosen' : '') +
      '" data-saying-i="' + c.i + '" title="اضغط الكارت للدخول إلى موضع الترجمة في الكتاب">' +
      '<h4>' + S.escapeHtml(c.title) + ' ' + verdictBadge(c.verdict) + '</h4>' +
      '<p class="meta">المصدر: ' + S.escapeHtml(c.book) + ' · جزء ' + S.escapeHtml(c.part) +
      ' · صفحة ' + S.escapeHtml((c.pages || [c.page]).join('، ')) +
      (c.pages && c.pages.length > 1
        ? ' (' + c.pages.length.toLocaleString('ar-EG') + ' مواضع قائمة مجمّعة)' : '') +
      (c.sourceNote ? '<br>مصدر الفهرسة: ' + S.escapeHtml(c.sourceNote) : '') +
      (c.evidence ? '<br>دليل الحكم: ' + S.highlightJudgmentTerms(c.evidence) : '<br>لا عبارة حكم صريحة مستخرجة من هذه الترجمة.') +
      '</p><div class="narrator-actions"><button type="button" data-open-saying="' + c.i +
      '">فتح موضعه في كتابه — الاسم ملوّن</button></div>' +
      '<div class="rijal-text" data-saying-text="' + c.i + '">جاري تحميل نص القول…</div>' +
      '</article>').join('') + '</div>'
    : '<p class="empty">لا أقوال مفهرسة معروضة لهذا الاسم.</p>';
  openNarratorOverlay();
  panel.dataset.narratorName = name;
  panel.innerHTML = head + candidatesHtml +
    '<div class="narrator-actions"><button type="button" id="narratorBack">رجوع لمكان القراءة والسند</button>' +
    (candidate ? '<button type="button" id="narratorOpenFull">فتح صفحة الترجمة كاملة — الاسم ملوّن</button>' : '') +
    '<button type="button" id="narratorSearch">بحث بالاسم في الرجال</button></div>' +
    sayingsHtml;
  panel.scrollTop = 0;
  const closeBtn = $('narratorClose');
  if (closeBtn) { closeBtn.onclick = () => closeNarratorOverlay(true); closeBtn.focus({preventScroll: true}); }
  const backdrop = $('narratorBackdrop');
  if (backdrop) backdrop.onclick = () => closeNarratorOverlay(true);
  panel.querySelectorAll('[data-narrator-i]').forEach(btn => {
    btn.onclick = () => {
      const c = match.candidates.find(x => x.i === Number(btn.dataset.narratorI));
      if (c) openSaying(c);
    };
  });
  $('narratorBack').onclick = () => closeNarratorOverlay(true);
  $('narratorSearch').onclick = () => {
    closeNarratorOverlay(false);
    $('query').value = name;
    document.querySelectorAll('input[name=section]').forEach(x => { x.checked = x.value === 'rijal'; });
    runSearch(name, '', 'all', ['rijal']).catch(showSearchError);
    document.querySelector('.results-panel').scrollIntoView({behavior:'smooth', block:'start'});
  };
  async function openSaying(c) {
    const record = await loadRecord(c.i);
    if (!record) return;
    narrationReturn = narrationRecord;
    closeNarratorOverlay(false);
    await openRecord(record, presentNamePhrase(record, c.title || name), 'phrase', {scrollToHighlight: true});
    const backPanel = $('narratorPanel');
    backPanel.classList.add('narrator-inline');
    backPanel.hidden = false;
    backPanel.innerHTML = '<div class="narrator-actions"><button type="button" id="returnNarration">رجوع للرواية والسند</button></div>';
    $('returnNarration').onclick = () => openRecord(narrationReturn, '', 'all');
  }
  panel.querySelectorAll('[data-open-saying]').forEach(btn => {
    btn.onclick = () => {
      const c = sayings.find(x => x.i === Number(btn.dataset.openSaying));
      if (c) openSaying(c);
    };
  });
  panel.querySelectorAll('[data-saying-i]').forEach(article => {
    article.onclick = event => {
      if (event.target.closest('button')) return;
      if (window.getSelection && String(window.getSelection())) return;
      const c = sayings.find(x => x.i === Number(article.dataset.sayingI));
      if (c) openSaying(c);
    };
  });
  const full = $('narratorOpenFull');
  if (full && candidate) full.onclick = () => openSaying(candidate);
  // نص كل قول في مكانه، واسم الراوي ملوّن داخله ليُرى فورًا.
  for (const c of sayings) {
    loadRecord(c.i).then(record => {
      if (panel.dataset.narratorName !== name) return;
      const box = panel.querySelector('[data-saying-text="' + c.i + '"]');
      if (box) box.innerHTML = record
        ? S.highlightJudgmentTerms(record.text, presentNamePhrase(record, c.title || name))
        : 'تعذر تحميل نص القول.';
    }).catch(() => {
      const box = panel.querySelector('[data-saying-text="' + c.i + '"]');
      if (box) box.textContent = 'تعذر تحميل نص القول.';
    });
  }
}
async function loadTranslationText(entry){
  const parts = [];
  let record = await loadRecord(entry.i);
  if (!record) return '';
  parts.push(record.text);
  let truncated = false;
  for (let i = entry.i + 1; i <= entry.i + 12; i++) {
    const next = await loadRecord(i);
    if (!next || next.section !== record.section || next.book !== record.book) break;
    if (S.nameKey(next.title) !== S.nameKey(next.book) && S.nameKey(next.title) !== '') {
      // حصيلة البحث قد تقع في أول صفحة العنوان التالي قبل عنوانه المرقّم.
      const at = next.text.indexOf('حصيلة البحث');
      if (at >= 0) parts.push(next.text.slice(at, at + 900));
      break;
    }
    parts.push(next.text);
    if (i === entry.i + 12) truncated = true;
  }
  return parts.join('\n\n') + (truncated ? '\n\n[توجد تكملة في صفحات الكتاب التالية؛ افتح صفحة الترجمة وتنقّل بالتالي.]' : '');
}
async function rijalMentions(name){
  const terms = S.terms(name).filter(t => t.length >= 2);
  if (!terms.length || !manifest) return {total: 0, byBook: [], records: [], scanned: 0, candidates: 0};
  const shardsByKey = await loadIndexShardsFor(terms);
  const hits = S.indexSearch(vocab, shardsByKey,
    {query: name, exclude: '', mode: 'all', sections: ['rijal'], sectionRanges});
  const phrase = S.normalize(name);
  const records = [];
  const scan = hits.slice(0, 400);
  for (let at = 0; at < scan.length; at += 50) {
    const batch = await Promise.all(scan.slice(at, at + 50).map(h => loadRecord(h.i)));
    for (const record of batch)
      if (record && S.normalize(record.title + ' ' + record.text).includes(phrase))
        records.push(record);
  }
  const byBookMap = new Map();
  for (const record of records) byBookMap.set(record.book, (byBookMap.get(record.book) || 0) + 1);
  return {total: records.length, records, scanned: scan.length, candidates: hits.length,
    byBook: [...byBookMap.entries()].map(([book, count]) => ({book, count}))
      .sort((a, b) => b.count - a.count)};
}
async function openRijalNarrator(group){
  const page = $('rijalPage');
  page.hidden = false;
  const similar = rijalCandidates.filter(g => g.key !== group.key).slice(0, 6);
  page.innerHTML = '<div class="panel-head"><h3>صفحة الراوي: ' + S.escapeHtml(group.name) +
    '</h3>' + verdictBadge(group.verdict) + '</div>' +
    '<p>' + group.entries.length.toLocaleString('ar-EG') +
    ' ترجمة/موضع مفهرس في ' + group.books.length.toLocaleString('ar-EG') +
    ' كتابًا: ' + S.escapeHtml(group.books.join('، ')) + '.</p>' +
    '<div class="group-summary narrator-counts">' + group.books.map(book =>
      '<span class="chip"><strong>' + S.escapeHtml(book) + '</strong>: ' +
      group.entries.filter(e => e.book === book)
        .reduce((sum, e) => sum + (e.positions || 1), 0).toLocaleString('ar-EG') +
      ' موضعًا</span>').join('') + '</div>' +
    (group.entries.length > 1
      ? '<p><strong>تنبيه اشتراك:</strong> العنوان نفسه ورد في أكثر من مصدر/موضع؛ قد يكون شخصًا واحدًا وقد يكون مشتركًا بين أكثر من راوٍ، فلا يُحسم الاتحاد من الاسم وحده. راجع كل مصدر بجزئه وصفحته وحكمه.</p>'
      : '<p>ترجمة/موضع مفهرس واحد في البيانات؛ مواضع ذكر الاسم الكامل في بقية كتب الرجال مجمّعة أسفلها بمصادرها.</p>') +
    (group.verdict === 'أحكام متعددة'
      ? '<p><strong>الأحكام متعددة</strong> بين المصادر؛ الحكم معروض عند كل مصدر بدليله، ولا نختار حكمًا واحدًا نيابة عنك.</p>' : '') +
    (similar.length
      ? '<p class="meta">أسماء مشابهة ليست هي هذا الراوي بالضرورة: ' +
        similar.map(g => S.escapeHtml(g.name)).join(' · ') + '</p>' : '') +
    judgmentLegendHtml() +
    '<div id="rijalSources"><p class="empty">جاري تحميل الترجمات بمصادرها…</p></div>' +
    '<div id="rijalMentions"><p class="empty">جاري جمع مواضع ذكر الاسم في كتب الرجال…</p></div>';
  page.scrollIntoView({behavior:'smooth', block:'start'});
  const sources = $('rijalSources');
  sources.innerHTML = '<h3>ما قيل فيه — الترجمات والمواضع المفهرسة</h3>';
  for (const entry of group.entries) {
    const article = document.createElement('article');
    article.className = 'rijal-source';
    const clueText = [
      entry.aliases && entry.aliases.length ? 'ألقاب/هوية صريحة: ' + S.escapeHtml(entry.aliases.join('، ')) : '',
      entry.teachers && entry.teachers.length ? 'يروي عن (من ترجمته): ' + S.escapeHtml(entry.teachers.slice(0, 12).join('، ')) : '',
      entry.students && entry.students.length ? 'يروي عنه (من ترجمته): ' + S.escapeHtml(entry.students.slice(0, 12).join('، ')) : ''
    ].filter(Boolean).join('<br>');
    article.innerHTML = '<h4>' + S.escapeHtml(entry.title) + ' ' + verdictBadge(entry.verdict) + '</h4>' +
      '<p class="meta">المصدر: ' + S.escapeHtml(entry.book) + ' · جزء ' + S.escapeHtml(entry.part) +
      ' · صفحة ' + S.escapeHtml((entry.pages || [entry.page]).join('، ')) +
      (entry.positions > 1 ? ' (' + entry.positions.toLocaleString('ar-EG') + ' مواضع قائمة مجمّعة للعرض)' : '') +
      (entry.sourceNote ? '<br>مصدر الفهرسة: ' + S.escapeHtml(entry.sourceNote) : '') +
      (entry.evidence ? '<br>دليل الحكم: ' + S.highlightJudgmentTerms(entry.evidence) : '<br>لا عبارة حكم صريحة مستخرجة من هذه الترجمة.') +
      (clueText ? '<br>قرائن تمييز بالسياق:<br>' + clueText : '') +
      '</p><div class="narrator-actions"><button type="button">' + (entry.book === 'رجال البرقي' ? 'فتح صفحة القائمة كاملة' : 'فتح صفحة الترجمة كاملة') + '</button></div>' +
      '<div class="rijal-text">جاري تحميل نص الترجمة…</div>';
    article.title = 'اضغط الكارت للدخول إلى موضع الترجمة في الكتاب';
    const openEntry = async () => {
      const record = await loadRecord(entry.i);
      if (record) openRecord(record, presentNamePhrase(record, entry.title || group.name),
        'phrase', {scrollToHighlight: true});
    };
    article.querySelector('button').onclick = openEntry;
    article.onclick = event => {
      if (event.target.closest('button')) return;
      if (window.getSelection && String(window.getSelection())) return;
      openEntry();
    };
    sources.appendChild(article);
    loadTranslationText(entry).then(text => {
      article.querySelector('.rijal-text').innerHTML =
        S.highlightJudgmentTerms(text, presentNamePhrase({text}, entry.title || group.name));
    }).catch(() => { article.querySelector('.rijal-text').textContent = 'تعذر تحميل نص الترجمة.'; });
  }
  try {
    const mentions = await rijalMentions(group.name);
    const box = $('rijalMentions');
    if (!box) return;
    box.innerHTML = '<h3>مواضع ذكر «' + S.escapeHtml(group.name) + '» في كتب الرجال</h3>' +
      '<p>' + mentions.total.toLocaleString('ar-EG') + ' موضعًا فيه الاسم كاملًا في ' +
      mentions.byBook.length.toLocaleString('ar-EG') + ' كتابًا' +
      (mentions.candidates > mentions.scanned
        ? ' (تم فحص أول ' + mentions.scanned.toLocaleString('ar-EG') + ' مرشحًا من الفهرس)' : '') +
      '. ليست كلها ترجمة مستقلة له؛ بعضها ذكر داخل ترجمة غيره أو نقل عن مصدر آخر، فهي معروضة منفصلة عن الترجمات والمواضع المفهرسة أعلاه.</p>' +
      '<div class="group-summary">' + mentions.byBook.map(x =>
        '<span class="chip">' + S.escapeHtml(x.book) + ' ' + x.count.toLocaleString('ar-EG') + '</span>').join('') + '</div>' +
      '<div class="rijal-mentions"></div>';
    const list = box.querySelector('.rijal-mentions');
    for (const record of mentions.records.slice(0, 30)) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'rijal-candidate';
      btn.innerHTML = '<strong>' + S.escapeHtml(record.book) + '</strong> · جزء ' +
        S.escapeHtml(record.part) + ' · صفحة ' + S.escapeHtml(record.page) +
        '<br><span class="meta">' + S.escapeHtml(record.title) + '</span><br>' +
        S.highlight(S.snippet(record.text, group.name, 'phrase'), group.name, 'phrase');
      btn.onclick = () => openRecord(record, presentNamePhrase(record, group.name), 'phrase', {scrollToHighlight: true});
      list.appendChild(btn);
    }
    if (mentions.records.length > 30) {
      const more = document.createElement('p'); more.className = 'meta';
      more.textContent = 'معروض أول 30 موضعًا؛ الباقي يظهر بالبحث المتقدم عن الاسم في قسم كتب الرجال.';
      list.appendChild(more);
    }
  } catch (_) {
    const box = $('rijalMentions');
    if (box) box.innerHTML = '<p class="empty">تعذر جمع مواضع الذكر الآن؛ الترجمات والمواضع المفهرسة معروضة أعلاه.</p>';
  }
}
async function runRijalSearch(query){
  const box = $('rijalCandidates');
  box.innerHTML = '<p class="empty">جاري تحميل فهرس الكتب الرجالية…</p>';
  await ensureNarrators();
  const stats = S.rijalBookStats(narratorData);
  const recordsByBook = {};
  for (const book of (manifest && manifest.books) || [])
    if (book.section === 'rijal') recordsByBook[book.title] = book.count;
  $('rijalBooks').hidden = false;
  $('rijalBooks').innerHTML = stats.map(x =>
    '<span class="chip"><strong>' + S.escapeHtml(x.book) + '</strong> ' +
    (recordsByBook[x.book] || 0).toLocaleString('ar-EG') + ' سجلًا · ' +
    x.entries.toLocaleString('ar-EG') + ' عنوانًا/موضعًا مفهرسًا</span>').join('');
  $('rijalHint').textContent = stats.length.toLocaleString('ar-EG') + ' كتب رجالية في مدخل واحد';
  rijalCandidates = S.searchRijalNarrators(query, narratorData, 30);
  if (!rijalCandidates.length) {
    box.innerHTML = '<p class="empty">لا ترجمة/موضع مفهرس مطابقًا لهذا الاسم في الكتب الرجالية. جرّب الاسم الأشهر أو ابحث في البحث المتقدم بقسم كتب الرجال.</p>';
    $('rijalPage').hidden = true;
    return;
  }
  box.innerHTML = '<p class="meta">اختر الراوي المقصود؛ الأسماء المشابهة مرشحون منفصلون ولا تُدمج تلقائيًا:</p>';
  for (const group of rijalCandidates) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'rijal-candidate';
    btn.innerHTML = '<strong>' + S.escapeHtml(group.name) + '</strong> ' + verdictBadge(group.verdict) +
      '<br><span class="meta">' + group.entries.length.toLocaleString('ar-EG') +
      ' ترجمة/موضع مفهرس · ' + S.escapeHtml(group.books.join('، ')) + '</span>';
    btn.onclick = () => openRijalNarrator(group);
    box.appendChild(btn);
  }
  const exact = rijalCandidates.find(g => g.score === 100);
  if (exact) await openRijalNarrator(exact);
}
const BOOK_COVERS = {
  'الكافي':'covers/kafi.jpg','وسائل الشيعة':'covers/wasael.jpg',
  'الاستبصار':'covers/istibsar.jpg','من لا يحضره الفقيه':'covers/faqih.jpg',
  'تهذيب الأحكام':'covers/tahdhib.jpg','اختيار معرفة الرجال':'covers/ikhtiyar.jpg',
  'الرجال لابن الغضائري':'covers/ghadairi.jpg','تنقيح المقال في علم الرجال':'covers/tanqih.jpg',
  'رجال ابن داود':'covers/ibn-dawud.jpg','رجال البرقي':'covers/barqi.jpg',
  'رجال الخاقاني':'covers/khaqani.jpg','رجال الشيخ الطوسي':'covers/rijal-tusi.jpg',
  'رجال الطوسي':'covers/rijal-tusi.jpg','رجال النجاشي':'covers/najashi.jpg',
  'معجم رجال الحديث':'covers/mujam.jpg','رواة أهل السنة':'covers/sunni.jpg'
};
const BOOK_AUTHORS = {
  'الكافي':'محمد بن يعقوب الكليني','وسائل الشيعة':'محمد بن الحسن الحر العاملي',
  'الاستبصار':'محمد بن الحسن الطوسي','من لا يحضره الفقيه':'محمد بن علي الصدوق',
  'تهذيب الأحكام':'محمد بن الحسن الطوسي','اختيار معرفة الرجال':'محمد بن عمر الكشي',
  'الرجال لابن الغضائري':'أحمد بن الحسين بن الغضائري','تنقيح المقال في علم الرجال':'عبد الله المامقاني',
  'رجال ابن داود':'الحسن بن علي بن داود الحلي','رجال البرقي':'أحمد بن محمد البرقي',
  'رجال الخاقاني':'علي الخاقاني','رجال الشيخ الطوسي':'محمد بن الحسن الطوسي',
  'رجال الطوسي':'محمد بن الحسن الطوسي','رجال النجاشي':'أحمد بن علي النجاشي',
  'معجم رجال الحديث':'أبو القاسم الخوئي','رواة أهل السنة':'مصادر أهل السنة'
};
async function downloadBook(book, btn){
  const meta = (manifest.books || []).find(b => b.section === book.section && b.title === book.title);
  if (!meta || !meta.ranges) return;
  const old = btn.textContent; btn.disabled = true;
  try {
    const parts = [book.title, 'المؤلف: ' + (BOOK_AUTHORS[book.title] || ''), ''];
    let done = 0;
    for (const [start, end] of meta.ranges) {
      for (let i = start; i <= end; i += manifest.recordsPerShard) {
        const shardNo = Math.floor(i / manifest.recordsPerShard);
        if (!recordShardCache.has(shardNo))
          recordShardCache.set(shardNo, fetchJson('data/full/' + manifest.recordShards[shardNo].file));
        const shard = await recordShardCache.get(shardNo);
        for (const r of shard) {
          if (r.i < start || r.i > end) continue;
          parts.push('— جزء ' + (r.part || '') + ' · صفحة ' + (r.page || '') + ' —', r.text || '', '');
          done++;
        }
        btn.textContent = 'بيتحمّل… ' + Math.round(done / book.count * 100).toLocaleString('ar-EG') + '٪';
      }
    }
    const blob = new Blob([parts.join('\n')], {type:'text/plain;charset=utf-8'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = book.title + '.txt';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } finally { btn.disabled = false; btn.textContent = old; }
}
const HERITAGE_BOOKS=[
{"title": "بحار الأنوار", "author": "العلامة محمد باقر المجلسي", "section": "حديث", "cover": "covers-heritage/h01.jpg", "open": "https://ar.lib.eshia.ir/71860/1/1", "download": "https://ar.lib.eshia.ir/71860/1/1"},
{"title": "نهج البلاغة", "author": "السيد الشريف الرضي (جمع كلام أمير المؤمنين علي بن أبي طالب)", "section": "حديث", "cover": "covers-heritage/h02.jpg", "open": "https://ar.lib.eshia.ir/10419/1/1", "download": "https://ar.lib.eshia.ir/10419/1/1"},
{"title": "الصحيفة السجادية", "author": "الإمام علي بن الحسين زين العابدين", "section": "أدعية", "cover": "covers-heritage/h03.jpg", "open": "https://ar.lib.eshia.ir/71765/1/1", "download": "https://ar.lib.eshia.ir/71765/1/1"},
{"title": "مستدرك الوسائل", "author": "المحدث حسين النوري الطبرسي", "section": "حديث", "cover": "covers-heritage/h04.jpg", "open": "https://ar.lib.eshia.ir/11015/1/1", "download": "https://ar.lib.eshia.ir/11015/1/1"},
{"title": "الوافي", "author": "الفيض الكاشاني محمد محسن", "section": "حديث", "cover": "covers-heritage/h05.jpg", "open": "https://ar.lib.eshia.ir/71660/1/1", "download": "https://ar.lib.eshia.ir/71660/1/1"},
{"title": "مرآة العقول", "author": "العلامة محمد باقر المجلسي", "section": "حديث", "cover": "covers-heritage/h06.jpg", "open": "https://ar.lib.eshia.ir/27875/1/1", "download": "https://ar.lib.eshia.ir/27875/1/1"},
{"title": "الاحتجاج", "author": "أبو منصور أحمد بن علي بن أبي طالب الطبرسي", "section": "حديث", "cover": "covers-heritage/h07.jpg", "open": "https://ar.lib.eshia.ir/15016/1/1", "download": "https://ar.lib.eshia.ir/15016/1/1"},
{"title": "عيون أخبار الرضا", "author": "الشيخ الصدوق محمد بن علي بن بابويه", "section": "حديث", "cover": "covers-heritage/h08.jpg", "open": "https://ar.lib.eshia.ir/86808/1/1", "download": "https://ar.lib.eshia.ir/86808/1/1"},
{"title": "علل الشرائع", "author": "الشيخ الصدوق محمد بن علي بن بابويه", "section": "حديث", "cover": "covers-heritage/h09.jpg", "open": "https://ar.lib.eshia.ir/10107/1/1", "download": "https://ar.lib.eshia.ir/10107/1/1"},
{"title": "الخصال", "author": "الشيخ الصدوق محمد بن علي بن بابويه", "section": "حديث", "cover": "covers-heritage/h10.jpg", "open": "https://ar.lib.eshia.ir/15339/1/1", "download": "https://ar.lib.eshia.ir/15339/1/1"},
{"title": "الأمالي للصدوق", "author": "الشيخ الصدوق محمد بن علي بن بابويه", "section": "حديث", "cover": "covers-heritage/h11.jpg", "open": "https://ar.lib.eshia.ir/15033/1/1", "download": "https://ar.lib.eshia.ir/15033/1/1"},
{"title": "الأمالي للطوسي", "author": "الشيخ الطوسي محمد بن الحسن", "section": "حديث", "cover": "covers-heritage/h12.jpg", "open": "https://ar.lib.eshia.ir/27725/1/1", "download": "https://ar.lib.eshia.ir/27725/1/1"},
{"title": "الغيبة للنعماني", "author": "محمد بن إبراهيم النعماني", "section": "حديث", "cover": "covers-heritage/h13.jpg", "open": "https://ar.lib.eshia.ir/15220/1/1", "download": "https://ar.lib.eshia.ir/15220/1/1"},
{"title": "الغيبة للطوسي", "author": "الشيخ الطوسي محمد بن الحسن", "section": "حديث", "cover": "covers-heritage/h14.jpg", "open": "https://ar.lib.eshia.ir/15084/1/1", "download": "https://ar.lib.eshia.ir/15084/1/1"},
{"title": "كمال الدين وتمام النعمة", "author": "الشيخ الصدوق محمد بن علي بن بابويه", "section": "حديث", "cover": "covers-heritage/h15.jpg", "open": "https://ar.lib.eshia.ir/27045/1/1", "download": "https://ar.lib.eshia.ir/27045/1/1"},
{"title": "بصائر الدرجات", "author": "محمد بن الحسن الصفار القمي", "section": "حديث", "cover": "covers-heritage/h16.jpg", "open": "https://ar.lib.eshia.ir/15136/1/1", "download": "https://ar.lib.eshia.ir/15136/1/1"},
{"title": "قرب الإسناد", "author": "عبد الله بن جعفر الحميري", "section": "حديث", "cover": "covers-heritage/h17.jpg", "open": "https://ar.lib.eshia.ir/71553/1/1", "download": "https://ar.lib.eshia.ir/71553/1/1"},
{"title": "المحاسن", "author": "أحمد بن محمد بن خالد البرقي", "section": "حديث", "cover": "covers-heritage/h18.jpg", "open": "https://ar.lib.eshia.ir/15101/1/1", "download": "https://ar.lib.eshia.ir/15101/1/1"},
{"title": "تحف العقول", "author": "الحسن بن علي بن شعبة الحراني", "section": "حديث", "cover": "covers-heritage/h19.jpg", "open": "https://ar.lib.eshia.ir/15139/1/1", "download": "https://ar.lib.eshia.ir/15139/1/1"},
{"title": "تفسير القمي", "author": "علي بن إبراهيم القمي", "section": "تفسير", "cover": "covers-heritage/h20.jpg", "open": "https://ar.lib.eshia.ir/12015/1/1", "download": "https://ar.lib.eshia.ir/12015/1/1"},
{"title": "تفسير العياشي", "author": "محمد بن مسعود العياشي", "section": "تفسير", "cover": "covers-heritage/h21.jpg", "open": "https://ar.lib.eshia.ir/12013/1/1", "download": "https://ar.lib.eshia.ir/12013/1/1"},
{"title": "مجمع البيان في تفسير القرآن", "author": "الفضل بن الحسن الطبرسي", "section": "تفسير", "cover": "covers-heritage/h22.jpg", "open": "https://ar.lib.eshia.ir/12023/1/1", "download": "https://ar.lib.eshia.ir/12023/1/1"},
{"title": "التبيان في تفسير القرآن", "author": "الشيخ الطوسي محمد بن الحسن", "section": "تفسير", "cover": "covers-heritage/h23.jpg", "open": "https://ar.lib.eshia.ir/12011/1/1", "download": "https://ar.lib.eshia.ir/12011/1/1"},
{"title": "تفسير نور الثقلين", "author": "عبد علي بن جمعة العروسي الحويزي", "section": "تفسير", "cover": "covers-heritage/h24.jpg", "open": "https://ar.lib.eshia.ir/12024/1/1", "download": "https://ar.lib.eshia.ir/12024/1/1"},
{"title": "الميزان في تفسير القرآن", "author": "العلامة محمد حسين الطباطبائي", "section": "تفسير", "cover": "covers-heritage/h25.jpg", "open": "https://ar.lib.eshia.ir/12016/1/1", "download": "https://ar.lib.eshia.ir/12016/1/1"}
];
function renderBookShelf(){
  const shelf = $('bookShelf'); if (!shelf || !browseData) return;
  shelf.innerHTML = '';
  for (const section of ['hadith','rijal','sunni']) {
    const books = browseData.books.filter(b => b.section === section);
    if (!books.length) continue;
    const head = document.createElement('h3'); head.className = 'shelf-head';
    head.textContent = sectionNames[section] + ' · ' + books.length.toLocaleString('ar-EG') + ' كتابًا';
    shelf.appendChild(head);
    const grid = document.createElement('div'); grid.className = 'book-grid';
    for (const book of books) {
      const card = document.createElement('div'); card.className = 'book-card';
      if (book.section === browseState.section && book.title === browseState.bookTitle)
        card.setAttribute('aria-current', 'true');
      const img = document.createElement('img');
      img.src = BOOK_COVERS[book.title] || ''; img.alt = 'غلاف ' + book.title;
      img.loading = 'lazy'; img.width = 420; img.height = 600;
      const title = document.createElement('span'); title.className = 'book-card-title';
      title.textContent = book.title;
      const author = document.createElement('span'); author.className = 'book-card-author';
      author.textContent = BOOK_AUTHORS[book.title] || '';
      const meta = document.createElement('span'); meta.className = 'book-card-meta';
      meta.textContent = book.count.toLocaleString('ar-EG') + ' سجلًا';
      const actions = document.createElement('div'); actions.className = 'book-actions';
      const openBtn = document.createElement('button'); openBtn.type = 'button';
      openBtn.className = 'primary'; openBtn.textContent = 'فتح الكتاب';
      openBtn.onclick = () => {
        browseState.section = book.section; browseState.bookTitle = book.title;
        browseState.unitIndex = 0; browseState.pageRangeStart = 1;
        $('browsePage').value = book.units[0].pageStart;
        renderBrowse(); openBrowsePage(book.units[0].pageStart);
        $('readerPanel').scrollIntoView({behavior:'smooth'});
      };
      const dlBtn = document.createElement('button'); dlBtn.type = 'button';
      dlBtn.textContent = 'تحميل الكتاب';
      dlBtn.onclick = () => downloadBook(book, dlBtn);
      actions.append(openBtn, dlBtn);
      card.append(img, title, author, meta, actions);
      grid.appendChild(card);
    }
    shelf.appendChild(grid);
  }
  const hHead = document.createElement('h3'); hHead.className = 'shelf-head';
  hHead.textContent = 'أمهات التراث الشيعي · ' + HERITAGE_BOOKS.length.toLocaleString('ar-EG') + ' كتابًا';
  shelf.appendChild(hHead);
  const hGrid = document.createElement('div'); hGrid.className = 'book-grid';
  for (const book of HERITAGE_BOOKS) {
    const card = document.createElement('div'); card.className = 'book-card';
    const img = document.createElement('img');
    img.src = book.cover; img.alt = 'غلاف ' + book.title;
    img.loading = 'lazy'; img.width = 420; img.height = 600;
    const title = document.createElement('span'); title.className = 'book-card-title';
    title.textContent = book.title;
    const author = document.createElement('span'); author.className = 'book-card-author';
    author.textContent = book.author;
    const meta = document.createElement('span'); meta.className = 'book-card-meta';
    meta.textContent = book.section + ' · مكتبة مدرسة الفقاهة';
    const actions = document.createElement('div'); actions.className = 'book-actions';
    const openA = document.createElement('a'); openA.className = 'primary book-link';
    openA.textContent = 'فتح الكتاب'; openA.href = book.open;
    openA.target = '_blank'; openA.rel = 'noopener';
    const dlA = document.createElement('a'); dlA.className = 'book-link';
    dlA.textContent = 'تحميل الكتاب'; dlA.href = book.download;
    dlA.target = '_blank'; dlA.rel = 'noopener';
    dlA.title = 'يفتح صفحة الكتاب وفيها زر صيغة PDF';
    actions.append(openA, dlA);
    card.append(img, title, author, meta, actions);
    hGrid.appendChild(card);
  }
  shelf.appendChild(hGrid);
}
function currentBrowseBook(){
  if (!browseData) return null;
  return browseData.books.find(b => b.section === browseState.section
    && b.title === browseState.bookTitle) || null;
}
function renderBrowse(){
  if (!browseData) return;
  const section = browseState.section;
  const books = browseData.books.filter(b => b.section === section);
  if (!books.some(b => b.title === browseState.bookTitle))
    browseState.bookTitle = books.length ? books[0].title : '';
  $('browseSection').value = section;
  $('browseBook').innerHTML = books.map(b =>
    '<option value="' + S.escapeHtml(b.title) + '">' + S.escapeHtml(b.title) +
    ' (' + b.count.toLocaleString('ar-EG') + ' سجلًا)</option>').join('');
  $('browseBook').value = browseState.bookTitle;
  const book = currentBrowseBook();
  if (!book) return;
  browseState.unitIndex = Math.min(Math.max(0, browseState.unitIndex), book.units.length - 1);
  $('browseUnitLabel').textContent = book.mode === 'volume' ? 'الجزء'
    : book.mode === 'single' ? 'الجزء/الوحدة' : book.mode === 'none' ? 'نطاق السجلات' : 'الوحدة/الباب كما في البيانات';
  $('browseUnit').innerHTML = book.units.map((u, idx) => {
    const label = book.mode === 'volume' ? 'الجزء ' + u.part
      : book.mode === 'single' ? 'وحدة واحدة'
      : book.mode === 'none' ? 'نطاق ' + u.n
      : 'وحدة ' + u.n + ' (حقل الجزء=' + u.part + ')';
    return '<option value="' + idx + '">' + S.escapeHtml(label + ' · صفحات ' +
      u.pageStart + '–' + u.pageEnd + ' · ' + u.title) + '</option>';
  }).join('');
  $('browseUnit').value = String(browseState.unitIndex);
  const unit = book.units[browseState.unitIndex];
  const pageInput = $('browsePage');
  pageInput.min = unit.pageStart; pageInput.max = unit.pageEnd;
  if (Number(pageInput.value) < unit.pageStart || Number(pageInput.value) > unit.pageEnd)
    pageInput.value = Math.min(Math.max(1, Number(pageInput.value) || unit.pageStart), unit.pageEnd);
  $('browseHint').textContent = book.title + ' · ' + book.units.length.toLocaleString('ar-EG') +
    (book.mode === 'volume' ? ' أجزاء' : ' وحدة') + ' · ' + book.count.toLocaleString('ar-EG') + ' سجلًا';
  $('browseNote').textContent = book.reliablePart
    ? 'أجزاء وصفحات هذا الكتاب متسلسلة في البيانات، فيمكن الوصول للجزء والصفحة مباشرة.'
    : book.mode === 'none'
      ? 'رواة أهل السنة بلا جزء ولا صفحة كتاب في البيانات؛ التصفح بنطاقات سجلات، والبحث بالاسم أدق.'
      : 'تنبيه أمين: حقل الجزء في هذا الكتاب يصل إلى 255 ولا يعكس أجزاء مطبوعة موثوقة؛ التصفح هنا بوحدات/أبواب متتابعة كما في البيانات وصفحات داخل الوحدة، دون اختراع جزء أو صفحة.';
  renderBrowsePages();
  renderBookShelf();
}
function renderBrowsePages(){
  const book = currentBrowseBook(); if (!book) return;
  const unit = book.units[browseState.unitIndex];
  const box = $('browsePages'); box.innerHTML = '';
  const totalPages = unit.pageEnd - unit.pageStart + 1;
  browseState.pageRangeStart = Math.min(Math.max(unit.pageStart, browseState.pageRangeStart), unit.pageEnd);
  const rangeEnd = Math.min(unit.pageEnd, browseState.pageRangeStart + 99);
  if (totalPages > 100) {
    const info = document.createElement('span'); info.className = 'chip';
    info.textContent = 'صفحات ' + browseState.pageRangeStart + '–' + rangeEnd + ' من ' + unit.pageEnd;
    box.appendChild(info);
    const prev = document.createElement('button'); prev.type = 'button'; prev.textContent = 'نطاق سابق';
    prev.disabled = browseState.pageRangeStart <= unit.pageStart;
    prev.onclick = () => { browseState.pageRangeStart = Math.max(unit.pageStart, browseState.pageRangeStart - 100); renderBrowsePages(); };
    box.appendChild(prev);
    const next = document.createElement('button'); next.type = 'button'; next.textContent = 'نطاق تالي';
    next.disabled = rangeEnd >= unit.pageEnd;
    next.onclick = () => { browseState.pageRangeStart = rangeEnd + 1; renderBrowsePages(); };
    box.appendChild(next);
  }
  for (let page = browseState.pageRangeStart; page <= rangeEnd; page++) {
    const btn = document.createElement('button'); btn.type = 'button';
    btn.textContent = page.toLocaleString('ar-EG');
    if (page === Number($('browsePage').value)) btn.setAttribute('aria-current', 'page');
    btn.onclick = () => { $('browsePage').value = page; openBrowsePage(page); };
    box.appendChild(btn);
  }
}
async function openBrowsePage(page){
  const book = currentBrowseBook(); if (!book) return;
  const unit = book.units[browseState.unitIndex];
  const clamped = Math.min(Math.max(Number(page) || unit.pageStart, unit.pageStart), unit.pageEnd);
  $('browsePage').value = clamped;
  browseState.pageRangeStart = unit.pageStart + Math.floor((clamped - unit.pageStart) / 100) * 100;
  renderBrowsePages();
  const record = await loadRecord(unit.start + (clamped - unit.pageStart));
  if (record) openRecord(record, '', 'all', {rangeStart: unit.start, rangeEnd: unit.end});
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
  try {
    browseData = await fetchJson('data/full/browse.json');
    renderBrowse();
  } catch (_) {
    $('browseNote').textContent = 'تعذر تحميل فهرس التصفح؛ البحث ما زال متاحًا.';
  }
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
$('rijalForm').addEventListener('submit', event => {
  event.preventDefault();
  runRijalSearch($('rijalQuery').value).catch(() => {
    $('rijalCandidates').innerHTML = '<p class="empty">تعذر تحميل فهرس الكتب الرجالية. شغّل المعاينة عبر خادم محلي كما في README.</p>';
  });
});
$('browseSection').addEventListener('change', e => {
  browseState.section = e.target.value; browseState.unitIndex = 0; browseState.pageRangeStart = 1;
  const first = browseData && browseData.books.find(b => b.section === browseState.section);
  browseState.bookTitle = first ? first.title : ''; renderBrowse();
});
$('browseBook').addEventListener('change', e => {
  browseState.bookTitle = e.target.value; browseState.unitIndex = 0; browseState.pageRangeStart = 1; renderBrowse();
});
$('browseUnit').addEventListener('change', e => {
  browseState.unitIndex = Number(e.target.value); browseState.pageRangeStart = 1; renderBrowse();
});
$('browseForm').addEventListener('submit', e => {
  e.preventDefault(); openBrowsePage(Number($('browsePage').value)).catch(showSearchError);
});
$('browsePrevUnit').addEventListener('click', () => {
  browseState.unitIndex = Math.max(0, browseState.unitIndex - 1); browseState.pageRangeStart = 1; renderBrowse();
});
$('browseNextUnit').addEventListener('click', () => {
  const book = currentBrowseBook(); if (!book) return;
  browseState.unitIndex = Math.min(book.units.length - 1, browseState.unitIndex + 1);
  browseState.pageRangeStart = 1; renderBrowse();
});
$('browsePrevPage').addEventListener('click', () => openBrowsePage(Number($('browsePage').value) - 1));
$('browseNextPage').addEventListener('click', () => openBrowsePage(Number($('browsePage').value) + 1));
$('fontSize').addEventListener('input', e => { $('readerText').style.fontSize = e.target.value + 'px'; });
init().catch(() => { $('results').innerHTML = '<p class="empty">تعذر تحميل بيانات المكتبة الكاملة. شغّل المعاينة عبر خادم محلي كما في README.</p>'; });
