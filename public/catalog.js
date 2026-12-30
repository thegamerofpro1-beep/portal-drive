export const YEARS_RANGE = ['2026', '2027', '2028', '2029', '2030'];

export const DEFAULT_SUBJECTS = [
  { id: 1, name: 'Sejarah', short: 'Sejarah', image: '/assets/aistudio/photo_1_2026-12-28_20-18-45_f751a8c8.jpg', color: '#8A5A12', subtitle: 'Warisan, tamadun & kenegaraan' },
  { id: 2, name: 'Geografi', short: 'Geografi', image: '/assets/aistudio/photo_2_2026-12-28_20-18-45_d288205a.jpg', color: '#0B5E78', subtitle: 'Bumi, peta & alam sekitar' },
  { id: 3, name: 'Pendidikan Islam', short: 'Pendidikan Islam', image: '/assets/aistudio/photo_3_2026-12-28_20-18-45_7f42294e.jpg', color: '#146B2E', subtitle: 'Akidah, ibadah, sirah & adab' },
  { id: 4, name: 'Pendidikan Moral', short: 'Pendidikan Moral', image: '/assets/aistudio/photo_4_2026-12-28_20-18-45_e64e67e6.jpg', color: '#4B1D8C', subtitle: 'Integriti, etika & keharmonian' },
  { id: 5, name: 'Pendidikan Jasmani dan Kesihatan (PJPK)', short: 'PJPK', image: '/assets/aistudio/photo_5_2026-12-28_20-18-45_1eb9391a.jpg', color: '#0E4A9E', subtitle: 'Kecergasan, sukan & kesejahteraan' },
  { id: 6, name: 'Pendidikan Seni Visual', short: 'Seni Visual', image: '/assets/aistudio/photo_6_2026-12-28_20-18-45_2c8c7344.jpg', color: '#9C146A', subtitle: 'Kreativiti, kraf & apresiasi seni' },
];

export const MEETING_ITEMS = [
  { key: 'memo', label: '1. Memo Panggilan Mesyuarat' },
  { key: 'kehadiran', label: '2. Senarai Kehadiran Mesyuarat' },
  { key: 'minit', label: '3. Minit Mesyuarat' },
  { key: 'notis', label: '4. Notis Edaran Minit Mesyuarat' },
  { key: 'maklumbalas', label: '5. Maklum Balas Minit Mesyuarat' },
];

export const PANITIA_MODULES = [
  {
    id: 1,
    key: 'panitia',
    name: 'Pengurusan Panitia',
    short: 'Pengurusan Panitia',
    description: 'Carta organisasi, maklumat guru, jadual waktu, ABM, PTPO dan surat panggilan rasmi.',
    folders: [
      { key: 'panitia_carta', label: '1. Carta Organisasi Panitia' },
      { key: 'panitia_maklumat_guru', label: '2. Maklumat Guru Mata Pelajaran' },
      { key: 'panitia_jadual', label: '3. Jadual Waktu Guru Mata Pelajaran' },
      { key: 'panitia_abm', label: '4. Anggaran Belanja Mengurus (ABM)' },
      { key: 'panitia_ptpo', label: '5. PTPO Panitia' },
      { key: 'panitia_surat', label: '6. Surat Panggilan PPD, JPN & KPM' },
    ],
  },
  {
    id: 2,
    key: 'mesyuarat',
    name: 'Pengurusan Mesyuarat Panitia',
    short: 'Mesyuarat Panitia',
    description: '4 folder mesyuarat tahunan lengkap dengan memo, kehadiran, minit, notis dan maklum balas.',
    folders: [
      { key: 'mesy_1', label: 'Mesyuarat Panitia Bil. 1', subItems: MEETING_ITEMS },
      { key: 'mesy_2', label: 'Mesyuarat Panitia Bil. 2', subItems: MEETING_ITEMS },
      { key: 'mesy_3', label: 'Mesyuarat Panitia Bil. 3', subItems: MEETING_ITEMS },
      { key: 'mesy_4', label: 'Mesyuarat Panitia Bil. 4', subItems: MEETING_ITEMS },
    ],
  },
  {
    id: 3,
    key: 'kurikulum',
    name: 'Pengurusan Kurikulum & PdPc',
    short: 'Kurikulum & PdPc',
    description: 'DSKP, Dokumen Kurikulum (DK) Tingkatan 1, RPT, RRPT dengan kod QR serta Semakan Hasil Kerja Murid.',
    folders: [
      { key: 'kur_dskp', label: '1. Dokumen Standard Kurikulum dan Pentaksiran (DSKP)', forms: ['1', '2', '3', '4', '5'], qr: true },
      { key: 'kur_2027', label: '2. Dokumen Kurikulum (DK) — Tingkatan 1', forms: ['1'], qr: true },
      { key: 'kur_rpt', label: '3. Rancangan Pengajaran Tahunan (RPT)', forms: ['1', '2', '3', '4', '5'], qr: true },
      { key: 'kur_rrpt', label: '4. Ringkasan Rancangan Pengajaran Tahunan (RRPT)', forms: ['1', '2', '3', '4', '5'], qr: true },
      {
        key: 'kur_semakan',
        label: '5. Semakan Hasil Kerja Murid',
        subItems: [
          { key: 'penggal_1', label: 'Penggal 1' },
          { key: 'penggal_2', label: 'Penggal 2' },
        ],
      },
    ],
  },
  {
    id: 4,
    key: 'program',
    name: 'Pengurusan Program & PLC',
    short: 'Program & PLC',
    description: 'Takwim, kertas kerja, laporan bergambar, laporan PLC dan One Page Report (OPR).',
    folders: [
      { key: 'prog_takwim', label: '1. Takwim Program & PLC Panitia' },
      { key: 'prog_kertas', label: '2. Kertas Kerja Program' },
      { key: 'prog_laporan', label: '3. Laporan Program Panitia Bergambar' },
      { key: 'prog_plc', label: '4. Laporan Professional Learning Community (PLC)' },
      { key: 'prog_opr', label: '5. One Page Report (OPR)' },
    ],
  },
  {
    id: 5,
    key: 'pentaksiran',
    name: 'Pengurusan Pentaksiran & Peperiksaan',
    short: 'Pentaksiran & Peperiksaan',
    description: 'Jadual penggubal, bank soalan, JSI, analisis item, PBD, dialog prestasi, headcount dan SPM.',
    folders: [
      { key: 'pent_jadual', label: '1. Jadual Penggubal Soalan' },
      { key: 'pent_bank', label: '2. Bank Soalan dan Skema Pemarkahan', forms: ['1', '2', '3', '4', '5'] },
      { key: 'pent_jsi', label: '3. Jadual Spesifikasi Item (JSI)', forms: ['1', '2', '3', '4', '5'] },
      { key: 'pent_item', label: '4. Analisis Item Soalan Peperiksaan', forms: ['1', '2', '3', '4', '5'] },
      { key: 'pent_pbd', label: '5. Analisis Pentaksiran Bilik Darjah (PBD)', forms: ['1', '2', '3', '4', '5'] },
      { key: 'pent_dialog', label: '6. Dialog Prestasi' },
      { key: 'pent_headcount', label: '7. Analisis Headcount', forms: ['1', '2', '3', '4', '5'] },
      { key: 'pent_percubaan', label: '8. Analisis Percubaan SPM' },
      { key: 'pent_spm', label: '9. Analisis SPM' },
    ],
  },
];

export const DEFAULT_CONNECT_LINKS = [
  { id: 1, group_key: 'sekolah', title: 'LINK UPP', description: 'Unit Peperiksaan & Penilaian / Headcount SMK Taman Rinting 2', url: 'https://sites.google.com/moe-dl.edu.my/hctr2/2026?pli=1&authuser=0', sort_order: 1 },
  { id: 2, group_key: 'sekolah', title: 'LINK SK@S', description: 'Standard Kualiti Pendidikan Malaysia (SK@S / SKPM)', url: 'https://sites.google.com/moe-dl.edu.my/skpmtr2', sort_order: 2 },
  { id: 3, group_key: 'sekolah', title: 'LINK REDPEN', description: 'Rekod Pengajaran dan Pembelajaran Digital', url: '', sort_order: 3 },
  { id: 4, group_key: 'portal', title: 'DELIMa', description: 'Digital Educational Learning Initiative Malaysia', url: 'https://d2.delima.edu.my', sort_order: 1 },
  { id: 5, group_key: 'portal', title: 'idMe', description: 'Sistem Pengurusan Identiti KPM', url: 'https://idme.moe.gov.my', sort_order: 2 },
  { id: 6, group_key: 'portal', title: 'e-Operasi', description: 'Sistem Pengurusan Sekolah (Modul Guru)', url: 'https://eoperasi.moe.gov.my', sort_order: 3 },
  { id: 7, group_key: 'portal', title: 'HRMIS', description: 'Sistem Maklumat Pengurusan Sumber Manusia', url: 'https://hrmis2.eghrmis.gov.my', sort_order: 4 },
  { id: 8, group_key: 'portal', title: 'PAJSK', description: 'Pentaksiran Aktiviti Jasmani, Sukan & Kokurikulum', url: 'https://pajsk.moe.gov.my', sort_order: 5 },
  { id: 9, group_key: 'portal', title: 'Portal KPM', description: 'Portal Rasmi Kementerian Pendidikan Malaysia', url: 'https://www.moe.gov.my', sort_order: 6 },
  { id: 10, group_key: 'portal', title: 'Portal JPN Johor', description: 'Jabatan Pendidikan Negeri Johor', url: 'https://jpnjohor.moe.gov.my', sort_order: 7 },
  { id: 11, group_key: 'portal', title: 'Portal PPD Pasir Gudang', description: 'Pejabat Pendidikan Daerah Pasir Gudang', url: 'https://www.moe.gov.my', sort_order: 8 },
  { id: 12, group_key: 'portal', title: 'Portal Lembaga Peperiksaan', description: 'Lembaga Peperiksaan Kementerian Pendidikan Malaysia', url: 'https://lp.moe.gov.my', sort_order: 9 },
  { id: 13, group_key: 'headcount', title: 'Headcount Keseluruhan T5 (2026)', description: 'Rekod keseluruhan Headcount Tingkatan 5 · HCTR2 2026', url: 'https://docs.google.com/spreadsheets/d/1_HE-aUnr0j9BWgNkgOOYrc6a3-_ntpHNVTQXBl9nn3w/edit?usp=sharing', sort_order: 1 },
  { id: 14, group_key: 'headcount', title: 'Headcount Keseluruhan T4 (2026)', description: 'Rekod keseluruhan Headcount Tingkatan 4 · HCTR2 2026 (DELIMa)', url: 'https://docs.google.com/spreadsheets/d/1Z7ic9CQMQJsfIAAKdkwVMX3atyEkFCaGoHZYIILvnQ8/edit?gid=199423084#gid=199423084', sort_order: 2 },
  { id: 15, group_key: 'headcount', title: 'Markah Peperiksaan T5 (2026)', description: 'Pengisian markah peperiksaan Tingkatan 5 · HCTR2 2026', url: 'https://docs.google.com/spreadsheets/d/1IzuTiH2GF5L0zL93C4hqsNBPsVdCvDsb9vwGIIJBzj0/edit?usp=sharing', sort_order: 3 },
  { id: 16, group_key: 'headcount', title: 'Markah Peperiksaan T4 (2026)', description: 'Pengisian markah peperiksaan Tingkatan 4 · HCTR2 2026', url: 'https://docs.google.com/spreadsheets/d/1tQvI7nqjKptLoNw4mvYDdT_sopLfINz1Qgl9VcqXLSU/edit?usp=sharing', sort_order: 4 },
  { id: 17, group_key: 'headcount', title: 'Markah Peperiksaan T3 (2026)', description: 'Pengisian markah peperiksaan Tingkatan 3 · HCTR2 2026', url: 'https://docs.google.com/spreadsheets/d/1mADJFW6QYYnLau9srJWwVWXvfHOXWjNZDoDJO5ow4Is/edit?usp=sharing', sort_order: 5 },
  { id: 18, group_key: 'headcount', title: 'Markah Peperiksaan T2 (2026)', description: 'Pengisian markah peperiksaan Tingkatan 2 · HCTR2 2026', url: 'https://docs.google.com/spreadsheets/d/1IAkr-Hg4iaUferYIghWlLlQeYdqacx1mS83sDISOW3A/edit?usp=sharing', sort_order: 6 },
  { id: 19, group_key: 'headcount', title: 'Markah Peperiksaan T1 (2026)', description: 'Pengisian markah peperiksaan Tingkatan 1 · HCTR2 2026', url: 'https://docs.google.com/spreadsheets/d/1cUnz7lWzDZqxuVmwxPflm9MoaS2Tk478ViLSgT2Rm-I/edit?usp=sharing', sort_order: 7 },
];

export const DEFAULT_HEADCOUNT_LINKS = [
  { subject_id: 1, year_name: '2026', form: '5', title: '2026 F5 HC 1249 Sejarah', url: 'https://docs.google.com/spreadsheets/d/1FPSS3j0RvO7QXcYNooGoSmXR9JjttqpAt17o_Hknm4M/edit?usp=sharing' },
  { subject_id: 1, year_name: '2026', form: '4', title: '2026 F4 HC Sejarah (DELIMa)', url: 'https://docs.google.com/spreadsheets/d/1cZnPcj5ZJZ8RjVdrTMoy9ReorjyV45cEF-0hdxBiY-A/edit?gid=2099359895#gid=2099359895' },
  { subject_id: 3, year_name: '2026', form: '5', title: '2026 F5 HC 1223 Pendidikan Islam', url: 'https://docs.google.com/spreadsheets/d/1vrxwnPNVXrrXO3iJhnIXByarAqQ_cg4pqUwthbMdqb4/edit?usp=sharing' },
  { subject_id: 3, year_name: '2026', form: '4', title: '2026 F4 HC Pendidikan Islam (DELIMa)', url: 'https://docs.google.com/spreadsheets/d/14A1OSsVs4IfOmGCSoW-bKYBO6U_xcdFCc6ufpkHkkRQ/edit?gid=2099359895#gid=2099359895' },
  { subject_id: 4, year_name: '2026', form: '5', title: '2026 F5 HC 1225 Pendidikan Moral', url: 'https://docs.google.com/spreadsheets/d/1GHnONzHxXpGZhpz2N3v9WhXUNjdX-Yx4w96uMrzsTD4/edit?usp=sharing' },
  { subject_id: 4, year_name: '2026', form: '4', title: '2026 F4 HC Pendidikan Moral (DELIMa)', url: 'https://docs.google.com/spreadsheets/d/1LBRD6Qb-MnblK1VP274gKpEtNCBRgCR5Sxdu-pW56Ag/edit?gid=2099359895#gid=2099359895' },
  { subject_id: 6, year_name: '2026', form: '5', title: '2026 F5 HC 2611 Pendidikan Seni Visual', url: 'https://docs.google.com/spreadsheets/d/1lRiS3HoP4pma-iFaVezFAb8zYzmDfm5asnoPK1sys80/edit?usp=sharing' },
  { subject_id: 6, year_name: '2026', form: '4', title: '2026 F4 HC Pendidikan Seni Visual (DELIMa)', url: 'https://docs.google.com/spreadsheets/d/1yLhBoqFvpENDlCPi8ovPiyl4r0AfD0iX0FNiSKy2FCM/edit?gid=2099359895#gid=2099359895' },
];

export const HEADCOUNT_GUIDES = {
  '5': 'Tingkatan 5 (SPM): HC MP — Isi pencapaian SPM tahun terbaik · GPMP — Isi analisa keputusan SPM lepas & kemas kini graf.',
  '4': 'Tingkatan 4 (SPM): HC MP — Isi pencapaian SPM tahun terbaik · GPMP — Isi analisa keputusan SPM lepas & kemas kini graf.',
  '3': 'Tingkatan 3 (UASA): HC MP — Isi pencapaian tahun terbaik bagi UASA Tingkatan 3.',
  '2': 'Tingkatan 2 (UASA): HC MP — Isi pencapaian tahun terbaik bagi UASA Tingkatan 2.',
  '1': 'Tingkatan 1 (UASA): HC MP — Isi pencapaian tahun terbaik bagi UASA Tingkatan 1.',
  all: 'Panduan HCTR2: Tingkatan 4–5 isi HC MP (SPM tahun terbaik) & GPMP (analisa SPM + graf); Tingkatan 1–3 isi HC MP (tahun terbaik UASA).',
};

export function panitiaVisual(subject) {
  const name = String(subject?.name || '').toLowerCase();
  if (name.includes('sejarah')) return DEFAULT_SUBJECTS[0];
  if (name.includes('geografi')) return DEFAULT_SUBJECTS[1];
  if (name.includes('islam')) return DEFAULT_SUBJECTS[2];
  if (name.includes('moral')) return DEFAULT_SUBJECTS[3];
  if (name.includes('jasmani') || name.includes('pjpk')) return DEFAULT_SUBJECTS[4];
  if (name.includes('seni') || name.includes('psv')) return DEFAULT_SUBJECTS[5];
  const idx = Math.abs((Number(subject?.id) || 1) - 1) % DEFAULT_SUBJECTS.length;
  return DEFAULT_SUBJECTS[idx];
}

export function getModuleByKey(key) {
  return PANITIA_MODULES.find(m => m.key === key) || PANITIA_MODULES[0];
}

export function getModuleById(id) {
  return PANITIA_MODULES.find(m => String(m.id) === String(id)) || null;
}

export function getModuleByCategory(categories, moduleKey) {
  const mod = getModuleByKey(moduleKey);
  if (!categories?.length) return mod.id;
  const byName = categories.find(c => c.name.toLowerCase().includes(mod.short.toLowerCase()) || c.name.toLowerCase() === mod.name.toLowerCase());
  if (byName) return byName.id;
  const byId = categories.find(c => Number(c.id) === mod.id);
  return byId ? byId.id : categories[0].id;
}

export function findFolderInfo(topicValue) {
  const raw = String(topicValue || '').trim();
  if (!raw) return null;
  const [folderKey, subKey] = raw.split('::');
  for (const mod of PANITIA_MODULES) {
    for (const folder of mod.folders) {
      if (folder.key === folderKey) {
        const sub = subKey && folder.subItems ? folder.subItems.find(s => s.key === subKey) : null;
        return { module: mod, folder, sub };
      }
    }
  }
  return null;
}

export function formatFolderLabel(topicValue, formValue) {
  const info = findFolderInfo(topicValue);
  if (!info) {
    const parts = [];
    if (topicValue) parts.push(topicValue);
    if (formValue) parts.push('Tingkatan ' + formValue);
    return parts.join(' · ');
  }
  const cleanLabel = info.folder.label.replace(/^\d+\.\s*/, '');
  const parts = [cleanLabel];
  if (info.sub) parts.push(info.sub.label.replace(/^\d+\.\s*/, ''));
  if (formValue) parts.push('Tingkatan ' + formValue);
  return parts.join(' › ');
}

export function allFolderOptionsForModule(moduleKey) {
  const mod = getModuleByKey(moduleKey);
  const list = [];
  for (const folder of mod.folders) {
    if (folder.subItems) {
      for (const sub of folder.subItems) {
        list.push({
          id: `${folder.key}::${sub.key}`,
          name: `${folder.label} › ${sub.label}`,
          folderKey: folder.key,
          subKey: sub.key,
          forms: folder.forms || null,
          qr: !!folder.qr,
        });
      }
    } else {
      list.push({
        id: folder.key,
        name: folder.label,
        folderKey: folder.key,
        subKey: null,
        forms: folder.forms || null,
        qr: !!folder.qr,
      });
    }
  }
  return list;
}

export function countModuleExpectedSlots(mod) {
  let count = 0;
  for (const f of mod.folders) {
    count += f.subItems ? f.subItems.length : 1;
  }
  return count;
}

export function computeFolderSlotKey(file) {
  const raw = String(file.topic || '').trim();
  const info = findFolderInfo(raw);
  if (!info) return null;
  return info.sub ? `${info.folder.key}::${info.sub.key}` : info.folder.key;
}
