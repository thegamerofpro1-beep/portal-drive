import { $, esc, I, state, canUpload, isAdmin, size, date, model, query, link, levels, field, select, notice, closeModal, modal, error, api, send, refresh, bindForm, button, heading, mark, bidangLogoUrl, panitiaCards } from './core.js';
import { initDriveAuth, signInGoogleDrive, signOutGoogleDrive, driveStorageCardHtml, driveAuthHeaders, clearDriveToken } from './drive-auth.js';
import { DEFAULT_SUBJECTS, formatFolderLabel, findFolderInfo } from './catalog.js';
import { uploadPage } from './upload.js';
import { adminPage, editFile } from './manage.js';
import { panitiaPage, gkmpPage, connectPage, wireQrButtons } from './social360.js';
import { mountResourceViewer } from './viewer.js';

const main = $('#main');

function syncDriveSlots() {
  document.querySelectorAll('[data-drive-slot]').forEach(slot => {
    slot.innerHTML = driveStorageCardHtml(slot.dataset.driveSlot === 'compact');
  });
}

async function downloadResource(href, filename) {
  let res;
  try {
    res = await fetch(href, { cache: 'no-store', headers: driveAuthHeaders() });
  } catch {
    throw new Error('Sambungan internet terganggu semasa memuat turun fail. Sila cuba semula.');
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    if (err.driveAuthRequired) {
      clearDriveToken();
      modal('Sambungkan Google Drive', `<p>${esc(err.error || 'Sila sambungkan akaun Google Drive anda untuk memuat turun fail ini.')}</p><div data-drive-slot="compact">${driveStorageCardHtml(true)}</div>`);
      return;
    }
    throw new Error(err.error || `Muat turun gagal (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'dokumen';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function header() {
  const user = state.data?.user;
  const route = location.hash.slice(1).split('?')[0] || (user ? 'home' : '');
  const isHome = route === '' || route === 'home' || route === 'subjects';
  const navLinks = [
    [user ? 'home' : '', 'Utama', isHome],
    ['panitia', 'Panitia', route === 'panitia'],
    ['gkmp', 'GKMP', route === 'gkmp'],
    ['connect', 'STaR2 Connect', route === 'connect'],
    ...(user ? [['library', 'Perpustakaan', route === 'library']] : []),
    ...(isAdmin() ? [['admin', 'Pentadbiran', route === 'admin']] : []),
  ];

  $('#header').innerHTML = `<div class="wrap mast">
    <div class="identity">
      <a class="brand" href="${user ? '#home' : '#'}">
        ${mark()}
        <span><b>Bidang Sains Sosial</b><small>SMK Taman Rinting 2</small></span>
      </a>
    </div>
    <nav aria-label="Menu utama">
      ${navLinks.map(([k, t, active]) => `<a href="#${k}" ${active ? 'aria-current="page"' : ''}>${esc(t)}</a>`).join('')}
      <button class="navhelp" data-help>Bantuan</button>
    </nav>
    <div class="mast-right">
      ${user
        ? `<button class="accountbutton" data-profile aria-label="Profil pengguna"><span class="avatar">${esc(user.name.slice(0, 1).toUpperCase())}</span><span>${esc(user.name)}</span>${I('chevron-down', 14)}</button>`
        : `<button class="gold-btn mastlogin" data-login>${I('user', 15)} ${state.brand?.needsSetup ? 'Tetapkan Pentadbir' : 'Log Masuk'}</button>`}
    </div>
  </div>`;
}

function openSetup(destHash = '#home') {
  modal(
    'Tetapkan Kata Laluan Pentadbir Awal',
    `<p class="loginintro">Pangkalan data Supabase baharu dikesan. Tetapkan kata laluan pertama untuk akaun pentadbir rasmi (<strong>pentadbir</strong>) bagi melengkapkan persediaan portal Bidang Sains Sosial.</p>
    <form id="setup" class="stack">
      <label>ID pengguna pentadbir<div class="inputicon">${I('user', 17)}<input name="username" value="pentadbir" readonly></div></label>
      <label>Nama paparan<div class="inputicon">${I('user', 17)}<input name="name" value="Pentadbir Sekolah" required maxlength="100"></div></label>
      <label>Kata laluan baharu (minimum 8 aksara)<div class="inputicon">${I('lock-keyhole', 17)}<input name="password" type="password" autocomplete="new-password" placeholder="Minimum 8 aksara" required minlength="8" maxlength="200"><button type="button" class="eye" aria-label="Tunjukkan kata laluan" data-eye>${I('eye', 17)}</button></div></label>
      <label>Sahkan kata laluan<div class="inputicon">${I('lock-keyhole', 17)}<input name="confirm" type="password" autocomplete="new-password" placeholder="Taip semula kata laluan" required minlength="8" maxlength="200"><button type="button" class="eye" aria-label="Tunjukkan kata laluan" data-eye>${I('eye', 17)}</button></div></label>
      <div class="remember"><label><input type="checkbox" name="remember" checked> Kekalkan log masuk</label></div>
      ${button('Tetapkan & Log Masuk', 'check')}
    </form>`,
  );
  $('#modal').classList.add('sign-in');
  $('#setup [name=password]')?.focus();
  bindForm('#setup', async b => {
    if (b.password !== b.confirm) throw new Error('Pengesahan kata laluan tidak sepadan.');
    await send('/setup', { name: b.name, password: b.password, confirm: b.confirm, remember: !!b.remember });
    state.brand = { ...state.brand, needsSetup: false };
    await refresh();
    closeModal();
    main.innerHTML = `<div class="loading">${mark()}<h2>Bidang Sains Sosial · SMK Taman Rinting 2</h2><p>Menyediakan pusat pengurusan digital…</p></div>`;
    await new Promise(r => setTimeout(r, 260));
    if (location.hash === destHash) await render();
    else location.hash = destHash;
    notice('Kata laluan pentadbir ditetapkan. Selamat datang ke Pusat Pengurusan Digital.');
  });
}

function openLogin(destHash = '#home', introText = '', prefillUsername = '') {
  if (state.brand?.needsSetup) {
    openSetup(destHash);
    return;
  }
  modal(
    'Log Masuk Portal',
    `<p class="loginintro">${esc(introText || 'Gunakan ID pengguna (atau e-mel MOE / Gmail berdaftar) dan kata laluan SMK Taman Rinting 2 anda.')}</p>
    <form id="login" class="stack">
      <label>ID pengguna / E-mel<div class="inputicon">${I('user', 17)}<input name="username" autocomplete="username" placeholder="Masukkan ID pengguna" value="${esc(prefillUsername)}" required maxlength="80" ${prefillUsername ? '' : 'autofocus'}></div></label>
      <label>Kata laluan<div class="inputicon">${I('lock-keyhole', 17)}<input name="password" type="password" autocomplete="current-password" placeholder="Masukkan kata laluan" required maxlength="200" ${prefillUsername ? 'autofocus' : ''}><button type="button" class="eye" aria-label="Tunjukkan kata laluan" data-eye>${I('eye', 17)}</button></div></label>
      <div class="remember"><label><input type="checkbox" name="remember"> Ingat saya</label><button type="button" class="textbtn" data-forgot>Lupa kata laluan?</button></div>
      ${button('Log Masuk')}
    </form>`,
  );
  $('#modal').classList.add('sign-in');
  if (prefillUsername) $('#login [name=password]')?.focus();
  else $('#login [name=username]')?.focus();
  bindForm('#login', async b => {
    await send('/login', { ...b, remember: !!b.remember });
    await refresh();
    closeModal();
    main.innerHTML = `<div class="loading">${mark()}<h2>Bidang Sains Sosial · SMK Taman Rinting 2</h2><p>Memuatkan pusat pengurusan digital…</p></div>`;
    await new Promise(r => setTimeout(r, 260));
    if (location.hash === destHash) await render();
    else location.hash = destHash;
  });
}

function coverHeroHtml(user) {
  const quickTiles = [
    { href: user ? '#home' : '#', icon: 'home', label: 'UTAMA', desc: 'Halaman utama' },
    { href: '#panitia', icon: 'layers', label: 'PANITIA', desc: '6 subjek · 5 modul' },
    { href: '#gkmp', icon: 'clipboard-check', label: 'GKMP', desc: 'Pemantauan & semakan' },
    { href: '#connect', icon: 'globe', label: 'STaR2 CONNECT', desc: 'Pautan rasmi' },
  ];

  return `<section class="cover-hero">
    <div class="wrap cover-inner">
      <div class="cover-center">
        <div class="cover-bidang-logo">
          <img src="${esc(bidangLogoUrl())}" alt="Bidang Sains Sosial SMK Taman Rinting 2" referrerpolicy="no-referrer">
        </div>

        <p class="cover-eyebrow">SELAMAT DATANG KE</p>
        <h1 class="cover-title">PUSAT PENGURUSAN DIGITAL</h1>
        <p class="cover-subtitle">BIDANG SAINS SOSIAL</p>
        <p class="cover-school">SMK TAMAN RINTING 2</p>

        <div class="cover-cta-row">
          ${user
            ? `<a class="gold-btn cover-cta" href="#panitia">Akses Pengurusan Panitia ${I('arrow-right', 17)}</a>`
            : `<button type="button" class="gold-btn cover-cta" data-login>Akses Pengurusan Panitia ${I('arrow-right', 17)}</button>`}
          <a class="cover-ghost-btn" href="#connect">${I('globe', 16)} STaR2 Connect</a>
          <button type="button" class="cover-ghost-btn" data-qr-url="${esc(location.origin + '/')}" data-qr-title="Pusat Pengurusan Digital Bidang Sains Sosial" data-qr-sub="SMK Taman Rinting 2 · Portal Rasmi">${I('qr-code', 16)} Kod QR Portal</button>
        </div>
      </div>

      <nav class="cover-dock" aria-label="Akses pantas portal">
        ${quickTiles.map(tile => `<a class="dock-tile" href="${tile.href}">
          <span class="dock-icon">${I(tile.icon, 20)}</span>
          <strong>${esc(tile.label)}</strong>
          <small>${esc(tile.desc)}</small>
        </a>`).join('')}
      </nav>

      <div class="cover-plaque">
        <p class="plaque-kicker">Inisiatif Transformasi Digital oleh</p>
        <h2 class="plaque-name">CIKGU LOGASWARY A/P RAMAN PILLAI</h2>
        <p class="plaque-role">Guru Kanan Mata Pelajaran Sains Sosial · SMK Taman Rinting 2</p>
        <p class="plaque-motto">IMAGINE • BELIEVE • ACHIEVE</p>
      </div>
    </div>
  </section>`;
}

function landingGuest() {
  const subjects = state.brand.subjects?.length ? state.brand.subjects : DEFAULT_SUBJECTS;
  const setupBanner = state.brand?.needsSetup
    ? `<div class="welcome-bar">
        <div>
          <span class="eyebrow-muted">PERSEDIAAN AWAL SUPABASE</span>
          <h2>Tetapkan Kata Laluan Pentadbir Pertama</h2>
          <p>Pangkalan data Supabase berjaya disambungkan. Klik butang di sebelah untuk menetapkan kata laluan rasmi akaun <strong>pentadbir</strong>.</p>
        </div>
        <button type="button" class="gold-btn" data-login>${I('lock-keyhole', 16)} Tetapkan Kata Laluan Pentadbir</button>
      </div>`
    : '';
  main.innerHTML = `${coverHeroHtml(null)}
    <div class="wrap home-below">
      ${setupBanner}
      <section id="subjects" class="collection">
        <div class="sectionhead">
          <h2>Pilihan Panitia Bidang Sains Sosial</h2>
          <span class="sectionline"></span>
          <span class="count num">${subjects.length} mata pelajaran</span>
        </div>
        ${panitiaCards(subjects, true)}
      </section>
    </div>`;
  if (location.hash === '#subjects') $('#subjects')?.scrollIntoView();
  const selected = location.hash.match(/^#subject-(\d+)$/);
  if (selected) {
    const subj = subjects.find(s => String(s.id) === selected[1]);
    openLogin(link('panitia', { subject: selected[1], year: '2026', module: 'panitia' }), subj ? `Log masuk untuk membuka pengurusan Panitia ${subj.name}.` : '');
  }
}

function forgot(reset = false) {
  modal(
    reset ? 'Tetapkan kata laluan baharu' : 'Lupa kata laluan',
    reset
      ? `<form id="recovery" class="stack"><p>Masukkan kod yang diberikan oleh pentadbir sekolah.</p>${field('Kod pemulihan', 'code')}${field('Kata laluan baharu (minimum 8 aksara)', 'password', '', 'password')}${button('Simpan kata laluan', 'check')}</form>`
      : `<form id="recovery" class="stack"><p>Masukkan ID pengguna anda. Pentadbir sekolah akan menyemak permintaan dan menyerahkan kod pemulihan selepas pengesahan identiti.</p>${field('ID pengguna', 'username')}${button('Hantar permintaan')}<button type="button" class="textbtn" data-reset>Saya sudah mempunyai kod</button></form>`,
  );
  bindForm('#recovery', async b => {
    await send(reset ? '/reset' : '/forgot', b);
    modal(
      reset ? 'Kata laluan dikemas kini' : 'Permintaan diterima',
      reset
        ? '<p>Log masuk menggunakan kata laluan baharu anda.</p>'
        : '<p>Jika akaun wujud, permintaan tersedia untuk semakan pentadbir. Hubungi pentadbir sekolah bagi mendapatkan kod.</p><button class="secondary" data-reset>Masukkan kod pemulihan</button>',
    );
  });
}

function profile() {
  const u = state.data.user;
  modal(
    'Profil Saya',
    `<form id="profile" class="stack">
      <p class="modal-sub">${esc(u.username)} · ${esc(u.role)}</p>
      ${field('Nama paparan', 'name', u.name)}
      ${field('Kata laluan semasa (untuk menukar kata laluan)', 'old', '', 'password', false)}
      ${field('Kata laluan baharu (minimum 8 aksara)', 'password', '', 'password', false)}
      ${button('Simpan profil', 'check')}
    </form>
    <hr>
    <div data-drive-slot="compact">${driveStorageCardHtml(true)}</div>
    <hr>
    <button class="secondary" data-logout>${I('log-out', 16)} Log keluar</button>`,
  );
  bindForm('#profile', async b => {
    await send('/profile', b);
    await refresh();
    closeModal();
    await render();
    notice('Profil disimpan.');
  });
}

function search(q = '') {
  return `<form class="search" id="search">${I('search')}<input aria-label="Cari bahan" name="q" placeholder="Cari tajuk dokumen, nama fail atau folder…" value="${esc(q)}" maxlength="200"><button>Cari</button></form>`;
}

function bindSearch(params = {}) {
  bindForm('#search', b => {
    location.hash = link('library', { ...params, q: b.q, page: 1 });
  });
}

const uploadLink = p => canUpload() ? `<a class="primary" href="${link('upload', p)}">${I('upload', 17)} Muat Naik Bahan</a>` : '';

function rows(list, trash = false) {
  if (!list.length) {
    return `<div class="empty">${I('folder-open', 32)}<h3>${trash ? 'Tong sampah kosong' : 'Tiada bahan ditemui'}</h3><p>${trash ? 'Bahan yang dipadam akan dipaparkan di sini.' : 'Bahan yang sepadan akan dipaparkan di sini.'}</p></div>`;
  }
  return `<div class="filelist">${list.map(f => {
    const isLink = f.ext === 'link' && /^https?:\/\//i.test(f.external_url || '');
    const folderDisplay = formatFolderLabel(f.topic, f.form);
    const info = findFolderInfo(f.topic);
    const qrUrl = `${location.origin}/${link('panitia', {
      subject: f.subject,
      year: model('years', f.year) || '2026',
      module: info?.module?.key || 'panitia',
      folder: info?.folder?.key || '',
      sub: info?.sub?.key || '',
      form: f.form || '',
      file: f.id,
    })}`;
    const qrSub = [model('subjects', f.subject), model('years', f.year), folderDisplay || model('categories', f.category)].filter(Boolean).join(' · ');
    const metaLine = isLink
      ? `Pautan · ${esc(f.filename)} · 0 B · Ditambah ${date(f.created)}`
      : `${esc(f.ext.toUpperCase())} · ${size(f.bytes)} · Dimuat naik ${date(f.created)}`;
    const mainAction = isLink
      ? `<a class="primary compact-btn" href="${esc(f.external_url)}" target="_blank" rel="noopener noreferrer" aria-label="Buka pautan ${esc(f.title)}">${I('external-link', 15)} <span>Buka Pautan</span></a>`
      : `<a class="download" download="${esc(f.filename)}" aria-label="Muat turun ${esc(f.title)}" href="/api/files/${esc(f.id)}/download">${I('download', 16)} <span>Muat Turun</span></a>`;
    return `<article class="fileitem">
      <span class="fileicon">${I(isLink ? 'link-2' : 'file-text', 21)}</span>
      <div class="fileinfo">
        <button class="filetitle" data-file="${esc(f.id)}">${esc(f.title)}</button>
        <small>${esc(model('subjects', f.subject))} · ${esc(model('categories', f.category))} · <span class="num">${esc(model('years', f.year))}</span>${folderDisplay ? ' · ' + esc(folderDisplay) : ''}</small>
        <small class="num">${metaLine}</small>
      </div>
      <div class="file-actions">
        ${trash
          ? `<button class="secondary" data-restore="${esc(f.id)}">Pulihkan</button>`
          : `<button type="button" class="secondary icon-label-btn" data-qr-url="${esc(qrUrl)}" data-qr-title="${esc(f.title)}" data-qr-sub="${esc(qrSub)}" aria-label="Kod QR ${esc(f.title)}">${I('qr-code', 15)} <span>QR</span></button>
             ${mainAction}
             ${canUpload() ? `<button type="button" class="secondary icon-label-btn" data-edit="${esc(f.id)}" aria-label="Urus ${esc(f.title)}">${I('pencil', 15)}</button><button type="button" class="danger icon-label-btn" data-delete="${esc(f.id)}" data-title="${esc(f.title)}" aria-label="Padam ${esc(f.title)}">${I('trash-2', 15)}</button>` : ''}`}
      </div>
    </article>`;
  }).join('')}</div>`;
}

async function dashboard(ticket) {
  const d = state.data;
  const recent = await api('/files');
  if (ticket !== state.version) return;

  const unlimitedQuota = Number(d.quota) === 0;
  const storage = isAdmin()
    ? `<aside class="dashboard-tools">
        <h2>Pentadbiran & Storan</h2>
        <div class="storage">
          <div class="tool-title">${I('hard-drive', 19)} <b>Penggunaan Kuota Portal</b></div>
          ${unlimitedQuota
            ? `<div class="space-used num">${size(d.used)} <small>digunakan</small></div>
               <small>Mod tanpa had · Mengikut kapasiti Google Drive / DELIMa</small>`
            : `<div class="space-used num">${size(d.used)} <small>/ ${size(d.quota)}</small></div>
               <progress value="${d.used}" max="${d.quota}"></progress>
               <small class="num">${size(Math.max(0, d.quota - d.used))} berbaki</small>
               ${d.used >= d.quota * 0.8 ? '<strong>Amaran: storan hampir penuh.</strong>' : ''}`}
          <a href="#admin?tab=settings">${I('hard-drive', 17)} Pecahan Storan &amp; Tetapan ${I('arrow-right', 15)}</a>
          <a href="#admin?tab=accounts">${I('users', 17)} Pengurusan Akaun ${I('arrow-right', 15)}</a>
        </div>
        <div data-drive-slot>${driveStorageCardHtml()}</div>
      </aside>`
    : `<aside class="dashboard-tools">
        <h2>Storan Google Drive</h2>
        <div data-drive-slot>${driveStorageCardHtml()}</div>
      </aside>`;

  main.innerHTML = `${coverHeroHtml(d.user)}
    <div class="wrap home-below">
      <div class="welcome-bar">
        <div>
          <span class="eyebrow-muted">AKAUN AKTIF · ${esc(d.user.role.toUpperCase())}</span>
          <h2>Selamat datang, ${esc(d.user.name)}</h2>
        </div>
        <div class="welcome-bar-search">${search()}</div>
      </div>

      <section class="collection">
        <div class="sectionhead">
          <h2>Pilihan Panitia Bidang Sains Sosial</h2>
          <span class="sectionline"></span>
          ${uploadLink({})}
        </div>
        ${panitiaCards(d.subjects, false)}
      </section>

      <div class="dashboard-lower">
        <section>
          <div class="sectionhead">
            <h2>Dokumen Terkini</h2>
            <span class="sectionline"></span>
            <a href="#library">Semua dokumen ${I('arrow-right', 15)}</a>
          </div>
          ${rows(recent.files.slice(0, 6))}
        </section>
        ${storage}
      </div>
    </div>`;
  bindSearch();
}

async function library(ticket) {
  const p = query();
  const params = Object.fromEntries(p);
  const d = state.data;
  const res = await api('/files?' + p);
  if (ticket !== state.version) return;

  const browse = (key, item, base) => `<a class="choice" href="${link('library', { ...base, [key]: item.id })}">${I('folder', 15)} ${esc(item.name)}</a>`;
  const crumbs = [`<a href="#home">Utama</a>`, `<a href="#library">Perpustakaan</a>`];
  let base = {};
  for (const [k, t] of [['subject', 'subjects'], ['year', 'years'], ['category', 'categories']]) {
    if (p.get(k)) {
      base[k] = p.get(k);
      crumbs.push(`<a href="${link('library', base)}">${esc(model(t, p.get(k)))}</a>`);
    }
  }

  main.innerHTML = `<div class="wrap content">
    <div class="crumb">${crumbs.join(' <span>›</span> ')}</div>
    ${heading('Perpustakaan Dokumen', 'Carian menyeluruh semua dokumen panitia Bidang Sains Sosial.', uploadLink(base))}
    <div data-drive-slot="compact">${driveStorageCardHtml(true)}</div>
    <section class="library-search">
      ${search(p.get('q'))}
      <details class="filter-block" ${matchMedia('(min-width: 761px)').matches ? 'open' : ''}>
        <summary>${I('list-filter', 17)} Penapis dan susunan ${I('chevron-down', 15)}</summary>
        <div class="filters" id="filters">
          ${select('Panitia', 'subject', d.subjects, p.get('subject'), 'Semua panitia')}
          ${select('Tahun', 'year', d.years, p.get('year'), 'Semua tahun')}
          ${select('Modul Pengurusan', 'category', d.categories, p.get('category'), 'Semua modul')}
          ${select('Tingkatan', 'form', levels, p.get('form'), 'Semua tingkatan')}
          ${select('Susunan', 'sort', [{ id: 'new', name: 'Terkini' }, { id: 'old', name: 'Paling lama' }, { id: 'az', name: 'Tajuk A–Z' }], p.get('sort'))}
        </div>
      </details>
    </section>
    <div class="choices">
      ${!p.get('subject')
        ? d.subjects.map(x => browse('subject', x, {})).join('')
        : !p.get('year')
          ? d.years.map(x => browse('year', x, { subject: p.get('subject') })).join('')
          : !p.get('category')
            ? d.categories.map(x => browse('category', x, base)).join('')
            : ''}
    </div>
    <div class="sectionhead">
      <h2>Senarai Dokumen</h2>
      <span class="sectionline"></span>
      <span class="num">${res.total} dokumen</span>
    </div>
    ${rows(res.files)}
    ${pagination(res, params, 'library')}
  </div>`;
  bindSearch(params);
  $('#filters').onchange = e => {
    location.hash = link('library', { ...params, [e.target.name]: e.target.value, page: 1 });
  };
}

export function pagination(r, params, route) {
  return r.total > 12
    ? `<div class="pager num">${r.page > 1 ? `<a href="${link(route, { ...params, page: r.page - 1 })}">← Sebelumnya</a>` : ''} Halaman ${r.page} daripada ${Math.ceil(r.total / 12)} ${r.page * 12 < r.total ? `<a href="${link(route, { ...params, page: r.page + 1 })}">Seterusnya →</a>` : ''}</div>`
    : '';
}

export async function preview(id) {
  const f = await api('/files/' + id);
  const isLink = f.ext === 'link' && /^https?:\/\//i.test(f.external_url || '');
  const folderDisplay = formatFolderLabel(f.topic, f.form);
  const info = findFolderInfo(f.topic);
  const qrUrl = `${location.origin}/${link('panitia', {
    subject: f.subject,
    year: model('years', f.year) || '2026',
    module: info?.module?.key || 'panitia',
    folder: info?.folder?.key || '',
    sub: info?.sub?.key || '',
    form: f.form || '',
    file: f.id,
  })}`;
  const qrSub = [model('subjects', f.subject), model('years', f.year), folderDisplay || model('categories', f.category)].filter(Boolean).join(' · ');

  modal(
    f.title,
    `<div class="previewmeta">
      <p><strong>${esc(model('subjects', f.subject))}</strong> › ${esc(model('years', f.year))} › ${esc(model('categories', f.category))}${folderDisplay ? ' › ' + esc(folderDisplay) : ''}</p>
      <p class="num">${isLink ? `Pautan · ${esc(f.filename)} · 0 B kuota portal · Ditambah ${date(f.created)}` : `${esc(f.filename)} · ${esc(f.ext.toUpperCase())} · ${size(f.bytes)} · Dimuat naik ${date(f.created)}`}</p>
      ${f.description ? `<p>${esc(f.description)}</p>` : ''}
    </div>
    <div class="actions">
      ${isLink
        ? `<a class="primary" href="${esc(f.external_url)}" target="_blank" rel="noopener noreferrer">${I('external-link', 17)} Buka Pautan</a>`
        : `<a class="primary" download="${esc(f.filename)}" href="/api/files/${esc(id)}/download">${I('download', 17)} Muat Turun</a>`}
      <button type="button" class="gold-btn" data-qr-url="${esc(qrUrl)}" data-qr-title="${esc(f.title)}" data-qr-sub="${esc(qrSub)}">${I('qr-code', 16)} Kod QR</button>
      ${canUpload() ? `<button class="secondary" data-edit="${esc(id)}">${I('pencil', 16)} Urus bahan</button>` : ''}
    </div>
    ${isLink
      ? `<div class="link-preview-box">
          <div class="link-preview-head">${I('link-2', 18)} <strong>Pautan Luaran / Canva / Google Drive / DELIMa</strong></div>
          <p class="link-preview-url"><a href="${esc(f.external_url)}" target="_blank" rel="noopener noreferrer">${esc(f.external_url)}</a></p>
          <p class="muted-note">Bahan ini disimpan sebagai pautan terus (0 B kuota portal). Klik <strong>Buka Pautan</strong> di atas untuk membukanya dalam tab baharu. Log masuk akaun DELIMa <strong>@moe-dl.edu.my</strong> atau e-mel biasa jika diminta.</p>
        </div>`
      : `<div id="resource-viewer" class="viewer"></div>`}`,
    !isLink,
  );
  if (!isLink) mountResourceViewer($('#resource-viewer'), f, $('#modal'));
}

export async function render() {
  const ticket = ++state.version;
  closeModal();
  header();
  const route = location.hash.slice(1).split('?')[0];
  try {
    if (route === 'connect') {
      await connectPage(ticket);
      return;
    }
    if (!state.data) {
      landingGuest();
      if (route === 'guru') {
        openLogin('#panitia', 'Log masuk menggunakan akaun Guru STaR2 untuk mengakses semua panitia, memuat naik, memuat turun dan memadam bahan.', 'guru star2');
      } else if (['panitia', 'gkmp', 'library', 'upload', 'admin'].includes(route)) {
        openLogin(location.hash || '#home', 'Sila log masuk untuk mengakses ruang pengurusan portal Bidang Sains Sosial.');
      }
      return;
    }
    if (route === 'guru') {
      if (state.data.user.role === 'Guru') {
        location.hash = '#panitia';
        return;
      }
      await dashboard(ticket);
      if (ticket !== state.version) return;
      modal(
        'Akses Akaun Guru STaR2',
        `<p>Anda sedang log masuk sebagai <strong>${esc(state.data.user.username)}</strong> (${esc(state.data.user.role)}).</p>
        <p>Klik butang di bawah untuk bertukar ke akaun <strong>guru star2</strong> (peranan Guru) bagi menguji muat naik, muat turun dan padam bahan.</p>
        <div class="actions">
          <button type="button" class="primary" data-switch-guru>${I('user', 16)} Tukar ke Akaun Guru (guru star2)</button>
          <a class="secondary" href="#panitia">Teruskan ke Panitia</a>
        </div>`,
      );
      return;
    }
    if (route === 'panitia') await panitiaPage(ticket, { onPreviewFile: preview });
    else if (route === 'gkmp') await gkmpPage(ticket);
    else if (route === 'library') await library(ticket);
    else if (route === 'upload' && canUpload()) uploadPage();
    else if (route === 'admin' && isAdmin()) await adminPage(ticket);
    else await dashboard(ticket);
  } catch (e) {
    if (ticket === state.version) {
      main.innerHTML = `<div class="wrap content"><p class="error">${esc(e.message)}</p><button class="secondary" data-reload>Cuba semula</button></div>`;
    }
  }
}

document.addEventListener('click', async e => {
  const t = e.target.closest('button,a');
  if (!t) return;
  try {
    if (t.tagName === 'A' && t.getAttribute('href')?.startsWith('/api/files/') && t.getAttribute('href')?.endsWith('/download')) {
      e.preventDefault();
      await downloadResource(t.getAttribute('href'), t.getAttribute('download'));
      return;
    }
    if (t.hasAttribute('data-google-signin')) {
      t.disabled = true;
      try {
        const res = await signInGoogleDrive();
        notice('Google Drive disambungkan (' + (res.folderName || 'Pusat Sumber Sains Sosial') + ').');
      } finally {
        if (document.contains(t)) t.disabled = false;
      }
      return;
    }
    if (t.hasAttribute('data-google-signout')) {
      await signOutGoogleDrive();
      notice('Sambungan Google Drive diputuskan.');
      return;
    }
    if (t.hasAttribute('data-login')) openLogin('#home');
    if (t.hasAttribute('data-guest-subject')) {
      e.preventDefault();
      const subjects = state.brand.subjects?.length ? state.brand.subjects : DEFAULT_SUBJECTS;
      const selected = subjects.find(s => String(s.id) === String(t.dataset.guestSubject));
      openLogin(link('panitia', { subject: t.dataset.guestSubject, year: '2026', module: 'panitia' }), selected ? `Log masuk untuk membuka pengurusan Panitia ${selected.name}.` : '');
    }
    if (t.hasAttribute('data-help')) {
      modal(
        'Bantuan Pusat Pengurusan Digital',
        `<p><strong>Pusat Pengurusan Digital Bidang Sains Sosial</strong> SMK Taman Rinting 2 menempatkan pengurusan 6 panitia, 5 modul dokumentasi, kod QR automatik dan pemantauan GKMP tanpa tarikh tamat.</p>
        <p>Format bahan yang disokong: <strong>Word (DOCX), PDF, PowerPoint (PPTX), Excel (XLSX), Imej PNG &amp; JPEG</strong> (sehingga ${esc(state.data?.max_mb || 25)} MB setiap fail ke Google Drive), serta <strong>pautan Canva, laman web dan Google Drive / DELIMa</strong> tanpa had (0 B kuota).</p>
        <p>Sambungan <strong>Google Drive</strong> menyokong akaun <strong>MOE DELIMa (@moe-dl.edu.my)</strong> dan <strong>e-mel biasa (@gmail.com)</strong>. Setiap kod QR dijana secara automatik dan boleh dimuat turun sebagai <strong>PNG, PDF atau Word (DOCX)</strong>.</p>
        <div class="actions">
          <button type="button" class="gold-btn" data-qr-url="${esc(location.origin + '/')}" data-qr-title="Pusat Pengurusan Digital Bidang Sains Sosial" data-qr-sub="SMK Taman Rinting 2 · Portal Rasmi">${I('qr-code', 16)} Dapatkan Kod QR Portal</button>
        </div>`,
      );
    }
    if (t.hasAttribute('data-switch-guru')) {
      await send('/logout', {});
      await signOutGoogleDrive();
      state.data = null;
      closeModal();
      header();
      landingGuest();
      openLogin('#panitia', 'Log masuk menggunakan akaun Guru STaR2 untuk mengakses semua panitia, memuat naik, memuat turun dan memadam bahan.', 'guru star2');
      return;
    }
    if (t.hasAttribute('data-eye')) {
      const input = t.closest('.inputicon')?.querySelector('input');
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      t.innerHTML = I(show ? 'eye-off' : 'eye', 17);
      t.setAttribute('aria-label', show ? 'Sembunyikan kata laluan' : 'Tunjukkan kata laluan');
    }
    if (t.hasAttribute('data-forgot')) forgot();
    if (t.hasAttribute('data-reset')) forgot(true);
    if (t.hasAttribute('data-profile')) profile();
    if (t.hasAttribute('data-logout')) {
      await send('/logout', {});
      await signOutGoogleDrive();
      state.data = null;
      location.hash = '';
      render();
    }
    if (t.dataset.file) await preview(t.dataset.file);
    if (t.dataset.edit) await editFile(t.dataset.edit);
    if (t.hasAttribute('data-reload')) render();
  } catch (err) {
    error(err.message);
  }
});

wireQrButtons();
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });
window.addEventListener('portal:refresh', render);
window.addEventListener('drive:changed', syncDriveSlots);
window.addEventListener('offline', () => notice('Tiada sambungan internet. Beberapa fungsi portal mungkin tidak tersedia.'));
window.addEventListener('online', () => notice('Sambungan internet dipulihkan.'));
try {
  await initDriveAuth();
  state.brand = await api('/brand');
  await refresh();
} catch (e) {
  if (e.status !== 401) notice(e.message);
}
await render();
export { rows };
