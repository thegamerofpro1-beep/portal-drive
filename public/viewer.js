import { esc } from './core.js';
import { driveAuthHeaders, clearDriveToken, googleSignInButtonHtml, isDriveReady } from './drive-auth.js';

const scriptCache = new Map();
let pdfjsPromise;
let purifyPromise;

function loadScript(src, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  if (scriptCache.has(src)) return scriptCache.get(src);
  const promise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => (window[globalName] ? resolve(window[globalName]) : reject(new Error('Gagal memuatkan pemapar dokumen.')));
    s.onerror = () => reject(new Error('Gagal memuatkan pemapar dokumen.'));
    document.head.appendChild(s);
  });
  scriptCache.set(src, promise);
  return promise;
}

async function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('/vendor/pdf.min.mjs').then(lib => {
      lib.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs';
      return lib;
    });
  }
  return pdfjsPromise;
}

async function loadPurify() {
  if (!purifyPromise) {
    purifyPromise = import('/vendor/purify.es.mjs').then(m => m.default || m);
  }
  return purifyPromise;
}

function attachFullscreenToggle(bar, dialog) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'viewer-btn';
  const sync = () => {
    const fs = dialog.classList.contains('fullscreen');
    btn.textContent = fs ? 'Saiz biasa' : 'Skrin penuh';
  };
  btn.onclick = () => {
    dialog.classList.toggle('fullscreen');
    sync();
    window.dispatchEvent(new Event('viewer:resize'));
  };
  sync();
  bar.appendChild(btn);
}

async function renderPdf(container, buffer, dialog, cleanups) {
  const pdfjs = await loadPdfjs();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    cMapUrl: '/vendor/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/vendor/standard_fonts/',
  });
  const pdf = await loadingTask.promise;
  let destroyed = false;
  cleanups.push(() => {
    destroyed = true;
    pdf.destroy().catch(() => {});
  });

  const PAGE_BATCH = 15;
  let zoom = 1;
  let renderSeq = 0;
  let targetLimit = Math.min(pdf.numPages, PAGE_BATCH);
  let renderedUpTo = 0;

  container.innerHTML = '';
  const bar = document.createElement('div');
  bar.className = 'viewer-bar';
  const info = document.createElement('span');
  info.className = 'viewer-meta';
  info.textContent = `PDF · ${pdf.numPages} halaman`;

  const controls = document.createElement('div');
  controls.className = 'viewer-controls';
  const zoomOut = document.createElement('button');
  zoomOut.type = 'button';
  zoomOut.className = 'viewer-btn';
  zoomOut.textContent = '−';
  zoomOut.setAttribute('aria-label', 'Kecilkan');

  const zoomLabel = document.createElement('span');
  zoomLabel.className = 'viewer-zoom';
  zoomLabel.textContent = '100%';

  const zoomIn = document.createElement('button');
  zoomIn.type = 'button';
  zoomIn.className = 'viewer-btn';
  zoomIn.textContent = '+';
  zoomIn.setAttribute('aria-label', 'Besarkan');

  const zoomReset = document.createElement('button');
  zoomReset.type = 'button';
  zoomReset.className = 'viewer-btn';
  zoomReset.textContent = 'Muat lebar';

  controls.append(zoomOut, zoomLabel, zoomIn, zoomReset);
  attachFullscreenToggle(controls, dialog);
  bar.append(info, controls);

  const stage = document.createElement('div');
  stage.className = 'viewer-stage viewer-pages';
  container.append(bar, stage);

  function updateMoreFooter(seq) {
    stage.querySelector('.viewer-more')?.remove();
    if (destroyed || seq !== renderSeq || renderedUpTo >= pdf.numPages) return;
    const remaining = pdf.numPages - renderedUpTo;
    const nextBatch = Math.min(PAGE_BATCH, remaining);
    const footer = document.createElement('div');
    footer.className = 'viewer-more';
    footer.innerHTML = `<small class="num">Memaparkan halaman 1–${renderedUpTo} daripada ${pdf.numPages}</small><button type="button" class="secondary compact-btn">Muatkan ${nextBatch} halaman seterusnya</button>`;
    footer.querySelector('button').onclick = () => {
      targetLimit = Math.min(pdf.numPages, targetLimit + PAGE_BATCH);
      drawRange(renderedUpTo + 1, targetLimit, seq);
    };
    stage.appendChild(footer);
  }

  async function drawRange(startPage, endPage, seq) {
    stage.querySelector('.viewer-more')?.remove();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const availableWidth = Math.max(260, stage.clientWidth - 28);

    for (let pageNum = startPage; pageNum <= endPage; pageNum++) {
      if (destroyed || seq !== renderSeq) return;
      const page = await pdf.getPage(pageNum);
      if (destroyed || seq !== renderSeq) return;

      const baseViewport = page.getViewport({ scale: 1 });
      const fitScale = availableWidth / baseViewport.width;
      const scale = Math.max(0.4, Math.min(3.2, fitScale * zoom));
      const viewport = page.getViewport({ scale });

      const wrap = document.createElement('div');
      wrap.className = 'viewer-page';
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = Math.floor(viewport.width) + 'px';
      canvas.style.height = Math.floor(viewport.height) + 'px';

      const num = document.createElement('div');
      num.className = 'viewer-pagenum';
      num.textContent = `Halaman ${pageNum} / ${pdf.numPages}`;
      wrap.append(canvas, num);
      stage.appendChild(wrap);

      const ctx = canvas.getContext('2d');
      await page.render({
        canvasContext: ctx,
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      }).promise;
      renderedUpTo = pageNum;
    }
    updateMoreFooter(seq);
  }

  async function drawAll() {
    const seq = ++renderSeq;
    renderedUpTo = 0;
    zoomLabel.textContent = Math.round(zoom * 100) + '%';
    stage.innerHTML = '';
    await drawRange(1, targetLimit, seq);
  }

  zoomOut.onclick = () => {
    zoom = Math.max(0.5, Number((zoom - 0.2).toFixed(2)));
    drawAll();
  };
  zoomIn.onclick = () => {
    zoom = Math.min(2.4, Number((zoom + 0.2).toFixed(2)));
    drawAll();
  };
  zoomReset.onclick = () => {
    zoom = 1;
    drawAll();
  };

  const onResize = () => drawAll();
  window.addEventListener('viewer:resize', onResize);
  cleanups.push(() => window.removeEventListener('viewer:resize', onResize));

  await drawAll();
}

async function renderDocx(container, buffer, dialog) {
  const [mammoth, DOMPurify] = await Promise.all([
    loadScript('/vendor/mammoth.browser.min.js', 'mammoth'),
    loadPurify(),
  ]);
  const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
  const cleanHtml = DOMPurify.sanitize(result.value || '', {
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|data:image\/(?:png|jpeg|jpg|gif|webp);base64,)/i,
  });

  container.innerHTML = '';
  const bar = document.createElement('div');
  bar.className = 'viewer-bar';
  const info = document.createElement('span');
  info.className = 'viewer-meta';
  info.textContent = 'Dokumen Word (DOCX)';
  const controls = document.createElement('div');
  controls.className = 'viewer-controls';
  attachFullscreenToggle(controls, dialog);
  bar.append(info, controls);

  const stage = document.createElement('div');
  stage.className = 'viewer-stage';
  const doc = document.createElement('article');
  doc.className = 'viewer-doc';
  doc.innerHTML = cleanHtml || '<p>Dokumen ini tidak mempunyai teks untuk dipaparkan.</p>';
  stage.appendChild(doc);
  container.append(bar, stage);
}

function colLettersToIndex(ref) {
  const letters = ref.replace(/\d+/g, '');
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

function indexToColLetters(idx) {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

async function renderXlsx(container, buffer, dialog) {
  const JSZip = await loadScript('/vendor/jszip.min.js', 'JSZip');
  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();

  const sharedStrings = [];
  const ssFile = zip.file('xl/sharedStrings.xml');
  if (ssFile) {
    const ssXml = parser.parseFromString(await ssFile.async('text'), 'application/xml');
    for (const si of ssXml.getElementsByTagName('si')) {
      const parts = Array.from(si.getElementsByTagName('t'), t => t.textContent || '');
      sharedStrings.push(parts.join(''));
    }
  }

  const relsMap = new Map();
  const relsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (relsFile) {
    const relsXml = parser.parseFromString(await relsFile.async('text'), 'application/xml');
    for (const rel of relsXml.getElementsByTagName('Relationship')) {
      const id = rel.getAttribute('Id');
      const target = rel.getAttribute('Target');
      if (id && target) relsMap.set(id, target.replace(/^\/+/, ''));
    }
  }

  const sheets = [];
  const wbFile = zip.file('xl/workbook.xml');
  if (wbFile) {
    const wbXml = parser.parseFromString(await wbFile.async('text'), 'application/xml');
    for (const sheet of wbXml.getElementsByTagName('sheet')) {
      const name = sheet.getAttribute('name') || `Lembaran ${sheets.length + 1}`;
      const rId = sheet.getAttribute('r:id') || sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      const target = relsMap.get(rId) || `worksheets/sheet${sheets.length + 1}.xml`;
      const path = target.startsWith('xl/') ? target : 'xl/' + target;
      if (zip.file(path)) sheets.push({ name, path });
    }
  }
  if (!sheets.length) {
    for (const path of Object.keys(zip.files).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)).sort()) {
      sheets.push({ name: `Lembaran ${sheets.length + 1}`, path });
    }
  }

  const parsedSheets = [];
  for (const sheet of sheets) {
    const xml = parser.parseFromString(await zip.file(sheet.path).async('text'), 'application/xml');
    const rows = [];
    let maxCol = 0;
    const rowNodes = xml.getElementsByTagName('row');
    const maxRows = Math.min(rowNodes.length, 300);
    for (let r = 0; r < maxRows; r++) {
      const rowValues = [];
      for (const cell of rowNodes[r].getElementsByTagName('c')) {
        const ref = cell.getAttribute('r') || '';
        const colIdx = ref ? colLettersToIndex(ref) : rowValues.length;
        const type = cell.getAttribute('t');
        let val = '';
        if (type === 's') {
          const idx = Number(cell.getElementsByTagName('v')[0]?.textContent);
          val = sharedStrings[idx] ?? '';
        } else if (type === 'inlineStr') {
          val = Array.from(cell.getElementsByTagName('t'), t => t.textContent || '').join('');
        } else if (type === 'b') {
          val = cell.getElementsByTagName('v')[0]?.textContent === '1' ? 'TRUE' : 'FALSE';
        } else {
          val = cell.getElementsByTagName('v')[0]?.textContent ?? '';
        }
        if (colIdx >= 0 && colIdx < 40) {
          rowValues[colIdx] = val;
          if (colIdx + 1 > maxCol) maxCol = colIdx + 1;
        }
      }
      rows.push(rowValues);
    }
    parsedSheets.push({ name: sheet.name, rows, maxCol: Math.min(maxCol, 40), truncated: rowNodes.length > maxRows });
  }

  container.innerHTML = '';
  const bar = document.createElement('div');
  bar.className = 'viewer-bar';
  const info = document.createElement('span');
  info.className = 'viewer-meta';
  info.textContent = `Hamparan Excel (XLSX) · ${parsedSheets.length} lembaran`;
  const controls = document.createElement('div');
  controls.className = 'viewer-controls';
  attachFullscreenToggle(controls, dialog);
  bar.append(info, controls);

  const tabs = document.createElement('div');
  tabs.className = 'viewer-sheet-tabs';
  const stage = document.createElement('div');
  stage.className = 'viewer-stage viewer-table-wrap';
  container.append(bar);
  if (parsedSheets.length > 1) container.append(tabs);
  container.append(stage);

  function showSheet(index) {
    const sheet = parsedSheets[index];
    tabs.innerHTML = parsedSheets.map((s, i) => `<button type="button" class="viewer-tab ${i === index ? 'active' : ''}" data-sheet="${i}">${esc(s.name)}</button>`).join('');
    if (!sheet || !sheet.rows.length || !sheet.maxCol) {
      stage.innerHTML = '<p class="viewer-empty">Lembaran ini kosong.</p>';
      return;
    }
    let head = '<tr><th class="rownum">#</th>';
    for (let c = 0; c < sheet.maxCol; c++) head += `<th>${indexToColLetters(c)}</th>`;
    head += '</tr>';

    let body = '';
    for (let r = 0; r < sheet.rows.length; r++) {
      body += `<tr><th class="rownum">${r + 1}</th>`;
      for (let c = 0; c < sheet.maxCol; c++) {
        body += `<td>${esc(sheet.rows[r][c] ?? '')}</td>`;
      }
      body += '</tr>';
    }
    stage.innerHTML = `<table class="viewer-table"><thead>${head}</thead><tbody>${body}</tbody></table>${sheet.truncated ? '<p class="viewer-note">Memaparkan 300 baris pertama. Muat turun fail untuk melihat keseluruhan hamparan.</p>' : ''}`;
  }

  tabs.onclick = e => {
    const btn = e.target.closest('[data-sheet]');
    if (btn) showSheet(Number(btn.dataset.sheet));
  };
  showSheet(0);
}

function guessImageMime(path) {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

async function renderPptx(container, buffer, dialog, cleanups) {
  const JSZip = await loadScript('/vendor/jszip.min.js', 'JSZip');
  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();

  const allSlidePaths = Object.keys(zip.files)
    .filter(k => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
    .sort((a, b) => Number(a.match(/slide(\d+)\.xml/i)[1]) - Number(b.match(/slide(\d+)\.xml/i)[1]));
  const slidePaths = allSlidePaths.slice(0, 100);
  const slidesTruncated = allSlidePaths.length > slidePaths.length;

  const slides = [];
  for (const slidePath of slidePaths) {
    const slideNum = slidePath.match(/slide(\d+)\.xml/i)[1];
    const xml = parser.parseFromString(await zip.file(slidePath).async('text'), 'application/xml');
    const paragraphs = [];
    for (const p of xml.getElementsByTagNameNS('*', 'p')) {
      const text = Array.from(p.getElementsByTagNameNS('*', 't'), t => t.textContent || '').join('').trim();
      if (text) paragraphs.push(text);
    }

    const images = [];
    const relPath = `ppt/slides/_rels/slide${slideNum}.xml.rels`;
    const relFile = zip.file(relPath);
    if (relFile) {
      const relXml = parser.parseFromString(await relFile.async('text'), 'application/xml');
      for (const rel of relXml.getElementsByTagName('Relationship')) {
        const type = rel.getAttribute('Type') || '';
        const target = rel.getAttribute('Target') || '';
        if (!type.endsWith('/image')) continue;
        const normalized = target.replace(/^(\.\.\/)+/, 'ppt/').replace(/^\/+/, '');
        const media = zip.file(normalized);
        if (!media) continue;
        const mime = guessImageMime(normalized);
        if (!mime.startsWith('image/') || mime === 'image/svg+xml') continue;
        const blob = new Blob([await media.async('uint8array')], { type: mime });
        const url = URL.createObjectURL(blob);
        cleanups.push(() => URL.revokeObjectURL(url));
        images.push(url);
      }
    }
    slides.push({ number: Number(slideNum), paragraphs, images });
  }

  container.innerHTML = '';
  const bar = document.createElement('div');
  bar.className = 'viewer-bar';
  const info = document.createElement('span');
  info.className = 'viewer-meta';
  info.textContent = `Persembahan PowerPoint (PPTX) · ${slides.length} slaid`;
  const controls = document.createElement('div');
  controls.className = 'viewer-controls';
  attachFullscreenToggle(controls, dialog);
  bar.append(info, controls);

  const stage = document.createElement('div');
  stage.className = 'viewer-stage viewer-slides';

  if (!slides.length) {
    stage.innerHTML = '<p class="viewer-empty">Tiada slaid ditemui dalam fail ini.</p>';
  } else {
    stage.innerHTML = slides.map(s => {
      const [heading, ...rest] = s.paragraphs;
      const bodyHtml = rest.length
        ? '<ul>' + rest.map(line => `<li>${esc(line)}</li>`).join('') + '</ul>'
        : '';
      const imgHtml = s.images.length
        ? '<div class="viewer-slide-media">' + s.images.map(src => `<img src="${esc(src)}" alt="Imej slaid ${s.number}">`).join('') + '</div>'
        : '';
      return `<article class="viewer-slide"><div class="viewer-slide-num">Slaid ${s.number} / ${allSlidePaths.length}</div>${heading ? `<h3>${esc(heading)}</h3>` : ''}${bodyHtml}${imgHtml}${!heading && !imgHtml ? '<p class="viewer-empty">Slaid tanpa teks.</p>' : ''}</article>`;
    }).join('') + (slidesTruncated ? '<p class="viewer-note">Memaparkan 100 slaid pertama. Muat turun fail untuk melihat keseluruhan persembahan.</p>' : '');
  }

  container.append(bar, stage);
}

function renderImage(container, buffer, ext, dialog, cleanups) {
  const mimeType = ext === 'png' ? 'image/png' : 'image/jpeg';
  const blob = new Blob([buffer], { type: mimeType });
  const imgUrl = URL.createObjectURL(blob);
  cleanups.push(() => URL.revokeObjectURL(imgUrl));

  let zoom = 1;
  container.innerHTML = '';
  const bar = document.createElement('div');
  bar.className = 'viewer-bar';
  const info = document.createElement('span');
  info.className = 'viewer-meta';
  info.textContent = `Imej (${ext.toUpperCase()})`;

  const controls = document.createElement('div');
  controls.className = 'viewer-controls';
  const zoomOut = document.createElement('button');
  zoomOut.type = 'button';
  zoomOut.className = 'viewer-btn';
  zoomOut.textContent = '−';
  zoomOut.setAttribute('aria-label', 'Kecilkan');

  const zoomLabel = document.createElement('span');
  zoomLabel.className = 'viewer-zoom';
  zoomLabel.textContent = '100%';

  const zoomIn = document.createElement('button');
  zoomIn.type = 'button';
  zoomIn.className = 'viewer-btn';
  zoomIn.textContent = '+';
  zoomIn.setAttribute('aria-label', 'Besarkan');

  const zoomReset = document.createElement('button');
  zoomReset.type = 'button';
  zoomReset.className = 'viewer-btn';
  zoomReset.textContent = 'Muat lebar';

  controls.append(zoomOut, zoomLabel, zoomIn, zoomReset);
  attachFullscreenToggle(controls, dialog);
  bar.append(info, controls);

  const stage = document.createElement('div');
  stage.className = 'viewer-stage viewer-image-stage';
  const img = document.createElement('img');
  img.src = imgUrl;
  img.alt = 'Pratonton imej';
  img.className = 'viewer-img';
  stage.appendChild(img);
  container.append(bar, stage);

  const applyZoom = () => {
    zoomLabel.textContent = Math.round(zoom * 100) + '%';
    img.style.width = zoom === 1 ? '' : Math.round(zoom * 100) + '%';
    img.style.maxWidth = zoom === 1 ? '100%' : 'none';
  };
  zoomOut.onclick = () => { zoom = Math.max(0.4, Number((zoom - 0.2).toFixed(2))); applyZoom(); };
  zoomIn.onclick = () => { zoom = Math.min(3, Number((zoom + 0.2).toFixed(2))); applyZoom(); };
  zoomReset.onclick = () => { zoom = 1; applyZoom(); };
}

export async function mountResourceViewer(container, file, dialog) {
  const cleanups = [];
  let closed = false;
  const cleanup = () => {
    closed = true;
    while (cleanups.length) {
      try { cleanups.pop()(); } catch {}
    }
    dialog.classList.remove('fullscreen');
  };
  dialog.addEventListener('close', cleanup, { once: true });

  async function loadDocument() {
    if (closed || !dialog.open || !document.contains(container)) return;
    container.innerHTML = '<div class="viewer-loading">Memuatkan pratonton dokumen…</div>';
    try {
      const res = await fetch('/api/files/' + encodeURIComponent(file.id) + '/download', {
        cache: 'no-store',
        headers: driveAuthHeaders(),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (err.driveAuthRequired) {
          clearDriveToken();
          if (document.contains(container)) {
            container.innerHTML = `<div class="viewer-auth"><p>${esc(err.error || 'Sila sambungkan Google Drive untuk melihat dokumen ini.')}</p>${googleSignInButtonHtml('Sign in with Google')}</div>`;
            const onDriveReady = () => {
              if (!closed && isDriveReady()) {
                window.removeEventListener('drive:changed', onDriveReady);
                loadDocument();
              }
            };
            window.addEventListener('drive:changed', onDriveReady);
            cleanups.push(() => window.removeEventListener('drive:changed', onDriveReady));
          }
          return;
        }
        throw new Error(err.error || `Gagal memuatkan dokumen (HTTP ${res.status}).`);
      }
      const buffer = await res.arrayBuffer();
      if (closed || !dialog.open || !document.contains(container)) {
        cleanup();
        return;
      }

      if (file.ext === 'pdf') {
        await renderPdf(container, buffer, dialog, cleanups);
      } else if (['png', 'jpg', 'jpeg'].includes(file.ext)) {
        renderImage(container, buffer, file.ext, dialog, cleanups);
      } else if (file.ext === 'docx') {
        await renderDocx(container, buffer, dialog);
      } else if (file.ext === 'xlsx') {
        await renderXlsx(container, buffer, dialog);
      } else if (file.ext === 'pptx') {
        await renderPptx(container, buffer, dialog, cleanups);
      } else {
        container.innerHTML = '<p class="viewer-empty">Format fail ini tidak menyokong pratonton terus. Sila muat turun fail.</p>';
      }
    } catch (error) {
      if (document.contains(container)) {
        const raw = String(error?.message || '');
        const isKnownMalay = /Gagal|Sila|Google Drive|HTTP|Sambungan/i.test(raw);
        const msg = isKnownMalay
          ? raw
          : 'Pratonton dokumen tidak dapat dibuka (fail mungkin dilindungi kata laluan atau format tidak serasi). Sila gunakan butang Muat Turun di atas.';
        container.innerHTML = `<p class="viewer-empty">${esc(msg)}</p>`;
      }
    }
  }

  await loadDocument();
}
