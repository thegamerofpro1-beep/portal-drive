import { $, esc, I, state, canUpload, canReviewGkmp, size, date, query, link, field, select, modal, closeModal, confirmAction, notice, api, send, bindForm, button, heading, panitiaCards } from './core.js';
import { YEARS_RANGE, PANITIA_MODULES, HEADCOUNT_GUIDES, panitiaVisual, getModuleByKey, getModuleByCategory, formatFolderLabel, computeFolderSlotKey } from './catalog.js';
import { driveStorageCardHtml } from './drive-auth.js';
import { openQrModal } from './qr.js';

function getYearName(rawYear) {
  if (!rawYear) return '2026';
  const years = state.data?.years || [];
  const byId = years.find(y => String(y.id) === String(rawYear));
  if (byId) return byId.name;
  return String(rawYear);
}

function findYearObj(yearName) {
  const years = state.data?.years || [];
  return years.find(y => y.name === String(yearName)) || years.find(y => String(y.id) === String(yearName)) || null;
}

function moduleExpectedSlots(mod) {
  const slots = [];
  for (const folder of mod.folders) {
    if (folder.subItems) {
      for (const sub of folder.subItems) {
        slots.push({
          key: `${folder.key}::${sub.key}`,
          label: `${folder.label} › ${sub.label}`,
          folderKey: folder.key,
          subKey: sub.key,
        });
      }
    } else {
      slots.push({
        key: folder.key,
        label: folder.label,
        folderKey: folder.key,
        subKey: '',
      });
    }
  }
  return slots;
}

function yearButtonsHtml(route, currentYear, extraParams = {}) {
  const available = Array.from(new Set([...YEARS_RANGE, ...(state.data?.years || []).map(y => y.name)])).sort();
  return `<div class="segmented year-switcher" role="group" aria-label="Pilih tahun">
    ${available.map(yr => `<a class="seg-btn num ${String(yr) === String(currentYear) ? 'active' : ''}" href="${link(route, { ...extraParams, year: yr })}">${esc(yr)}</a>`).join('')}
  </div>`;
}

export async function panitiaPage(ticket, { onPreviewFile } = {}) {
  const main = $('#main');
  const d = state.data;
  const p = query();
  const subjectParam = p.get('subject');

  if (!subjectParam) {
    main.innerHTML = `<div class="wrap content">
      <div class="crumb"><a href="#home">Utama</a> <span>›</span> <span>Pilihan Panitia</span></div>
      ${heading('Pilihan Panitia Bidang Sains Sosial', 'Pilih panitia untuk mengakses pengurusan panitia, mesyuarat, kurikulum & PdPc, program & PLC, serta pentaksiran.', canUpload() ? `<a class="primary" href="#upload">${I('upload', 17)} Muat Naik Bahan</a>` : '')}
      <div class="info-strip">
        <span><strong>6 Panitia Aktif</strong> · Pengurusan digital bersepadu Bidang Sains Sosial</span>
        <a href="#gkmp">Lihat Pemantauan GKMP ${I('arrow-right', 15)}</a>
      </div>
      ${panitiaCards(d.subjects, false)}
    </div>`;
    return;
  }

  const subjectObj = d.subjects.find(s => String(s.id) === String(subjectParam)) || d.subjects[0];
  if (!subjectObj) {
    main.innerHTML = `<div class="wrap content"><p class="error">Panitia tidak ditemui.</p></div>`;
    return;
  }

  const yearName = getYearName(p.get('year') || '2026');
  const yearObj = findYearObj(yearName);
  const mod = getModuleByKey(p.get('module') || 'panitia');
  const vis = panitiaVisual(subjectObj);

  const activeFolder = mod.folders.find(f => f.key === p.get('folder')) || mod.folders[0];
  const isHeadcountFolder = activeFolder.key === 'pent_headcount';

  const [res, hcRes] = await Promise.all([
    yearObj
      ? api(`/panitia/files?subject=${encodeURIComponent(subjectObj.id)}&year=${encodeURIComponent(yearObj.id)}`)
      : Promise.resolve({ files: [] }),
    isHeadcountFolder
      ? api(`/panitia/headcount?subject=${encodeURIComponent(subjectObj.id)}&year=${encodeURIComponent(yearName)}`).catch(() => ({ links: [] }))
      : Promise.resolve({ links: [] }),
  ]);
  if (ticket !== state.version) return;

  const allFiles = res.files || [];
  const headcountLinks = hcRes.links || [];
  const hcByForm = new Map(headcountLinks.map(h => [String(h.form), h]));
  const activeSub = activeFolder.subItems
    ? (activeFolder.subItems.find(s => s.key === p.get('sub')) || activeFolder.subItems[0])
    : null;
  const activeTopicKey = activeSub ? `${activeFolder.key}::${activeSub.key}` : activeFolder.key;

  const hasForms = Array.isArray(activeFolder.forms) && activeFolder.forms.length > 0;
  let activeForm = p.get('form') || '';
  if (hasForms) {
    if (activeFolder.forms.length === 1) activeForm = activeFolder.forms[0];
    else if (activeForm !== 'all' && !activeFolder.forms.includes(activeForm)) activeForm = activeFolder.forms[0];
  } else {
    activeForm = '';
  }

  // Count files per module & per folder slot
  const moduleCatId = getModuleByCategory(d.categories, mod.key);
  const countBySlot = new Map();
  const countByFolder = new Map();
  for (const f of allFiles) {
    const slotKey = computeFolderSlotKey(f);
    if (slotKey) {
      countBySlot.set(slotKey, (countBySlot.get(slotKey) || 0) + 1);
      const baseFolder = slotKey.split('::')[0];
      countByFolder.set(baseFolder, (countByFolder.get(baseFolder) || 0) + 1);
    }
  }

  const countForModule = m => {
    const keys = new Set(m.folders.map(f => f.key));
    const catId = getModuleByCategory(d.categories, m.key);
    return allFiles.filter(f => {
      const slot = computeFolderSlotKey(f);
      if (slot) return keys.has(slot.split('::')[0]);
      return Number(f.category) === Number(catId);
    }).length;
  };

  // Filter files for active folder (+ form if applicable)
  const slotFilesAllForms = allFiles.filter(f => f.topic === activeTopicKey);
  const visibleFiles = hasForms && activeForm && activeForm !== 'all'
    ? slotFilesAllForms.filter(f => String(f.form) === String(activeForm))
    : slotFilesAllForms;

  // Uncategorized files inside this module (uploaded before folder tags or via general library)
  const moduleSlotSet = new Set(moduleExpectedSlots(mod).map(s => s.key));
  const legacyModuleFiles = allFiles.filter(f => Number(f.category) === Number(moduleCatId) && !moduleSlotSet.has(computeFolderSlotKey(f)));

  const uploadHref = link('upload', {
    subject: subjectObj.id,
    year: yearObj?.id || '',
    category: moduleCatId,
    module: mod.key,
    topic: activeTopicKey,
    form: hasForms && activeForm !== 'all' ? activeForm : '',
  });
  const attachLinkHref = link('upload', {
    subject: subjectObj.id,
    year: yearObj?.id || '',
    category: moduleCatId,
    module: mod.key,
    topic: activeTopicKey,
    form: hasForms && activeForm !== 'all' ? activeForm : '',
    mode: 'link',
  });

  const folderDeepUrl = `${location.origin}/${link('panitia', {
    subject: subjectObj.id,
    year: yearName,
    module: mod.key,
    folder: activeFolder.key,
    sub: activeSub?.key || '',
    form: activeForm || '',
  })}`;

  const activeFolderHeading = activeSub
    ? `${activeFolder.label} › ${activeSub.label}`
    : activeFolder.label;

  const folderSubLabel = [
    subjectObj.name,
    yearName,
    mod.name,
    hasForms && activeForm !== 'all' ? 'Tingkatan ' + activeForm : '',
  ].filter(Boolean).join(' · ');

  const moduleTabsHtml = PANITIA_MODULES.map(m => {
    const cnt = countForModule(m);
    const active = m.key === mod.key;
    return `<a class="mod-tab ${active ? 'active' : ''}" href="${link('panitia', { subject: subjectObj.id, year: yearName, module: m.key })}">
      <span>${esc(m.short)}</span>
      <span class="mod-count num">${cnt}</span>
    </a>`;
  }).join('');

  const folderSidebarHtml = mod.folders.map(folder => {
    const isCurrentFolder = folder.key === activeFolder.key;
    const fCount = countByFolder.get(folder.key) || 0;
    if (folder.subItems) {
      const subLinks = folder.subItems.map(sub => {
        const slotKey = `${folder.key}::${sub.key}`;
        const sCount = countBySlot.get(slotKey) || 0;
        const isSubActive = isCurrentFolder && activeSub?.key === sub.key;
        return `<a class="sub-folder-link ${isSubActive ? 'active' : ''}" href="${link('panitia', { subject: subjectObj.id, year: yearName, module: mod.key, folder: folder.key, sub: sub.key })}">
          <span>${esc(sub.label)}</span>
          <span class="folder-cnt num ${sCount > 0 ? 'has-files' : ''}">${sCount}</span>
        </a>`;
      }).join('');
      return `<div class="folder-group ${isCurrentFolder ? 'open' : ''}">
        <a class="folder-link ${isCurrentFolder ? 'active' : ''}" href="${link('panitia', { subject: subjectObj.id, year: yearName, module: mod.key, folder: folder.key, sub: folder.subItems[0].key })}">
          ${I(isCurrentFolder ? 'folder-open' : 'folder', 16)}
          <span class="folder-name">${esc(folder.label)}</span>
          <span class="folder-cnt num ${fCount > 0 ? 'has-files' : ''}">${fCount}</span>
        </a>
        <div class="sub-folder-list">${subLinks}</div>
      </div>`;
    }
    return `<a class="folder-link ${isCurrentFolder ? 'active' : ''}" href="${link('panitia', { subject: subjectObj.id, year: yearName, module: mod.key, folder: folder.key, form: folder.forms ? folder.forms[0] : '' })}">
      ${I(isCurrentFolder ? 'folder-open' : 'folder', 16)}
      <span class="folder-name">${esc(folder.label)}</span>
      ${folder.qr ? `<span class="qr-tag" title="Menyokong Kod QR">${I('qr-code', 13)}</span>` : ''}
      <span class="folder-cnt num ${fCount > 0 ? 'has-files' : ''}">${fCount}</span>
    </a>`;
  }).join('');

  const formsBarHtml = hasForms
    ? `<div class="form-tabs" role="group" aria-label="Pilih Tingkatan">
        ${activeFolder.forms.map(lvl => {
          const lvlCnt = slotFilesAllForms.filter(f => String(f.form) === String(lvl)).length;
          return `<a class="form-tab num ${activeForm === lvl ? 'active' : ''}" href="${link('panitia', { subject: subjectObj.id, year: yearName, module: mod.key, folder: activeFolder.key, form: lvl })}">Tingkatan ${esc(lvl)} <span class="tab-cnt">${lvlCnt}</span></a>`;
        }).join('')}
        ${activeFolder.forms.length > 1
          ? `<a class="form-tab num ${activeForm === 'all' ? 'active' : ''}" href="${link('panitia', { subject: subjectObj.id, year: yearName, module: mod.key, folder: activeFolder.key, form: 'all' })}">Semua <span class="tab-cnt">${slotFilesAllForms.length}</span></a>`
          : ''}
      </div>`
    : '';

  const headcountPanelHtml = isHeadcountFolder
    ? (() => {
        const formsOrdered = ['5', '4', '3', '2', '1'];
        const guideText = HEADCOUNT_GUIDES[activeForm] || HEADCOUNT_GUIDES.all;
        const editable = canReviewGkmp();
        const cards = formsOrdered.map(lvl => {
          const item = hcByForm.get(lvl);
          const hasUrl = Boolean(item?.url && /^https?:\/\//i.test(item.url));
          const isCurrent = activeForm === lvl;
          const label = item?.title || `Headcount ${vis.short} T${lvl} (${yearName})`;
          return `<div class="hc-chip ${isCurrent ? 'current' : ''} ${hasUrl ? '' : 'empty-slot'}">
            <div class="hc-chip-top">
              <strong class="num">Tingkatan ${esc(lvl)}</strong>
              <span class="hc-badge ${hasUrl ? 'ready' : ''}">${hasUrl ? 'Sheet Aktif' : 'Belum dipaut'}</span>
            </div>
            <small>${esc(hasUrl ? label : 'Pautan Google Sheets belum dilampirkan')}</small>
            <div class="hc-chip-actions">
              ${hasUrl
                ? `<a class="primary compact-btn" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Buka Sheet ${I('external-link', 13)}</a>`
                : editable
                  ? `<button type="button" class="gold-btn compact-btn" data-hc-edit="${esc(lvl)}">${I('plus', 13)} Lampirkan</button>`
                  : `<span class="unattached-note">Menunggu UPP</span>`}
              ${editable && hasUrl ? `<button type="button" class="secondary compact-btn" data-hc-edit="${esc(lvl)}" aria-label="Sunting pautan Tingkatan ${esc(lvl)}">${I('pencil', 13)}</button>` : ''}
            </div>
          </div>`;
        }).join('');
        return `<section class="hc-panel">
          <div class="hc-panel-head">
            <div>
              <span class="eyebrow-muted">HCTR2 · PAUTAN GOOGLE SHEETS HEADCOUNT ${esc(yearName)}</span>
              <h3>Headcount Panitia ${esc(subjectObj.name)}</h3>
            </div>
            <a class="secondary compact-btn" href="https://sites.google.com/moe-dl.edu.my/hctr2/2026" target="_blank" rel="noopener noreferrer">Portal HCTR2 ${I('external-link', 13)}</a>
          </div>
          <p class="hc-guide">${I('clipboard-check', 15)} <span>${esc(guideText)} <em>(Log masuk akaun DELIMa @moe-dl.edu.my jika diminta oleh Google Sheets.)</em></span></p>
          <div class="hc-grid">${cards}</div>
        </section>`;
      })()
    : '';

  const renderFileRows = list => {
    if (!list.length) {
      return `<div class="empty folder-empty">
        ${I('folder-open', 32)}
        <h3>Belum ada dokumen dalam folder ini</h3>
        <p>${canUpload() ? 'Muat naik fail Word, PDF, PPTX, XLSX, PNG atau JPEG (sehingga ' + d.max_mb + ' MB) ke Google Drive atau lampirkan pautan Canva / Laman Web / DELIMa tanpa had (0 B kuota).' : 'Dokumen bagi folder ini akan dipaparkan di sini selepas dimuat naik oleh Guru, GKMP atau Pentadbir.'}</p>
        ${canUpload() ? `<div class="empty-actions"><a class="primary" href="${uploadHref}">${I('upload', 16)} Muat Naik ke Folder Ini</a><a class="secondary" href="${attachLinkHref}">${I('link-2', 16)} Lampirkan Pautan Canva / Web / Drive</a></div>` : ''}
      </div>`;
    }
    return `<div class="filelist">${list.map(f => {
      const isLink = f.ext === 'link' && /^https?:\/\//i.test(f.external_url || '');
      const fileQrUrl = `${location.origin}/${link('panitia', {
        subject: subjectObj.id,
        year: yearName,
        module: mod.key,
        folder: activeFolder.key,
        sub: activeSub?.key || '',
        form: f.form || '',
        file: f.id,
      })}`;
      const qrSubtitle = `${subjectObj.name} · ${yearName} · ${formatFolderLabel(f.topic, f.form) || mod.short}`;
      const metaLine = isLink
        ? `Pautan · ${esc(f.filename)} · 0 B · Ditambah ${date(f.created)}`
        : `${esc(f.ext.toUpperCase())} · ${size(f.bytes)} · Dimuat naik ${date(f.created)}`;
      const primaryAction = isLink
        ? `<a class="primary compact-btn" href="${esc(f.external_url)}" target="_blank" rel="noopener noreferrer" aria-label="Buka pautan ${esc(f.title)}">${I('external-link', 15)} <span>Buka Pautan</span></a>`
        : `<a class="download" download="${esc(f.filename)}" aria-label="Muat turun ${esc(f.title)}" href="/api/files/${esc(f.id)}/download">${I('download', 16)} <span>Muat Turun</span></a>`;
      return `<article class="fileitem">
        <span class="fileicon">${I(isLink ? 'link-2' : 'file-text', 21)}</span>
        <div class="fileinfo">
          <button class="filetitle" data-file="${esc(f.id)}">${esc(f.title)}</button>
          <small>${esc(formatFolderLabel(f.topic, f.form) || mod.name)}</small>
          <small class="num">${metaLine}</small>
        </div>
        <div class="file-actions">
          <button type="button" class="secondary icon-label-btn" data-qr-url="${esc(fileQrUrl)}" data-qr-title="${esc(f.title)}" data-qr-sub="${esc(qrSubtitle)}" aria-label="Kod QR ${esc(f.title)}">${I('qr-code', 16)} <span>Kod QR</span></button>
          ${primaryAction}
          ${canUpload() ? `<button type="button" class="secondary icon-label-btn" data-edit="${esc(f.id)}" aria-label="Urus ${esc(f.title)}">${I('pencil', 15)}</button><button type="button" class="danger icon-label-btn" data-delete="${esc(f.id)}" data-title="${esc(f.title)}" aria-label="Padam ${esc(f.title)}">${I('trash-2', 15)}</button>` : ''}
        </div>
      </article>`;
    }).join('')}</div>`;
  };

  main.innerHTML = `<div class="wrap content">
    <div class="crumb">
      <a href="#home">Utama</a> <span>›</span>
      <a href="#panitia">Panitia</a> <span>›</span>
      <span>${esc(subjectObj.name)}</span>
    </div>

    <section class="panitia-banner">
      <div class="panitia-banner-id">
        <div class="panitia-thumb" style="--card-tone:${vis.color}">
          <img src="${esc(vis.image)}" alt="Panitia ${esc(subjectObj.name)}" referrerpolicy="no-referrer">
        </div>
        <div>
          <span class="eyebrow-light">PENGURUSAN PANITIA · BIDANG SAINS SOSIAL</span>
          <h1>${esc(subjectObj.name)}</h1>
          <p>${esc(vis.subtitle)} · <span class="num">${allFiles.length} dokumen dimuat naik pada sesi ${esc(yearName)}</span></p>
        </div>
      </div>
      <div class="panitia-banner-controls">
        ${yearButtonsHtml('panitia', yearName, { subject: subjectObj.id, module: mod.key, folder: activeFolder.key, sub: activeSub?.key || '', form: activeForm })}
        <div class="panitia-switcher-row">
          <label class="inline-select">
            <span>Tukar Panitia</span>
            <select id="panitia-jump">${d.subjects.map(s => `<option value="${esc(s.id)}" ${String(s.id) === String(subjectObj.id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
          </label>
          <a class="secondary compact-btn" href="${link('gkmp', { year: yearName, subject: subjectObj.id })}">${I('clipboard-check', 15)} Status GKMP</a>
        </div>
      </div>
    </section>

    <nav class="module-tabs" aria-label="Modul Pengurusan Panitia">${moduleTabsHtml}</nav>

    <div data-drive-slot="compact">${driveStorageCardHtml(true)}</div>

    <div class="workspace-grid">
      <aside class="folder-rail" aria-label="Senarai folder ${esc(mod.name)}">
        <div class="rail-head">
          <h2>${esc(mod.name)}</h2>
          <p>${esc(mod.description)}</p>
        </div>
        <div class="folder-list">${folderSidebarHtml}</div>
      </aside>

      <section class="folder-stage">
        <div class="stage-head">
          <div>
            <span class="stage-meta">${esc(folderSubLabel)}</span>
            <h2>${esc(activeFolderHeading)}</h2>
          </div>
          <div class="stage-actions">
            <button type="button" class="${activeFolder.qr ? 'gold-btn' : 'secondary'}" data-qr-url="${esc(folderDeepUrl)}" data-qr-title="${esc(activeFolderHeading)}" data-qr-sub="${esc(folderSubLabel)}">${I('qr-code', 16)} Kod QR Folder</button>
            ${canUpload() ? `<a class="secondary" href="${attachLinkHref}">${I('link-2', 16)} Lampirkan Pautan</a><a class="primary" href="${uploadHref}">${I('upload', 16)} Muat Naik ke Folder Ini</a>` : ''}
          </div>
        </div>

        ${formsBarHtml}
        ${headcountPanelHtml}
        ${activeFolder.qr ? `<div class="qr-callout">${I('qr-code', 18)} <span>Folder ini menjana <strong>Kod QR automatik</strong> bagi dokumen ${esc(activeFolder.label.replace(/^\d+\.\s*/, ''))}. Klik <strong>Kod QR Folder</strong> atau butang <strong>Kod QR</strong> pada setiap fail untuk imbasan serta muat turun <strong>PNG, PDF dan Word (DOCX)</strong>.</span></div>` : ''}
        ${!yearObj ? `<div class="qr-callout">Tahun ${esc(yearName)} belum didaftarkan dalam jadual tahun pangkalan data.</div>` : ''}

        ${renderFileRows(visibleFiles)}

        ${legacyModuleFiles.length ? `<div class="legacy-block">
          <div class="sectionhead"><h3>Dokumen umum lain dalam ${esc(mod.short)} (${esc(yearName)})</h3><span class="sectionline"></span><span class="num">${legacyModuleFiles.length} fail</span></div>
          ${renderFileRows(legacyModuleFiles)}
        </div>` : ''}
      </section>
    </div>
  </div>`;

  const jump = $('#panitia-jump');
  if (jump) {
    jump.onchange = () => {
      location.hash = link('panitia', { subject: jump.value, year: yearName, module: mod.key });
    };
  }

  if (isHeadcountFolder && canReviewGkmp()) {
    main.querySelectorAll('[data-hc-edit]').forEach(btn => {
      btn.onclick = () => {
        const lvl = btn.dataset.hcEdit;
        const current = hcByForm.get(lvl) || {};
        modal(
          `Pautan Headcount Tingkatan ${lvl}`,
          `<p class="modal-sub"><strong>${esc(subjectObj.name)}</strong> · Sesi ${esc(yearName)} · Tingkatan ${esc(lvl)}</p>
          <form id="hc-link-form" class="stack">
            ${field('Tajuk Ringkas Sheet', 'title', current.title || `${yearName} F${lvl} HC ${subjectObj.name}`, 'text', false)}
            ${field('URL Google Sheets (https://docs.google.com/spreadsheets/…)', 'url', current.url || '', 'url', false)}
            <small class="muted-note">Kosongkan URL dan simpan jika ingin menanggalkan pautan.</small>
            ${button('Simpan Pautan Headcount', 'check')}
          </form>`,
        );
        bindForm('#hc-link-form', async b => {
          await send('/panitia/headcount', {
            subject_id: subjectObj.id,
            year_name: yearName,
            form: lvl,
            title: b.title,
            url: b.url,
          });
          closeModal();
          notice(`Pautan Headcount Tingkatan ${lvl} disimpan.`);
          await panitiaPage(ticket, { onPreviewFile });
        });
      };
    });
  }

  const deepFileId = p.get('file');
  if (deepFileId && onPreviewFile) {
    setTimeout(() => onPreviewFile(deepFileId), 80);
  }
}

export async function gkmpPage(ticket) {
  const main = $('#main');
  const d = state.data;
  const p = query();
  const yearName = getYearName(p.get('year') || '2026');
  const subjectFilter = p.get('subject') || '';

  const mon = await api(`/gkmp/monitoring?year=${encodeURIComponent(yearName)}`);
  if (ticket !== state.version) return;

  const files = mon.files || [];
  const reviews = mon.reviews || [];
  const reviewMap = new Map(reviews.map(r => [`${r.subject_id}::${r.module_key}`, r]));
  const canReview = canReviewGkmp();

  const visibleSubjects = subjectFilter
    ? d.subjects.filter(s => String(s.id) === String(subjectFilter))
    : d.subjects;

  let totalModules = 0;
  let completeModules = 0;
  let reviewedModules = 0;
  let totalDocs = 0;

  const panitiaReports = visibleSubjects.map(subj => {
    const subjFiles = files.filter(f => Number(f.subject) === Number(subj.id));
    totalDocs += subjFiles.length;

    let subjFilledSlots = 0;
    let subjTotalSlots = 0;

    const modules = PANITIA_MODULES.map(mod => {
      const expected = moduleExpectedSlots(mod);
      const slotSet = new Set(expected.map(s => s.key));
      const catId = getModuleByCategory(d.categories, mod.key);

      const modFiles = subjFiles.filter(f => {
        const sk = computeFolderSlotKey(f);
        if (sk) return slotSet.has(sk);
        return Number(f.category) === Number(catId);
      });

      const filledSet = new Set();
      for (const f of modFiles) {
        const sk = computeFolderSlotKey(f);
        if (sk && slotSet.has(sk)) filledSet.add(sk);
      }

      const filledCount = filledSet.size;
      const expectedCount = expected.length;
      subjFilledSlots += filledCount;
      subjTotalSlots += expectedCount;

      const autoComplete = expectedCount > 0 && filledCount >= expectedCount;
      const review = reviewMap.get(`${subj.id}::${mod.key}`) || null;
      const effectiveComplete = review?.status_override === 'lengkap'
        ? true
        : review?.status_override === 'belum'
          ? false
          : autoComplete;
      const isReviewed = !!review?.reviewed;

      totalModules += 1;
      if (effectiveComplete) completeModules += 1;
      if (isReviewed) reviewedModules += 1;

      const missing = expected.filter(s => !filledSet.has(s.key));
      const uploaded = expected.filter(s => filledSet.has(s.key));

      return {
        mod,
        expectedCount,
        filledCount,
        docCount: modFiles.length,
        autoComplete,
        effectiveComplete,
        isReviewed,
        review,
        missing,
        uploaded,
      };
    });

    const pct = subjTotalSlots ? Math.round((subjFilledSlots / subjTotalSlots) * 100) : 0;
    return { subj, vis: panitiaVisual(subj), docCount: subjFiles.length, subjFilledSlots, subjTotalSlots, pct, modules };
  });

  const subjectFilterBar = `<div class="filter-strip" role="group" aria-label="Tapis mengikut panitia">
    <a class="seg-btn ${!subjectFilter ? 'active' : ''}" href="${link('gkmp', { year: yearName })}">Semua Panitia</a>
    ${d.subjects.map(s => `<a class="seg-btn ${String(subjectFilter) === String(s.id) ? 'active' : ''}" href="${link('gkmp', { year: yearName, subject: s.id })}">${esc(panitiaVisual(s).short)}</a>`).join('')}
  </div>`;

  const reportCardsHtml = panitiaReports.map(rep => {
    const rowsHtml = rep.modules.map(m => {
      const statusLabel = m.effectiveComplete ? 'Lengkap, tahniah' : 'Belum lengkap';
      const statusClass = m.effectiveComplete ? 'status-complete' : 'status-pending';
      const revLabel = m.isReviewed ? 'Telah disemak' : 'Belum disemak';
      const revClass = m.isReviewed ? 'status-reviewed' : 'status-unreviewed';
      const overrideNote = m.review?.status_override && m.review.status_override !== 'auto' ? ' (Disahkan GKMP)' : ' (Auto)';

      return `<tr>
        <td>
          <div class="gkmp-mod-cell">
            <strong>${esc(m.mod.name)}</strong>
            <details class="slot-details">
              <summary class="num">${m.filledCount} / ${m.expectedCount} folder diisi · ${m.docCount} fail</summary>
              <div class="slot-lists">
                ${m.uploaded.length ? `<p class="slot-ok"><strong>Ada dokumen (${m.uploaded.length}):</strong> ${m.uploaded.map(s => esc(s.label)).join(', ')}</p>` : ''}
                ${m.missing.length ? `<p class="slot-miss"><strong>Belum dimuat naik (${m.missing.length}):</strong> ${m.missing.slice(0, 8).map(s => esc(s.label)).join(', ')}${m.missing.length > 8 ? ` dan ${m.missing.length - 8} lagi…` : ''}</p>` : '<p class="slot-ok">Semua folder dalam modul ini mempunyai dokumen.</p>'}
              </div>
            </details>
          </div>
        </td>
        <td>
          <span class="status-text ${statusClass}">${esc(statusLabel)}</span>
          <small class="status-sub">${esc(overrideNote)}</small>
        </td>
        <td>
          <span class="status-text ${revClass}">${esc(revLabel)}</span>
          ${m.review?.updated_at ? `<small class="status-sub">${esc(m.review.reviewer_name)} · ${date(m.review.updated_at)}</small>` : ''}
        </td>
        <td class="gkmp-comment-cell">
          ${m.review?.comment ? `<p class="gkmp-comment">${esc(m.review.comment)}</p>` : '<span class="muted-dash">Tiada komen lagi</span>'}
        </td>
        <td class="gkmp-action-cell">
          <div class="table-actions">
            <a class="textbtn" href="${link('panitia', { subject: rep.subj.id, year: yearName, module: m.mod.key })}">Buka</a>
            ${canReview ? `<button type="button" class="secondary compact-btn" data-gkmp-review="${esc(rep.subj.id)}::${esc(m.mod.key)}" data-subject-name="${esc(rep.subj.name)}" data-module-name="${esc(m.mod.name)}">${I('pencil', 14)} Semak</button>` : ''}
          </div>
        </td>
      </tr>`;
    }).join('');

    return `<section class="gkmp-card">
      <div class="gkmp-card-head">
        <div class="gkmp-subj-id">
          <div class="panitia-thumb small" style="--card-tone:${rep.vis.color}">
            <img src="${esc(rep.vis.image)}" alt="Panitia ${esc(rep.subj.name)}" referrerpolicy="no-referrer">
          </div>
          <div>
            <h2>${esc(rep.subj.name)}</h2>
            <p class="num">${rep.subjFilledSlots} / ${rep.subjTotalSlots} folder diisi (${rep.pct}%) · ${rep.docCount} dokumen sesi ${esc(yearName)}</p>
          </div>
        </div>
        <div class="gkmp-progress-wrap">
          <div class="gkmp-bar"><div class="gkmp-bar-fill" style="width:${rep.pct}%"></div></div>
          <a class="secondary compact-btn" href="${link('panitia', { subject: rep.subj.id, year: yearName, module: 'panitia' })}">Buka Panitia ${I('arrow-right', 14)}</a>
        </div>
      </div>
      <div class="table-scroll">
        <table class="gkmp-table">
          <thead>
            <tr>
              <th>Modul & Semakan Automatik</th>
              <th>Status Kelengkapan</th>
              <th>Semakan GKMP</th>
              <th>Komen GKMP</th>
              <th>Tindakan</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </section>`;
  }).join('');

  const printDate = date(new Date().toISOString());
  const gkmpHeadControls = `<div class="gkmp-head-controls">
    ${yearButtonsHtml('gkmp', yearName, { subject: subjectFilter })}
    <button type="button" class="secondary compact-btn" id="gkmp-print-btn">${I('file-text', 15)} Cetak Laporan</button>
  </div>`;

  main.innerHTML = `<div class="wrap content">
    <div class="print-report-header">
      <div class="print-brand">SMK TAMAN RINTING 2 · BIDANG SAINS SOSIAL</div>
      <h1>Laporan Pemantauan &amp; Semakan GKMP (Sesi ${esc(yearName)})</h1>
      <p>Dicetak pada ${esc(printDate)} · ${esc(state.data?.user?.name || '')}</p>
    </div>
    <div class="crumb"><a href="#home">Utama</a> <span>›</span> <span>Pemantauan GKMP</span></div>
    ${heading('Pemantauan & Semakan GKMP', 'Semakan automatik kelengkapan dokumen semua panitia Bidang Sains Sosial berserta pengesahan dan komen GKMP.', gkmpHeadControls)}

    <div class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">Panitia Dipantau</span>
        <strong class="kpi-value num">${panitiaReports.length}</strong>
        <small>Sesi persekolahan ${esc(yearName)}</small>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Modul Lengkap</span>
        <strong class="kpi-value num">${completeModules} <span class="kpi-total">/ ${totalModules}</span></strong>
        <small>Semakan automatik & pengesahan</small>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Telah Disemak GKMP</span>
        <strong class="kpi-value num">${reviewedModules} <span class="kpi-total">/ ${totalModules}</span></strong>
        <small>${totalModules - reviewedModules} modul belum disemak</small>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Jumlah Dokumen</span>
        <strong class="kpi-value num">${totalDocs}</strong>
        <small>Dimuat naik dalam tahun ${esc(yearName)}</small>
      </div>
    </div>

    ${subjectFilterBar}
    <div class="gkmp-stack">${reportCardsHtml}</div>
  </div>`;

  const printBtn = $('#gkmp-print-btn');
  if (printBtn) printBtn.onclick = () => window.print();

  // Bind review buttons
  main.querySelectorAll('[data-gkmp-review]').forEach(btn => {
    btn.onclick = () => {
      const [subjectId, moduleKey] = btn.dataset.gkmpReview.split('::');
      const existing = reviewMap.get(`${subjectId}::${moduleKey}`) || {};
      modal(
        'Semakan & Komen GKMP',
        `<p class="modal-sub"><strong>${esc(btn.dataset.subjectName)}</strong> · ${esc(btn.dataset.moduleName)} · Sesi ${esc(yearName)}</p>
        <form id="gkmp-review-form" class="stack">
          ${select('Status Semakan GKMP', 'reviewed', [
            { id: '1', name: 'Telah disemak' },
            { id: '0', name: 'Belum disemak' },
          ], existing.reviewed ? '1' : '0')}
          ${select('Status Kelengkapan', 'status_override', [
            { id: 'auto', name: 'Semak secara automatik berdasarkan folder' },
            { id: 'lengkap', name: 'Lengkap, tahniah' },
            { id: 'belum', name: 'Belum lengkap' },
          ], existing.status_override || 'auto')}
          <label>Komen GKMP<textarea name="comment" maxlength="1000" placeholder="Contoh: Lengkap, tahniah. Teruskan kecemerlangan pengurusan fail panitia.">${esc(existing.comment || '')}</textarea></label>
          ${button('Simpan Semakan GKMP', 'check')}
        </form>`,
      );
      bindForm('#gkmp-review-form', async b => {
        await send('/gkmp/review', {
          subject_id: Number(subjectId),
          year_name: yearName,
          module_key: moduleKey,
          reviewed: b.reviewed === '1',
          status_override: b.status_override,
          comment: b.comment,
        });
        closeModal();
        notice('Semakan dan komen GKMP berjaya disimpan.');
        await gkmpPage(ticket);
      });
    };
  });
}

export async function connectPage(ticket) {
  const main = $('#main');
  const res = await api('/connect');
  if (ticket !== state.version) return;

  const links = res.links || [];
  const sekolahLinks = links.filter(l => l.group_key === 'sekolah');
  const headcountLinks = links.filter(l => l.group_key === 'headcount');
  const portalLinks = links.filter(l => l.group_key === 'portal');
  const editable = canReviewGkmp();

  const openLinkModal = item => {
    const isEdit = !!item;
    modal(
      isEdit ? 'Sunting Pautan STaR2 Connect' : 'Tambah Pautan STaR2 Connect',
      `<form id="connect-form" class="stack">
        ${select('Kategori Pautan', 'group_key', [
          { id: 'sekolah', name: 'Sekolah (UPP, SK@S, REDPEN, dsb.)' },
          { id: 'headcount', name: 'HCTR2 · Headcount & Markah Peperiksaan' },
          { id: 'portal', name: 'Portal Rasmi (DELIMa, idMe, KPM, dsb.)' },
        ], item?.group_key || 'sekolah')}
        ${field('Nama Pautan', 'title', item?.title || '')}
        ${field('Keterangan Ringkas', 'description', item?.description || '', 'text', false)}
        ${field('URL Pautan (https://…)', 'url', item?.url || '', 'url', false)}
        ${button(isEdit ? 'Simpan Pautan' : 'Tambah Pautan', 'check')}
      </form>
      ${isEdit ? `<hr><button type="button" class="danger" id="delete-connect-link">${I('trash-2', 15)} Padam Pautan</button>` : ''}`,
    );
    bindForm('#connect-form', async b => {
      if (isEdit) {
        await send('/connect/' + item.id, b, 'PATCH');
        notice('Pautan STaR2 Connect dikemas kini.');
      } else {
        await send('/connect', b, 'POST');
        notice('Pautan baharu ditambah ke STaR2 Connect.');
      }
      closeModal();
      await connectPage(ticket);
    });
    if (isEdit) {
      $('#delete-connect-link').onclick = async () => {
        const ok = await confirmAction({
          title: 'Padam pautan ini?',
          message: `Pautan "${item.title}" akan dipadam daripada direktori STaR2 Connect.`,
          confirmText: 'Padam pautan',
          danger: true,
        });
        if (!ok) return;
        await api('/connect/' + item.id, { method: 'DELETE' });
        closeModal();
        notice('Pautan dipadam.');
        await connectPage(ticket);
      };
    }
  };

  const renderGroup = (items, emptyText) => {
    if (!items.length) return `<div class="empty">${I('link-2', 28)}<p>${esc(emptyText)}</p></div>`;
    return `<div class="connect-grid">${items.map(item => {
      const hasUrl = Boolean(item.url && /^https?:\/\//i.test(item.url));
      let hostLabel = 'Pautan belum dilampirkan';
      if (hasUrl) {
        try { hostLabel = new URL(item.url).hostname.replace(/^www\./, ''); } catch { hostLabel = item.url; }
      }
      const iconName = item.group_key === 'headcount' ? 'clipboard-check' : item.group_key === 'sekolah' ? 'link-2' : 'globe';
      return `<article class="connect-card ${hasUrl ? '' : 'unattached'}">
        <div class="connect-card-top">
          <span class="connect-icon">${I(iconName, 19)}</span>
          <div class="connect-copy">
            <h3>${esc(item.title)}</h3>
            ${item.description ? `<p>${esc(item.description)}</p>` : ''}
            <small>${esc(hostLabel)}</small>
          </div>
        </div>
        <div class="connect-card-actions">
          ${hasUrl
            ? `<a class="primary compact-btn" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Buka Pautan ${I('external-link', 14)}</a>`
            : editable
              ? `<button type="button" class="gold-btn compact-btn" data-edit-link="${esc(item.id)}">${I('plus', 14)} Lampirkan Pautan</button>`
              : `<span class="unattached-note">Belum dilampirkan</span>`}
          ${editable && hasUrl ? `<button type="button" class="secondary compact-btn" data-edit-link="${esc(item.id)}">${I('pencil', 14)} Sunting</button>` : ''}
        </div>
      </article>`;
    }).join('')}</div>`;
  };

  main.innerHTML = `<div class="wrap content">
    <div class="crumb"><a href="${state.data ? '#home' : '#'}">Utama</a> <span>›</span> <span>STaR2 Connect</span></div>
    ${heading('STaR2 Connect', 'Direktori pautan pantas sistem sekolah, Headcount HCTR2 2026 dan portal rasmi Kementerian Pendidikan Malaysia.', `<div class="gkmp-head-controls"><button type="button" class="gold-btn" data-qr-url="${esc(location.origin + '/')}" data-qr-title="Pusat Pengurusan Digital Bidang Sains Sosial" data-qr-sub="SMK Taman Rinting 2 · Portal Rasmi">${I('qr-code', 16)} Kod QR Portal</button>${editable ? `<button type="button" class="primary" id="add-connect-btn">${I('plus', 16)} Tambah Pautan</button>` : ''}</div>`)}

    <section class="connect-section">
      <div class="sectionhead">
        <h2>Pautan Sekolah</h2>
        <span class="sectionline"></span>
        <span class="num">${sekolahLinks.length} pautan</span>
      </div>
      ${renderGroup(sekolahLinks, 'Tiada pautan sekolah buat masa ini.')}
    </section>

    <section class="connect-section">
      <div class="sectionhead">
        <h2>HCTR2 · Headcount &amp; Markah Peperiksaan (2026)</h2>
        <span class="sectionline"></span>
        <span class="num">${headcountLinks.length} pautan</span>
      </div>
      ${renderGroup(headcountLinks, 'Tiada pautan Headcount atau Markah Peperiksaan buat masa ini.')}
    </section>

    <section class="connect-section">
      <div class="sectionhead">
        <h2>Portal Rasmi</h2>
        <span class="sectionline"></span>
        <span class="num">${portalLinks.length} portal</span>
      </div>
      ${renderGroup(portalLinks, 'Tiada portal rasmi buat masa ini.')}
    </section>
  </div>`;

  const addBtn = $('#add-connect-btn');
  if (addBtn) addBtn.onclick = () => openLinkModal(null);

  main.querySelectorAll('[data-edit-link]').forEach(btn => {
    btn.onclick = () => {
      const target = links.find(l => String(l.id) === String(btn.dataset.editLink));
      if (target) openLinkModal(target);
    };
  });
}

export function wireQrButtons() {
  document.addEventListener('click', async e => {
    const btn = e.target.closest('[data-qr-url]');
    if (!btn) return;
    e.preventDefault();
    await openQrModal({
      url: btn.dataset.qrUrl,
      title: btn.dataset.qrTitle || 'Kod QR Dokumen',
      subtitle: btn.dataset.qrSub || '',
    });
  });
}
