import {$,esc,I,state,isAdmin,size,date,query,link,opts,roles,levels,field,select,modal,closeModal,confirmAction,notice,error,api,send,refresh,bindForm,button,heading} from './core.js';
import {PANITIA_MODULES,allFolderOptionsForModule} from './catalog.js';
import {driveAuthHeaders,driveStorageCardHtml} from './drive-auth.js';
import {render,rows,pagination} from './app.js';
const tabs={accounts:'Pengurusan Akaun',library:'Susunan perpustakaan',settings:'Tetapan portal',trash:'Tong sampah',audit:'Log tindakan'};
async function saved(msg){await refresh();closeModal();await render();notice(msg);}
function moduleKeyForCategory(catId){
  const cat=(state.data?.categories||[]).find(c=>String(c.id)===String(catId));
  if(cat){
    const name=cat.name.toLowerCase();
    const byName=PANITIA_MODULES.find(m=>name.includes(m.short.toLowerCase())||name===m.name.toLowerCase());
    if(byName)return byName.key;
  }
  const byId=PANITIA_MODULES.find(m=>String(m.id)===String(catId));
  return byId?byId.key:PANITIA_MODULES[0].key;
}
function folderOptionsHtml(catId,currentTopic){
  const modKey=moduleKeyForCategory(catId);
  const options=allFolderOptionsForModule(modKey);
  const hasCurrent=Boolean(currentTopic)&&options.some(o=>o.id===currentTopic);
  const legacy=currentTopic&&!hasCurrent?`<option value="${esc(currentTopic)}" selected>Rekod sedia ada: ${esc(currentTopic)}</option>`:'';
  return `<option value="">— Umum dalam modul ini —</option>${legacy}${options.map(o=>`<option value="${esc(o.id)}" ${o.id===currentTopic?'selected':''}>${esc(o.name)}</option>`).join('')}`;
}
export async function adminPage(ticket){let tab=query().get('tab')||'accounts';if(!Object.hasOwn(tabs,tab))tab='accounts';const d=state.data;
 let html='';
 if(tab==='accounts'){
   const q=query().get('q')||'',roleFilter=query().get('role')||'';
   const allUsers=await api('/admin/users?q='+encodeURIComponent(q));
   const visibleUsers=roleFilter&&roles.includes(roleFilter)?allUsers.filter(u=>u.role===roleFilter):allUsers;
   const roleBar=`<div class="filter-strip" role="group" aria-label="Tapis mengikut peranan">
     <a class="seg-btn ${!roleFilter?'active':''}" href="${link('admin',{tab,q})}">Semua <span class="num">(${allUsers.length})</span></a>
     ${roles.map(r=>{const cnt=allUsers.filter(u=>u.role===r).length;return `<a class="seg-btn ${roleFilter===r?'active':''}" href="${link('admin',{tab,q,role:r})}">${esc(r)} <span class="num">(${cnt})</span></a>`;}).join('')}
   </div>`;
   html=`<div class="toolbar"><form class="search" id="account-search">${I('search',18)}<input name="q" aria-label="Cari pengguna" value="${esc(q)}" placeholder="Cari pengguna…"><button>Cari</button></form><button class="primary" data-new-account>${I('plus',16)} Cipta akaun</button></div>${roleBar}<p class="role-summary"><strong>Ringkasan akses:</strong> Pentadbir (urus akaun, tetapan, tong sampah &amp; bahan) · GKMP (muat naik, semakan GKMP &amp; pautan) · Guru (akses semua panitia, muat naik, muat turun &amp; padam bahan) · Murid (baca, pratonton &amp; muat turun).</p><div class="list">${visibleUsers.map(u=>`<div class="item"><div><b>${esc(u.name)}</b><small>${esc(u.username)} · ${esc(u.role)} · ${u.active?'Aktif':'Tidak aktif'}${u.reset_requested?' · Memohon pemulihan':''}</small></div><button class="secondary" data-account="${esc(u.id)}">Urus</button></div>`).join('')||'<p>Tiada pengguna ditemui.</p>'}</div>`;
 }
 if(tab==='audit'){const page=Math.max(1,Number(query().get('page'))||1),list=await api('/admin/audit?page='+page);html=`<div class="list">${list.map(x=>`<div class="item"><div><b>${esc(x.action)}</b><small>${esc(x.detail)} · ${esc(x.actor)}</small></div><small>${date(x.created)}</small></div>`).join('')||'<p>Tiada tindakan direkodkan.</p>'}</div><div class="pager">${page>1?`<a href="#admin?tab=audit&page=${page-1}">← Sebelumnya</a>`:''}${list.length===50?`<a href="#admin?tab=audit&page=${page+1}">Seterusnya →</a>`:''}</div>`;}
 if(tab==='trash'){const r=await api('/files?trash=1&page='+(Number(query().get('page'))||1));html=rows(r.files,true)+pagination(r,{tab},'admin');}
 if(tab==='library'){html=Object.entries({subjects:'Mata pelajaran',years:'Tahun bahan',categories:'Jenis bahan'}).map(([key,label])=>`<section class="panel"><div class="sectionhead"><h3>${label}</h3><span class="sectionline"></span><button class="secondary" data-tax="${key}:">Tambah</button></div>${d[key].map(x=>`<div class="item"><span>${esc(x.name)}</span><button class="textbtn" data-tax="${key}:${x.id}">Sunting</button></div>`).join('')}</section>`).join('');}
 if(tab==='settings'){
   const stats=await api('/admin/storage-stats').catch(()=>null);
   if(ticket!==state.version)return;
   const isUnlimited=Number(d.quota)===0;
   const customGb=isUnlimited?50:Math.max(1,Math.min(1000,Math.round(Number(d.quota)/1e9)));
   const quotaSummary=isUnlimited
     ? `${size(d.used)} digunakan · Mod tanpa had (mengikut kapasiti Google Drive / DELIMa)`
     : `${size(d.used)} digunakan · ${size(Math.max(0,d.quota-d.used))} berbaki daripada ${size(d.quota)}`;
   const subjMap=new Map((stats?.bySubject||[]).map(x=>[Number(x.id),x]));
   const yearMap=new Map((stats?.byYear||[]).map(x=>[Number(x.id),x]));
   const subjRows=(d.subjects||[]).map(s=>{
     const row=subjMap.get(Number(s.id))||{files:0,links:0,bytes:0};
     return `<tr><td>${esc(s.name)}</td><td class="num">${row.files}</td><td class="num">${row.links}</td><td class="num">${size(row.bytes)}</td></tr>`;
   }).join('');
   const yearRows=(d.years||[]).map(y=>{
     const row=yearMap.get(Number(y.id))||{files:0,links:0,bytes:0};
     return `<tr><td class="num">${esc(y.name)}</td><td class="num">${row.files}</td><td class="num">${row.links}</td><td class="num">${size(row.bytes)}</td></tr>`;
   }).join('');
   const breakdownHtml=stats?`<section class="panel">
     <h3>Pecahan Storan Mengikut Panitia &amp; Tahun</h3>
     <p class="stats-summary num"><strong>${size(stats.activeBytes)}</strong> aktif · ${stats.activeFiles} fail dimuat naik · ${stats.activeLinks} pautan DELIMa (0 B) · Tong sampah: ${size(stats.trashBytes)} (${stats.trashCount} item)${stats.trashCount?' · <a href="#admin?tab=trash">Buka Tong Sampah</a>':''}</p>
     <div class="breakdown-grid">
       <div class="table-scroll">
         <table class="stats-table">
           <thead><tr><th>Panitia</th><th class="num">Fail</th><th class="num">Pautan (0 B)</th><th class="num">Saiz</th></tr></thead>
           <tbody>${subjRows}</tbody>
         </table>
       </div>
       <div class="table-scroll">
         <table class="stats-table">
           <thead><tr><th>Tahun</th><th class="num">Fail</th><th class="num">Pautan (0 B)</th><th class="num">Saiz</th></tr></thead>
           <tbody>${yearRows}</tbody>
         </table>
       </div>
     </div>
   </section>`:'';
   const healthUrl=location.origin+'/api/health';
   const keepAliveHtml=`<section class="panel">
     <h3>Kelestarian 2+ Tahun (Supabase Free Tier Keep-Alive)</h3>
     <p>Pelan percuma Supabase menjeda pangkalan data secara automatik selepas <strong>7 hari berturut-turut</strong> tanpa aktiviti (contohnya semasa cuti sekolah panjang). Tetapkan satu ping percuma setiap 3 hari ke URL di bawah supaya portal kekal aktif sepanjang tahun pada kos RM 0.</p>
     <div class="copy-row">
       <label>URL Semakan Kesihatan Portal<input id="health-url-input" readonly value="${esc(healthUrl)}"></label>
       <button type="button" class="secondary" data-copy-health>${I('copy',15)} Salin URL</button>
     </div>
     <ol class="keepalive-steps">
       <li>Daftar akaun percuma di <strong>cron-job.org</strong> atau <strong>UptimeRobot</strong> menggunakan e-mel pentadbir sekolah.</li>
       <li>Cipta tugasan baharu dengan kaedah <strong>HTTP GET</strong> ke URL semakan kesihatan di atas.</li>
       <li>Tetapkan jadual kepada <strong>setiap 3 hari</strong> (atau setiap 24 jam) dan aktifkan. Sistem akan kekal bersedia untuk jangka panjang (2026 dan seterusnya).</li>
     </ol>
   </section>`;
   html=`<section class="panel"><h3>Storan Google Drive</h3><div data-drive-slot>${driveStorageCardHtml()}</div></section>
     <div class="admingrid">
       <section class="panel">
         <h3>Had storan</h3>
         <p class="num">${quotaSummary}</p>
         <form class="stack" id="limits">
           <label>Had setiap fail (MB, 1–25)<input name="max_mb" type="number" min="1" max="25" step="1" value="${esc(d.max_mb)}" required></label>
           ${select('Mod kuota portal','quota_mode',[{id:'unlimited',name:'Tiada had (Ikut kapasiti Google Drive)'},{id:'custom',name:'Had tersuai (GB, 1–1 000 GB)'}],isUnlimited?'unlimited':'custom')}
           <label id="custom-quota-wrap" ${isUnlimited?'hidden':''}>Had kuota keseluruhan (GB, 1–1 000)<input name="quota_gb" type="number" min="1" max="1000" step="1" value="${esc(customGb)}" ${isUnlimited?'disabled':'required'}></label>
           ${button('Simpan tetapan','check')}
         </form>
       </section>
       <section class="panel">
         <h3>Identiti sekolah</h3>
         <form id="logos" class="stack">
           ${select('Logo','type',[{id:'school_logo',name:'Logo Sekolah'},{id:'ts_logo',name:'Logo Bidang Sains Sosial'}])}
           <label>Pilih imej PNG atau JPEG (maksimum 200 KB)<input type="file" name="file" accept="image/png,image/jpeg" required></label>
           <div class="logo-actions">${button('Simpan logo','check')}<button type="button" class="secondary" id="reset-logo-btn">Tetapkan Semula Logo Asal</button></div>
         </form>
       </section>
     </div>
     ${breakdownHtml}
     ${keepAliveHtml}
     <section class="panel">
       <h3>Eksport dan sandaran</h3>
       <p>Simpan metadata lengkap (termasuk semua pautan DELIMa, semakan GKMP, pautan STaR2 Connect &amp; Headcount) bersama semua fail dokumen ke folder pilihan pada komputer. Gunakan Chrome atau Edge. Untuk pelayar lain, gunakan skrip sandaran dalam panduan.</p>
       <button class="secondary" data-backup>${I('download',17)} Eksport koleksi</button>
       <p id="backup-status" role="status"></p>
     </section>`;
 }
 if(ticket!==state.version)return;
 $('#main').innerHTML=`<div class="wrap content">${heading('Pentadbiran')}<nav class="tabs">${Object.entries(tabs).map(([k,t])=>`<a href="#admin?tab=${k}" class="${k===tab?'selected':''}">${esc(t)}</a>`).join('')}</nav><div class="sectionhead"><h2>${tabs[tab]}</h2></div>${html}</div>`;
 if(tab==='accounts')bindForm('#account-search',b=>{location.hash=link('admin',{tab,q:b.q,role:query().get('role')||''});});
 if(tab==='settings'){
   const modeSel=$('#limits [name="quota_mode"]');
   const customWrap=$('#custom-quota-wrap');
   const customInput=$('#limits [name="quota_gb"]');
   if(modeSel&&customWrap&&customInput){
     modeSel.onchange=()=>{
       const unlim=modeSel.value==='unlimited';
       customWrap.hidden=unlim;
       customInput.disabled=unlim;
       customInput.required=!unlim;
     };
   }
   bindForm('#limits',async b=>{
     const quota=b.quota_mode==='unlimited'?0:Math.round(Number(b.quota_gb)*1e9);
     await send('/admin/settings',{max_mb:Number(b.max_mb),quota});
     await saved('Tetapan storan disimpan.');
   });
   bindForm('#logos',async(b,f)=>{await api('/admin/logo',{method:'POST',body:new FormData(f)});state.brand=await api('/brand');await saved('Logo dikemas kini.');});
   const resetBtn=$('#reset-logo-btn');
   if(resetBtn)resetBtn.onclick=async()=>{
     const typeEl=$('#logos [name="type"]');
     const logoKey=typeEl?.value||'school_logo';
     const label=logoKey==='ts_logo'?'Logo Bidang Sains Sosial':'Logo Sekolah';
     const ok=await confirmAction({title:'Tetapkan semula logo asal?',message:`${label} akan dikembalikan kepada logo rasmi asal SMK Taman Rinting 2.`,confirmText:'Tetapkan semula'});
     if(!ok)return;
     try{
       await api('/admin/logo?type='+encodeURIComponent(logoKey),{method:'DELETE'});
       state.brand=await api('/brand');
       await saved(`${label} dikembalikan kepada logo asal.`);
     }catch(e){error(e.message);}
   };
 }
}
function accountForm(u){const existing=!!u;modal(existing?'Urus akaun':'Cipta akaun',`<form id="account" class="stack">${existing?`<p><b>${esc(u.name)}</b> · ${esc(u.username)}</p>`:field('Nama penuh','name')+field('ID pengguna / E-mel (MOE @moe-dl.edu.my, Gmail atau ID ringkas)','username')+field('Kata laluan awal (minimum 8 aksara)','password','','password')}${select('Peranan','role',roles.map(id=>({id,name:id})),u?.role||'Guru')}${existing?`<label class="check"><input type="checkbox" name="active" ${u.active?'checked':''}> Akaun aktif</label>`:`<small class="muted-note">E-mel MOE (@moe-dl.edu.my) boleh didaftarkan sebagai <strong>Pentadbir</strong> dan e-mel biasa (@gmail.com) sebagai <strong>GKMP</strong> (Ketua Panitia) atau <strong>Guru</strong>.</small>`}${button(existing?'Simpan perubahan':'Cipta akaun','check')}</form>${existing?`<hr><button class="secondary" data-recover="${esc(u.id)}">Jana kod pemulihan</button>`:''}`);bindForm('#account',async b=>{await send('/admin/users'+(existing?'/'+u.id:''),{...b,active:!!b.active});await saved('Akaun dikemas kini.');});}
function taxonomy(value){const [key,id]=value.split(':'),item=state.data[key].find(x=>x.id==id);modal(id?'Sunting pilihan':'Tambah pilihan',`<form id="tax" class="stack">${field('Nama','name',item?.name||'')}${button('Simpan','check')}</form>${id?'<hr><button class="danger" id="remove-tax">Padam pilihan</button>':''}`);const path='/admin/taxonomy/'+key+(id?'/'+id:'');bindForm('#tax',async b=>{await send(path,b);await saved('Perpustakaan dikemas kini.');});if(id)$('#remove-tax').onclick=async()=>{const ok=await confirmAction({title:'Padam pilihan?',message:`Pilihan "${item?.name||''}" akan dipadam daripada perpustakaan.`,confirmText:'Padam pilihan',danger:true});if(!ok)return;try{await api(path,{method:'DELETE'});await saved('Pilihan dipadam.');}catch(e){error(e.message);}};}
export async function editFile(id){
  const f=await api('/files/'+id),d=state.data,isLink=f.ext==='link';
  const replaceBlock=isLink?'':`<hr><form id="replace" class="stack"><label>Ganti fail di Google Drive (Word, PDF, PPTX, XLSX, PNG, JPEG · maksimum ${d.max_mb} MB)<input name="file" type="file" accept=".pdf,.docx,.pptx,.xlsx,.png,.jpg,.jpeg" required></label><button class="secondary">Ganti fail</button></form>`;
  modal('Urus bahan',`<form id="editfile" class="stack">${field('Tajuk','title',f.title)}${isLink?field('URL Pautan Canva / Laman Web / Google Drive / DELIMa','external_url',f.external_url||'','url'):''}<div class="formgrid">${select('Panitia','subject',d.subjects,f.subject)}${select('Tahun bahan','year',d.years,f.year)}${select('Modul Pengurusan','category',d.categories,f.category)}${select('Tingkatan','form',levels,f.form,'Semua tingkatan')}</div><label>Folder Pengurusan<select name="topic" id="edit-topic-select">${folderOptionsHtml(f.category,f.topic)}</select></label><label>Penerangan<textarea name="description">${esc(f.description)}</textarea></label>${button('Simpan butiran','check')}</form>${replaceBlock}<hr><button class="danger" data-delete="${esc(id)}" data-title="${esc(f.title)}">Alih ke tong sampah</button>${f.deleted&&isAdmin()?` <button class="danger" data-purge="${esc(id)}" data-title="${esc(f.title)}" data-filename="${esc(f.filename)}" data-is-link="${isLink?'1':'0'}">Padam kekal</button>`:''}`,true);
  const catSel=$('#editfile [name="category"]'),topicSel=$('#edit-topic-select');
  if(catSel&&topicSel){
    catSel.onchange=()=>{topicSel.innerHTML=folderOptionsHtml(catSel.value,'');};
  }
  bindForm('#editfile',async b=>{await send('/files/'+id,b,'PATCH');await saved('Butiran bahan disimpan.');});
  if(!isLink){
    bindForm('#replace',async(b,form)=>{const nextFile=form.querySelector('input[type=file]')?.files?.[0];const ok=await confirmAction({title:'Ganti fail di Google Drive?',message:`Fail baharu "${nextFile?.name||'dokumen'}" akan menggantikan fail sedia ada "${f.filename}" di Google Drive. Fail lama akan dipadam daripada Google Drive.`,confirmText:'Ganti fail',danger:true});if(!ok)return;await api('/files/'+id+'/replace',{method:'POST',body:new FormData(form)});await saved('Fail digantikan di Google Drive.');});
  }
}
async function backup(t){
 const status=$('#backup-status');if(!window.showDirectoryPicker){status.textContent='Gunakan skrip scripts/sandaran.py dalam panduan.';return;}
 const dest=await window.showDirectoryPicker({mode:'readwrite'});t.disabled=true;
 try{const dir=await dest.getDirectoryHandle('sandaran-'+crypto.randomUUID(),{create:true}),data=await api('/admin/export');
 const binaryFiles=data.files.filter(f=>f.ext!=='link');
 const linkCount=data.files.length-binaryFiles.length;
 for(const [idx,f] of binaryFiles.entries()){status.textContent='Menyimpan fail '+(idx+1)+' / '+binaryFiles.length;
 const r=await fetch('/api/files/'+f.id+'/download?object='+encodeURIComponent(f.object),{cache:'no-store',headers:driveAuthHeaders()});if(!r.ok)throw Error('Gagal menyimpan '+f.title);
 const handle=await dir.getFileHandle(f.object,{create:true});await r.body.pipeTo(await handle.createWritable());}
 const stream=await (await dir.getFileHandle('metadata.json',{create:true})).createWritable();await stream.write(JSON.stringify(data,null,2));await stream.close();status.textContent=`Sandaran selesai · ${binaryFiles.length} fail + ${linkCount} pautan DELIMa.`;}finally{t.disabled=false;}
}
document.addEventListener('click',async e=>{const t=e.target.closest('button');if(!t)return;try{
 if(t.hasAttribute('data-new-account'))accountForm();if(t.dataset.account)accountForm((await api('/admin/users')).find(u=>u.id===t.dataset.account));
 if(t.dataset.recover){
   const r=await send('/admin/users/'+t.dataset.recover+'/reset',{});
   modal('Kod pemulihan',`<p>Sahkan identiti pengguna dan serahkan kod ini secara peribadi. Kod sah selama 30 minit dan boleh digunakan sekali.</p><div class="copy-row"><label>Kod pemulihan<input id="recover-code-input" readonly value="${esc(r.code)}"></label><button type="button" class="secondary" data-copy-code>${I('copy',15)} Salin Kod</button></div>`);
 }
 if(t.hasAttribute('data-copy-code')){
   const input=$('#recover-code-input');
   const value=input?.value||'';
   if(value){
     try{await navigator.clipboard.writeText(value);notice('Kod pemulihan disalin ke papan keratan.');}
     catch{input.select();document.execCommand?.('copy');notice('Kod pemulihan dipilih untuk disalin.');}
   }
 }
 if(t.hasAttribute('data-copy-health')){
   const input=$('#health-url-input');
   const value=input?.value||'';
   if(value){
     try{await navigator.clipboard.writeText(value);notice('URL semakan kesihatan disalin ke papan keratan.');}
     catch{input.select();document.execCommand?.('copy');notice('URL semakan kesihatan dipilih untuk disalin.');}
   }
 }
 if(t.dataset.tax)taxonomy(t.dataset.tax);
 if(t.dataset.delete){
   const ok=await confirmAction({title:'Alih bahan ke tong sampah?',message:`Bahan "${t.dataset.title||'ini'}" akan dialihkan ke tong sampah portal.`,confirmText:'Alih ke tong sampah',danger:true});
   if(ok){await api('/files/'+t.dataset.delete,{method:'DELETE'});await saved('Bahan dialihkan ke tong sampah.');}
 }
 if(t.dataset.restore){await send('/files/'+t.dataset.restore+'/restore',{});await saved('Bahan dipulihkan.');}
 if(t.dataset.purge){
   const isLink=t.dataset.isLink==='1';
   const label=t.dataset.filename?`${t.dataset.title} (${t.dataset.filename})`:(t.dataset.title||'bahan ini');
   const ok=await confirmAction({
     title:isLink?'Padam rekod pautan secara kekal?':'Padam kekal dari Google Drive?',
     message:isLink
       ? `Rekod pautan "${label}" akan dipadam secara kekal daripada portal. Fail asal pada Google Drive / DELIMa anda tidak akan terjejas.`
       : `Fail "${label}" akan dipadam secara kekal daripada pangkalan data dan Google Drive anda. Tindakan ini tidak dapat dibatalkan.`,
     confirmText:'Padam kekal',
     danger:true,
   });
   if(ok){await api('/files/'+t.dataset.purge+'/purge',{method:'DELETE'});await saved(isLink?'Rekod pautan dipadam kekal daripada portal.':'Bahan dipadam kekal daripada Google Drive.');}
 }
 if(t.hasAttribute('data-backup'))await backup(t);
 }catch(e){if(e.name!=='AbortError')error(e.message);}});
