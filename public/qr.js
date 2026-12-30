import { esc, I, modal, notice } from './core.js';

let qrFactory = null;
let jszipPromise = null;

async function getQrFactory() {
  if (!qrFactory) {
    const mod = await import('/vendor/qrcode.mjs');
    qrFactory = mod.default || mod;
  }
  return qrFactory;
}

function loadJsZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  if (!jszipPromise) {
    jszipPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/vendor/jszip.min.js';
      s.onload = () => (window.JSZip ? resolve(window.JSZip) : reject(new Error('Gagal memuatkan penjana Word.')));
      s.onerror = () => reject(new Error('Gagal memuatkan penjana Word.'));
      document.head.appendChild(s);
    });
  }
  return jszipPromise;
}

function wrapLines(ctx, text, maxWidth, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let current = '';
  for (const word of words) {
    const test = current ? current + ' ' + word : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function buildQrPosterCanvas(qr, { title, subtitle, url }) {
  const w = 1000;
  const h = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Clean white card with Royal Navy & Gold framing
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#0B1F3A';
  ctx.fillRect(0, 0, w, 152);
  ctx.fillStyle = '#C9A24B';
  ctx.fillRect(0, 152, w, 10);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#DFBE6F';
  ctx.font = '700 22px Arial, sans-serif';
  ctx.fillText('PUSAT PENGURUSAN DIGITAL · BIDANG SAINS SOSIAL', w / 2, 66);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 28px Arial, sans-serif';
  ctx.fillText('SMK TAMAN RINTING 2', w / 2, 114);

  // Title & subtitle
  ctx.fillStyle = '#0B1F3A';
  ctx.font = '700 38px Arial, sans-serif';
  const titleLines = wrapLines(ctx, title || 'Kod QR Portal', 860, 2);
  let y = 232;
  for (const line of titleLines) {
    ctx.fillText(line, w / 2, y);
    y += 48;
  }

  if (subtitle) {
    ctx.fillStyle = '#4E5E78';
    ctx.font = '600 24px Arial, sans-serif';
    const subLines = wrapLines(ctx, subtitle, 860, 2);
    y += 6;
    for (const line of subLines) {
      ctx.fillText(line, w / 2, y);
      y += 34;
    }
  }

  // Crisp pixel-exact QR frame
  const count = qr.getModuleCount();
  const qrBoxSize = 540;
  const boxX = (w - qrBoxSize) / 2;
  const boxY = Math.max(365, y + 26);

  ctx.fillStyle = '#FBF6E8';
  ctx.fillRect(boxX - 24, boxY - 24, qrBoxSize + 48, qrBoxSize + 48);
  ctx.strokeStyle = '#C9A24B';
  ctx.lineWidth = 6;
  ctx.strokeRect(boxX - 24, boxY - 24, qrBoxSize + 48, qrBoxSize + 48);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(boxX - 10, boxY - 10, qrBoxSize + 20, qrBoxSize + 20);
  ctx.strokeStyle = '#0B1F3A';
  ctx.lineWidth = 4;
  ctx.strokeRect(boxX - 10, boxY - 10, qrBoxSize + 20, qrBoxSize + 20);

  const quiet = 2;
  const cell = Math.floor(qrBoxSize / (count + quiet * 2));
  const totalDraw = cell * (count + quiet * 2);
  const offsetX = boxX + Math.floor((qrBoxSize - totalDraw) / 2) + quiet * cell;
  const offsetY = boxY + Math.floor((qrBoxSize - totalDraw) / 2) + quiet * cell;

  ctx.fillStyle = '#0B1F3A';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        ctx.fillRect(offsetX + c * cell, offsetY + r * cell, cell, cell);
      }
    }
  }

  // Footer instructions & URL
  const footY = boxY + qrBoxSize + 76;
  ctx.fillStyle = '#0F1E36';
  ctx.font = '700 24px Arial, sans-serif';
  ctx.fillText('Imbas Kod QR untuk akses pantas dokumen / portal', w / 2, footY);

  ctx.fillStyle = '#4E5E78';
  ctx.font = '400 20px Arial, sans-serif';
  const cleanUrl = String(url || '');
  const urlChunks = cleanUrl.length > 74 ? [cleanUrl.slice(0, 74), cleanUrl.slice(74, 148)] : [cleanUrl];
  let uy = footY + 42;
  for (const chunk of urlChunks) {
    ctx.fillText(chunk, w / 2, uy);
    uy += 28;
  }

  // Subtle outer border
  ctx.strokeStyle = '#D6DFEC';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);
  return canvas;
}

function dataUrlToBytes(dataUrl) {
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function buildQrPdfBlob(canvas) {
  const jpegBytes = dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.94));
  const enc = new TextEncoder();
  const pageW = 595.28;
  const pageH = 841.89;
  const drawW = 515;
  const drawH = Number(((drawW * canvas.height) / canvas.width).toFixed(2));
  const drawX = Number(((pageW - drawW) / 2).toFixed(2));
  const drawY = Number(((pageH - drawH) / 2).toFixed(2));
  const contentStream = `q\n${drawW} 0 0 ${drawH} ${drawX} ${drawY} cm\n/Im0 Do\nQ\n`;
  const contentBytes = enc.encode(contentStream);

  const parts = [];
  const offsets = [0];
  let total = 0;
  const pushBytes = b => {
    parts.push(b);
    total += b.length;
  };
  const pushStr = s => pushBytes(enc.encode(s));

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  offsets.push(total);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets.push(total);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets.push(total);
  pushStr(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`);

  offsets.push(total);
  pushStr(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  offsets.push(total);
  pushStr(`5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
  pushBytes(contentBytes);
  pushStr('endstream\nendobj\n');

  const xrefPos = total;
  pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) {
    pushStr(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
  }
  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);

  return new Blob(parts, { type: 'application/pdf' });
}

function xmlEsc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  })[c]);
}

async function buildQrDocxBlob(canvas, { title, subtitle, url }) {
  const JSZip = await loadJsZip();
  const pngBytes = dataUrlToBytes(canvas.toDataURL('image/png'));
  const zip = new JSZip();

  // 5.2 in wide x proportional height in EMU (1 inch = 914400 EMU)
  const cx = 4754880;
  const cy = Math.round((cx * canvas.height) / canvas.width);

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/qr.png"/>
</Relationships>`,
  );

  zip.file('word/media/qr.png', pngBytes);

  const subPara = subtitle
    ? `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="160"/></w:pPr><w:r><w:rPr><w:color w:val="4E5E78"/><w:sz w:val="22"/></w:rPr><w:t>${xmlEsc(subtitle)}</w:t></w:r></w:p>`
    : '';

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    <w:p>
      <w:pPr><w:jc w:val="center"/><w:spacing w:after="80"/></w:pPr>
      <w:r><w:rPr><w:b/><w:color w:val="0B1F3A"/><w:sz w:val="30"/></w:rPr><w:t>${xmlEsc(title || 'Kod QR Portal')}</w:t></w:r>
    </w:p>
    ${subPara}
    <w:p>
      <w:pPr><w:jc w:val="center"/><w:spacing w:after="160"/></w:pPr>
      <w:r>
        <w:drawing>
          <wp:inline distT="0" distB="0" distL="0" distR="0">
            <wp:extent cx="${cx}" cy="${cy}"/>
            <wp:docPr id="1" name="Kod QR"/>
            <a:graphic>
              <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
                <pic:pic>
                  <pic:nvPicPr>
                    <pic:cNvPr id="0" name="qr.png"/>
                    <pic:cNvPicPr/>
                  </pic:nvPicPr>
                  <pic:blipFill>
                    <a:blip r:embed="rId1"/>
                    <a:stretch><a:fillRect/></a:stretch>
                  </pic:blipFill>
                  <pic:spPr>
                    <a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
                    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
                  </pic:spPr>
                </pic:pic>
              </a:graphicData>
            </a:graphic>
          </wp:inline>
        </w:drawing>
      </w:r>
    </w:p>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r><w:rPr><w:color w:val="1A3B6B"/><w:sz w:val="18"/></w:rPr><w:t>${xmlEsc(url)}</w:t></w:r>
    </w:p>
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/>
    </w:sectPr>
  </w:body>
</w:document>`,
  );

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function openQrModal({ title, subtitle = '', url }) {
  const targetUrl = url || location.href;
  const qrcode = await getQrFactory();
  const qr = qrcode(0, 'M');
  qr.addData(targetUrl);
  qr.make();
  const svgTag = qr.createSvgTag({ scalable: true, margin: 2 });
  const posterCanvas = buildQrPosterCanvas(qr, { title, subtitle, url: targetUrl });
  const pngDataUrl = posterCanvas.toDataURL('image/png');
  const safeFile = String(title || 'kod-qr').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kod-qr';

  modal(
    'Kod QR Dijana Automatik',
    `<div class="qr-card">
      <div class="qr-header">
        <span class="qr-brand">BIDANG SAINS SOSIAL · SMK TAMAN RINTING 2</span>
        <h3>${esc(title || 'Kod QR')}</h3>
        ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
      </div>
      <div class="qr-frame" role="img" aria-label="Kod QR untuk ${esc(title || 'dokumen')}">${svgTag}</div>
      <p class="qr-hint">Kod QR dijana secara automatik oleh sistem. Imbas dengan telefon atau muat turun dalam format PNG, PDF atau Word (DOCX) untuk cetakan.</p>
      <label class="qr-url-field">Pautan terus<input type="text" readonly value="${esc(targetUrl)}" id="qr-url-input"></label>
      <div class="actions qr-actions">
        <button type="button" class="secondary" id="qr-copy-btn">${I('copy', 15)} Salin Pautan</button>
        <a class="secondary" download="${esc(safeFile)}-qr.png" href="${pngDataUrl}">${I('download', 15)} PNG</a>
        <button type="button" class="secondary" id="qr-pdf-btn">${I('file-text', 15)} PDF</button>
        <button type="button" class="primary" id="qr-docx-btn">${I('file-text', 15)} Word (DOCX)</button>
      </div>
    </div>`,
  );

  const copyBtn = document.getElementById('qr-copy-btn');
  if (copyBtn) {
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(targetUrl);
        notice('Pautan QR berjaya disalin.');
      } catch {
        const input = document.getElementById('qr-url-input');
        input?.select();
        notice('Pilih dan salin pautan di atas.');
      }
    };
  }

  const pdfBtn = document.getElementById('qr-pdf-btn');
  if (pdfBtn) {
    pdfBtn.onclick = () => {
      const blob = buildQrPdfBlob(posterCanvas);
      triggerBlobDownload(blob, `${safeFile}-qr.pdf`);
      notice('Kod QR PDF dimuat turun.');
    };
  }

  const docxBtn = document.getElementById('qr-docx-btn');
  if (docxBtn) {
    docxBtn.onclick = async () => {
      docxBtn.disabled = true;
      try {
        const blob = await buildQrDocxBlob(posterCanvas, { title, subtitle, url: targetUrl });
        triggerBlobDownload(blob, `${safeFile}-qr.docx`);
        notice('Kod QR Word (DOCX) dimuat turun.');
      } catch (err) {
        notice(err?.message || 'Gagal menjana fail Word.');
      } finally {
        if (document.contains(docxBtn)) docxBtn.disabled = false;
      }
    };
  }
}
