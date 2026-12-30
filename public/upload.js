import { $, esc, I, state, size, query, link, field, select, levels, heading, notice, error, send, refresh, values, opts } from './core.js';
import { driveAuthHeaders, clearDriveToken, driveStorageCardHtml, isDriveReady } from './drive-auth.js';
import { PANITIA_MODULES, allFolderOptionsForModule, getModuleByCategory } from './catalog.js';

function moduleKeyForCategoryId(categories, catId) {
  const cat = categories.find(c => String(c.id) === String(catId));
  if (cat) {
    const lower = cat.name.toLowerCase();
    const matched = PANITIA_MODULES.find(m => lower.includes(m.short.toLowerCase()) || lower === m.name.toLowerCase());
    if (matched) return matched.key;
  }
  const byId = PANITIA_MODULES.find(m => String(m.id) === String(catId));
  return byId ? byId.key : PANITIA_MODULES[0].key;
}

let activeUnloadGuard = null;

export function uploadPage() {
  const d = state.data;
  const p = query();
  const entries = [];
  let mode = p.get('mode') === 'link' ? 'link' : 'file';

  if (activeUnloadGuard) {
    window.removeEventListener('beforeunload', activeUnloadGuard);
    activeUnloadGuard = null;
  }
  activeUnloadGuard = e => {
    if (entries.some(x => x.busy)) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  window.addEventListener('beforeunload', activeUnloadGuard);

  const initialSubject = p.get('subject') || d.subjects[0]?.id || '';
  const defaultYearObj = d.years.find(x => x.name === '2026') || d.years[0];
  const initialYear = p.get('year') || defaultYearObj?.id || '';
  const initialModuleKey = p.get('module') || (p.get('category') ? moduleKeyForCategoryId(d.categories, p.get('category')) : 'panitia');
  const initialCategory = p.get('category') || getModuleByCategory(d.categories, initialModuleKey);
  const initialTopic = p.get('topic') || '';
  const initialForm = p.get('form') || '';

  const yearName = d.years.find(y => String(y.id) === String(initialYear))?.name || '2026';
  const backHref = p.get('subject')
    ? link('panitia', {
        subject: initialSubject,
        year: yearName,
        module: initialModuleKey,
        folder: initialTopic.split('::')[0] || '',
        sub: initialTopic.split('::')[1] || '',
        form: initialForm,
      })
    : '#panitia';

  const folderOptionsHtml = (catId, selectedTopic) => {
    const modKey = moduleKeyForCategoryId(d.categories, catId);
    const items = allFolderOptionsForModule(modKey);
    return opts(items, selectedTopic, 'Pilih folder pengurusan (pilihan)');
  };

  $('#main').innerHTML = `<div class="wrap content">
    <div class="crumb"><a href="${backHref}">← Kembali ke pengurusan panitia</a></div>
    ${heading('Muat Naik &amp; Lampirkan Bahan', 'Muat naik fail Word, PDF, PowerPoint, Excel, PNG atau JPEG (sehingga ' + d.max_mb + ' MB) ke Google Drive, atau lampirkan pautan Canva, laman web &amp; DELIMa tanpa had (0 B kuota).')}
    <div data-drive-slot="compact">${driveStorageCardHtml(true)}</div>
    <section class="panel">
      <div class="mode-switch" role="tablist" aria-label="Pilih kaedah penyimpanan bahan">
        <button type="button" role="tab" class="mode-tab ${mode === 'file' ? 'active' : ''}" data-upload-mode="file" aria-selected="${mode === 'file'}">${I('upload', 16)} Muat Naik Fail (≤ ${d.max_mb} MB)</button>
        <button type="button" role="tab" class="mode-tab ${mode === 'link' ? 'active' : ''}" data-upload-mode="link" aria-selected="${mode === 'link'}">${I('link-2', 16)} Lampirkan Pautan Canva / Web / Drive (0 B)</button>
      </div>

      <div class="formgrid upload-defaults" id="defaults">
        ${select('Panitia', 'subject', d.subjects, initialSubject)}
        ${select('Tahun', 'year', d.years, initialYear)}
        ${select('Modul Pengurusan', 'category', d.categories, initialCategory)}
        <label>Folder Pengurusan<select name="topic" id="default-topic">${folderOptionsHtml(initialCategory, initialTopic)}</select></label>
        ${select('Tingkatan (jika berkaitan)', 'form', levels, initialForm, 'Semua / Tidak berkenaan')}
      </div>

      <div id="pane-file" ${mode === 'file' ? '' : 'hidden'}>
        <div class="drop" id="drop">
          ${I('file-up', 36)}
          <h3>Seret dan lepaskan fail di sini</h3>
          <p>Word (DOCX), PDF, PowerPoint (PPTX), Excel (XLSX), Imej PNG &amp; JPEG · Maksimum ${d.max_mb} MB setiap fail</p>
          <label class="secondary picker">Pilih Fail<input id="pick" type="file" multiple accept=".pdf,.docx,.pptx,.xlsx,.png,.jpg,.jpeg"></label>
        </div>
        <div id="queue"></div>
        <div class="actions">
          <button class="primary" id="publish" disabled>${I('upload', 17)} Terbitkan bahan</button>
          <a class="secondary" href="${backHref}">Lihat folder panitia →</a>
        </div>
      </div>

      <div id="pane-link" ${mode === 'link' ? '' : 'hidden'}>
        <p class="role-summary"><strong>Jimat ruang 100% (0 B kuota):</strong> Lampirkan pautan <strong>Canva, laman web</strong>, Google Docs, Slides, Sheets, fail besar (&gt;${d.max_mb} MB) atau folder DELIMa sedia ada. Pautan tetap muncul dalam folder panitia, boleh dicari, mempunyai Kod QR (PNG, PDF &amp; Word) dan dikira lengkap oleh Pemantauan GKMP.</p>
        <form id="attach-link-form" class="stack">
          ${field('Tajuk Dokumen / Pautan', 'title', '')}
          ${field('URL Pautan Canva / Laman Web / Google Drive / DELIMa (https://…)', 'external_url', '', 'url')}
          <label>Catatan (pilihan)<textarea name="description" maxlength="2000" placeholder="Contoh: Slaid Canva Bab 3 atau pautan Google Drive / laman web rujukan."></textarea></label>
          <p class="error" id="form-error" role="alert"></p>
          <div class="actions">
            <button type="submit" class="primary" id="save-link-btn">${I('link-2', 17)} Simpan Pautan ke Folder</button>
            <a class="secondary" href="${backHref}">Lihat folder panitia →</a>
          </div>
        </form>
        <div id="attached-links-log" class="attached-log" hidden></div>
      </div>
    </section>
  </div>`;

  const syncMode = nextMode => {
    mode = nextMode;
    document.querySelectorAll('[data-upload-mode]').forEach(btn => {
      const active = btn.dataset.uploadMode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    $('#pane-file').hidden = mode !== 'file';
    $('#pane-link').hidden = mode !== 'link';
  };
  document.querySelectorAll('[data-upload-mode]').forEach(btn => {
    btn.onclick = () => syncMode(btn.dataset.uploadMode);
  });

  const defaults = () => Object.fromEntries([...document.querySelectorAll('#defaults select')].map(x => [x.name, x.value]));

  const linkForm = $('#attach-link-form');
  if (linkForm) {
    linkForm.onsubmit = async e => {
      e.preventDefault();
      const errEl = $('#form-error');
      if (errEl) errEl.textContent = '';
      if (!linkForm.reportValidity()) return;
      const btn = $('#save-link-btn');
      const def = defaults();
      const v = values(linkForm);
      if (btn) btn.disabled = true;
      try {
        await send('/links', {
          ...def,
          title: v.title,
          external_url: v.external_url,
          description: v.description || '',
        });
        await refresh();
        const log = $('#attached-links-log');
        if (log) {
          log.hidden = false;
          const row = document.createElement('div');
          row.className = 'attached-log-item';
          row.innerHTML = `${I('check', 15)} <span><strong>${esc(v.title)}</strong> dilampirkan (0 B)</span>`;
          log.prepend(row);
        }
        linkForm.reset();
        notice('Pautan berjaya disimpan ke folder panitia.');
      } catch (err) {
        if (errEl) errEl.textContent = err.message;
        else error(err.message);
      } finally {
        if (btn) btn.disabled = false;
      }
    };
  }

  function update() {
    const pending = entries.filter(x => !x.done && !x.busy && !x.error);
    $('#publish').disabled = !pending.length || entries.some(x => x.busy);
  }

  function add(files) {
    const def = defaults();
    for (const file of files) {
      const entry = { file, confirm: false };
      entries.push(entry);
      const row = document.createElement('form');
      row.className = 'uploadrow';
      entry.row = row;
      row.innerHTML = `<div class="rowhead">
          <b>${I('file-text', 18)} ${esc(file.name)}</b>
          <small class="num">${size(file.size)}</small>
          <button type="button" class="iconbtn" data-remove aria-label="Keluarkan fail">${I('x', 16)}</button>
        </div>
        <fieldset>
          <div class="formgrid">
            ${field('Tajuk Dokumen', 'title', file.name.replace(/\.[^.]+$/, ''))}
            ${select('Modul Pengurusan', 'category', d.categories, def.category)}
            <label>Folder Pengurusan<select name="topic">${folderOptionsHtml(def.category, def.topic)}</select></label>
            ${select('Tingkatan', 'form', levels, def.form, 'Semua / Tidak berkenaan')}
          </div>
          <label>Catatan (pilihan)<textarea name="description" maxlength="2000"></textarea></label>
        </fieldset>
        <progress value="0" max="100"></progress>
        <div class="rowstatus" role="status">Sedia untuk diterbitkan</div>
        <button type="button" class="secondary" data-retry hidden>Cuba semula</button>`;
      row.onsubmit = e => e.preventDefault();
      row.elements.category.onchange = e => {
        row.elements.topic.innerHTML = folderOptionsHtml(e.target.value, '');
      };
      row.querySelector('[data-remove]').onclick = () => {
        entries.splice(entries.indexOf(entry), 1);
        row.remove();
        update();
      };
      row.querySelector('[data-retry]').onclick = () => process(entry);
      $('#queue').append(row);
      if (!file.size) {
        entry.error = true;
        row.querySelector('.rowstatus').textContent = 'Fail kosong (0 B) tidak boleh diterbitkan.';
      } else if (!(/\.(pdf|docx|pptx|xlsx|png|jpe?g)$/i).test(file.name)) {
        entry.error = true;
        row.querySelector('.rowstatus').textContent = 'Format fail tidak disokong. Gunakan Word (DOCX), PDF, PPTX, XLSX, PNG atau JPEG sahaja.';
      } else if (file.size > d.max_mb * 1e6) {
        entry.error = true;
        row.querySelector('.rowstatus').textContent = `Saiz fail (${size(file.size)}) melebihi had ${d.max_mb} MB. Gunakan tab "Lampirkan Pautan Canva / Web / Drive" untuk fail besar.`;
      }
    }
    update();
  }

  async function uploadChunked(item, meta, bar) {
    const auth = driveAuthHeaders();
    const initRes = await fetch('/api/upload-chunks/init', { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: '{}', cache: 'no-store' });
    if (initRes.status === 404) return false;
    const initData = await initRes.json().catch(() => ({}));
    if (!initRes.ok) {
      if (initData.driveAuthRequired) clearDriveToken();
      throw Object.assign(new Error(initData.error || ('Muat naik gagal (HTTP ' + initRes.status + ').')), { status: initRes.status, driveAuthRequired: !!initData.driveAuthRequired });
    }
    const { uploadId } = initData;
    const chunkSize = 512 * 1024;
    const total = item.file.size;
    for (let offset = 0; offset < total; offset += chunkSize) {
      const slice = item.file.slice(offset, offset + chunkSize);
      const res = await fetch('/api/upload-chunks/' + uploadId, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', ...auth }, body: slice, cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.driveAuthRequired) clearDriveToken();
        throw Object.assign(new Error(data.error || ('Muat naik gagal (HTTP ' + res.status + ').')), { status: res.status, driveAuthRequired: !!data.driveAuthRequired });
      }
      bar.value = Math.min(95, Math.round(95 * (offset + slice.size) / total));
    }
    const doneRes = await fetch('/api/upload-chunks/' + uploadId + '/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ ...meta, filename: item.file.name, confirm: item.confirm ? '1' : '0' }),
      cache: 'no-store',
    });
    const doneData = await doneRes.json().catch(() => ({}));
    if (doneRes.status !== 201) {
      if (doneData.driveAuthRequired) clearDriveToken();
      throw Object.assign(new Error(doneData.error || ('Muat naik gagal (HTTP ' + doneRes.status + ').')), { status: doneRes.status, driveAuthRequired: !!doneData.driveAuthRequired });
    }
    return true;
  }

  async function process(item) {
    if (item.busy || item.done || !item.row.reportValidity()) return;
    const row = item.row;
    const def = defaults();
    const rowVals = values(row);
    const meta = {
      ...def,
      ...rowVals,
      subject: def.subject,
      year: def.year,
      category: row.elements.category.value,
      topic: row.elements.topic.value,
      form: row.elements.form.value,
    };
    const fd = new FormData(row);
    fd.set('subject', meta.subject);
    fd.set('year', meta.year);
    fd.set('category', meta.category);
    fd.set('topic', meta.topic);
    fd.set('form', meta.form);
    fd.set('file', item.file);
    if (item.confirm) fd.set('confirm', '1');

    item.busy = true;
    item.error = false;
    row.querySelector('fieldset').disabled = true;
    row.querySelector('[data-remove]').disabled = true;
    row.querySelector('[data-retry]').hidden = true;
    update();

    const status = row.querySelector('.rowstatus');
    const bar = row.querySelector('progress');
    status.textContent = 'Sedang memuat naik ke Google Drive…';
    try {
      let usedChunked = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          usedChunked = await uploadChunked(item, meta, bar);
          break;
        } catch (err) {
          const isTransient = !err.status || [502, 503, 504].includes(err.status);
          if (attempt === 0 && isTransient && !err.driveAuthRequired) {
            status.textContent = 'Sambungan terganggu, mencuba semula secara automatik…';
            bar.value = 0;
            await new Promise(r => setTimeout(r, 800));
            continue;
          }
          if (!err.status) throw new Error('Sambungan terputus semasa muat naik. Sila semak internet dan cuba semula.');
          throw err;
        }
      }
      if (!usedChunked) {
        const auth = driveAuthHeaders();
        await new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', '/api/files');
          if (auth.Authorization) xhr.setRequestHeader('Authorization', auth.Authorization);
          xhr.responseType = 'json';
          xhr.upload.onprogress = e => { if (e.lengthComputable) bar.value = 100 * e.loaded / e.total; };
          xhr.onload = () => {
            if (xhr.status === 201) return resolve();
            if (xhr.response?.driveAuthRequired) clearDriveToken();
            reject(Object.assign(new Error(xhr.response?.error || ('Muat naik gagal (HTTP ' + xhr.status + ').')), { status: xhr.status }));
          };
          xhr.onerror = () => reject(new Error('Sambungan terputus. Cuba semula.'));
          xhr.send(fd);
        });
      }
      item.done = true;
      bar.value = 100;
      status.textContent = 'Berjaya diterbitkan ke Google Drive';
      row.querySelector('[data-remove]').hidden = true;
    } catch (e) {
      item.error = true;
      status.textContent = e.message;
      const retry = row.querySelector('[data-retry]');
      retry.hidden = false;
      item.confirm = e.status === 409;
      retry.textContent = item.confirm ? 'Terbitkan sebagai salinan' : 'Cuba semula';
      row.querySelector('fieldset').disabled = false;
      row.querySelector('[data-remove]').disabled = false;
    } finally {
      item.busy = false;
      update();
    }
  }

  $('#defaults [name=category]').onchange = e => {
    const newCat = e.target.value;
    $('#default-topic').innerHTML = folderOptionsHtml(newCat, '');
    for (const item of entries) {
      if (!item.done && !item.busy) {
        item.row.elements.category.value = newCat;
        item.row.elements.topic.innerHTML = folderOptionsHtml(newCat, '');
      }
    }
  };
  $('#defaults [name=topic]').onchange = e => {
    for (const item of entries) if (!item.done && !item.busy) item.row.elements.topic.value = e.target.value;
  };
  $('#defaults [name=form]').onchange = e => {
    for (const item of entries) if (!item.done && !item.busy) item.row.elements.form.value = e.target.value;
  };

  $('#pick').onchange = e => { add(e.target.files); e.target.value = ''; };
  const drop = $('#drop');
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); add(e.dataTransfer.files); };

  $('#publish').onclick = async () => {
    if (!isDriveReady()) {
      notice('Sila klik "Sign in with Google" untuk menyambungkan Google Drive terlebih dahulu.');
      document.querySelector('[data-drive-slot]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const todo = entries.filter(x => !x.done && !x.error);
    for (const item of todo) {
      if (!document.contains(item.row)) break;
      await process(item);
    }
    await refresh();
    if (entries.length && entries.every(x => x.done)) notice('Semua bahan berjaya diterbitkan ke Google Drive.');
  };
}
