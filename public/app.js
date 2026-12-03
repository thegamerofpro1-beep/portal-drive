import {$,esc,I,state,canUpload,isAdmin,size,date,model,query,link,opts,levels,field,select,notice,closeModal,modal,error,api,send,refresh,values,bindForm,button,heading,mark,subjectCards} from './core.js';
import {initDriveAuth,signInGoogleDrive,signOutGoogleDrive,driveStorageCardHtml,driveAuthHeaders,clearDriveToken} from './drive-auth.js';
import {uploadPage} from './upload.js';
import {adminPage,editFile} from './manage.js';
import {mountResourceViewer} from './viewer.js';
const main=$('#main');
const defaultSubjects=['Sejarah','Pendidikan Moral','Pendidikan Islam','Geografi'].map((name,i)=>({id:i+1,name}));
function syncDriveSlots(){
 document.querySelectorAll('[data-drive-slot]').forEach(slot=>{
   slot.innerHTML=driveStorageCardHtml(slot.dataset.driveSlot==='compact');
 });
}
async function downloadResource(href,filename){
 const res=await fetch(href,{cache:'no-store',headers:driveAuthHeaders()});
 if(!res.ok){
   const err=await res.json().catch(()=>({}));
   if(err.driveAuthRequired){
     clearDriveToken();
     modal('Sambungkan Google Drive',`<p>${esc(err.error||'Sila sambungkan akaun Google Drive anda untuk memuat turun fail ini.')}</p><div data-drive-slot="compact">${driveStorageCardHtml(true)}</div>`);
     return;
   }
   throw new Error(err.error||`Muat turun gagal (HTTP ${res.status}).`);
 }
 const blob=await res.blob();
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');
 a.href=url;
 a.download=filename||'dokumen';
 document.body.appendChild(a);
 a.click();
 a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function header() {
 const user=state.data?.user;
 const route=location.hash.slice(1).split('?')[0]||(user?'home':'');
 const links=user?[['home','Papan Pemuka'],['library','Perpustakaan'],...(isAdmin()?[['admin','Pentadbiran']]:[])]:[['','Utama'],['subjects','Koleksi']];
 const tsLogo=`<img class="tsimg" src="${esc(state.brand.ts_logo||'/assets/aistudio/ts25-logo-png_10d0cae6.png')}" alt="Logo TS25">`;
 $('#header').innerHTML=`<div class="wrap mast">
   <div class="identity"><a class="brand" href="${user?'#home':'#'}">${mark()}<span><b>SMK Taman Rinting 2</b><small>Pusat Sumber Digital</small></span></a><span class="partner">${tsLogo}</span></div>
   <nav aria-label="Menu utama">${links.map(([k,t])=>`<a href="#${k}" ${route===k?'aria-current="page"':''}>${t}</a>`).join('')}<button class="navhelp" data-help>Bantuan</button></nav>
   ${user?`<button class="accountbutton" data-profile aria-label="Profil pengguna"><span class="avatar">${esc(user.name.slice(0,1))}</span><span>${esc(user.name)}</span>${I('chevron-down',14)}</button>`:`<button class="primary mastlogin" data-login>${I('user',15)} Log Masuk</button>`}
 </div>`;
}
function openLogin(subject) {
 const dest=subject?link('library',{subject:subject.id}):'#home';
 modal('Log masuk',`<p class="loginintro">${subject?'Log masuk untuk membuka koleksi '+esc(subject.name)+'.':'Gunakan akaun SMK Taman Rinting 2 anda.'}</p>
   <form id="login" class="stack">
    <label>ID pengguna<div class="inputicon">${I('user',17)}<input name="username" autocomplete="username" placeholder="Masukkan ID pengguna" required maxlength="80" autofocus></div></label>
    <label>Kata laluan<div class="inputicon">${I('lock-keyhole',17)}<input name="password" type="password" autocomplete="current-password" placeholder="Masukkan kata laluan" required maxlength="200"><button type="button" class="eye" aria-label="Tunjukkan kata laluan" data-eye>${I('eye',17)}</button></div></label>
    <div class="remember"><label><input type="checkbox" name="remember"> Ingat saya</label><button type="button" class="textbtn" data-forgot>Lupa kata laluan?</button></div>
    ${button('Log Masuk')}
   </form>`);
 $('#modal').classList.add('sign-in');
 $('#login [name=username]').focus();
 bindForm('#login',async b=>{
   await send('/login',{...b,remember:!!b.remember});
   await refresh();
   closeModal();
   main.innerHTML=`<div class="loading">${mark()}<h2>SMK Taman Rinting 2</h2><p>Memuatkan papan pemuka…</p></div>`;
   await new Promise(r=>setTimeout(r,320));
   if(location.hash===dest)await render();else location.hash=dest;
 });
}
function login() {
 const subjects=state.brand.subjects||defaultSubjects;
 main.innerHTML=`<div class="wrap landing">
   <section class="welcome">
    <div class="welcome-copy"><h1>Pusat Sumber<br> Digital<br><em>Sains Sosial</em></h1>
      <p>Terokai bahan pengajaran dan pembelajaran bidang Sains Sosial untuk warga SMK Taman Rinting 2.</p>
      <div class="welcome-actions"><button class="primary" data-login>Log Masuk ${I('arrow-right',18)}</button><a href="#subjects">Teroka koleksi ${I('chevron-down',16)}</a></div>
    </div>
    <div class="print"><img src="/atlas.webp" alt="Ilustrasi buku terbuka dengan peta, sungai dan bangunan warisan Malaysia." width="1440" height="960" fetchpriority="high"></div>
   </section>
   <section id="subjects" class="collection"><div class="sectionhead"><h2>Koleksi mata pelajaran</h2><span class="sectionline"></span><span class="count">${subjects.length} mata pelajaran</span></div>${subjectCards(subjects,true)}</section>
 </div>`;
 if(location.hash==='#subjects')$('#subjects').scrollIntoView();
 const selected=location.hash.match(/^#subject-(\d+)$/);
 if(selected)openLogin(subjects.find(s=>s.id==selected[1]));
}
function forgot(reset=false){modal(reset?'Tetapkan kata laluan baharu':'Lupa kata laluan',reset?`<form id="recovery" class="stack"><p>Masukkan kod yang diberikan oleh pentadbir sekolah.</p>${field('Kod pemulihan','code')}${field('Kata laluan baharu (minimum 12 aksara)','password','','password')}${button('Simpan kata laluan','check')}</form>`:`<form id="recovery" class="stack"><p>Masukkan ID pengguna anda. Pentadbir sekolah akan menyemak permintaan dan menyerahkan kod pemulihan selepas pengesahan identiti.</p>${field('ID pengguna','username')}${button('Hantar permintaan')}<button type="button" class="textbtn" data-reset>Saya sudah mempunyai kod</button></form>`);bindForm('#recovery',async b=>{await send(reset?'/reset':'/forgot',b);modal(reset?'Kata laluan dikemas kini':'Permintaan diterima',reset?'<p>Log masuk menggunakan kata laluan baharu anda.</p>':'<p>Jika akaun wujud, permintaan tersedia untuk semakan pentadbir. Hubungi pentadbir sekolah bagi mendapatkan kod.</p><button class="secondary" data-reset>Masukkan kod pemulihan</button>');});}
function profile(){const u=state.data.user;modal('Profil saya',`<form id="profile" class="stack"><p>${esc(u.username)} · ${esc(u.role)}</p>${field('Nama paparan','name',u.name)}${field('Kata laluan semasa (untuk menukar kata laluan)','old','','password',false)}${field('Kata laluan baharu (minimum 12 aksara)','password','','password',false)}${button('Simpan profil','check')}</form><hr><div data-drive-slot="compact">${driveStorageCardHtml(true)}</div><hr><button class="secondary" data-logout>${I('log-out',16)} Log keluar</button>`);bindForm('#profile',async b=>{await send('/profile',b);await refresh();closeModal();await render();notice('Profil disimpan.');});}
function search(q=''){return `<form class="search" id="search">${I('search')}<input aria-label="Cari bahan" name="q" placeholder="Cari bahan…" value="${esc(q)}" maxlength="200"><button>Cari</button></form>`;}
function bindSearch(params={}){bindForm('#search',b=>{location.hash=link('library',{...params,q:b.q,page:1});});}
const uploadLink=p=>canUpload()?`<a class="primary" href="${link('upload',p)}">${I('upload',17)} Muat Naik Bahan</a>`:'';
function rows(list,trash=false){if(!list.length)return `<div class="empty">${I('folder-open',32)}<h3>${trash?'Tong sampah kosong':'Tiada bahan ditemui'}</h3><p>${trash?'Bahan yang dipadam akan dipaparkan di sini.':'Bahan yang sepadan akan dipaparkan di sini.'}</p></div>`;return `<div class="filelist">${list.map(f=>`<article class="fileitem"><span class="fileicon">${I('file-text',22)}</span><div class="fileinfo"><button class="filetitle" data-file="${esc(f.id)}">${esc(f.title)}</button><small>${esc(model('subjects',f.subject))} · ${esc(model('categories',f.category))} · ${esc(model('years',f.year))}</small><small>${esc(f.ext.toUpperCase())} · ${size(f.bytes)} · Dimuat naik ${date(f.created)}</small></div>${trash?`<button class="secondary" data-restore="${f.id}">Pulihkan</button>`:`<a class="download" download="${esc(f.filename)}" aria-label="Muat turun ${esc(f.title)}" href="/api/files/${f.id}/download">${I('download',18)} <span>Muat Turun</span></a>`}</article>`).join('')}</div>`;}
async function dashboard(ticket) {
 const d=state.data,recent=await api('/files');
 if(ticket!==state.version)return;
 const storage=isAdmin()?`<aside class="dashboard-tools"><h2>Ruang pentadbir</h2><div class="storage"><div class="tool-title">${I('hard-drive',20)} <b>Penggunaan storan</b></div><div class="space-used">${size(d.used)} <small>/ ${size(d.quota)}</small></div><progress value="${d.used}" max="${d.quota}"></progress><small>${size(Math.max(0,d.quota-d.used))} berbaki</small>${d.used>=d.quota*.8?'<strong>Amaran: storan hampir penuh.</strong>':''}<a href="#admin?tab=accounts">${I('users',18)} Pengurusan Akaun ${I('arrow-right',16)}</a></div><div data-drive-slot>${driveStorageCardHtml()}</div></aside>`:`<aside class="dashboard-tools"><h2>Storan awan</h2><div data-drive-slot>${driveStorageCardHtml()}</div></aside>`;
 main.innerHTML=`<div class="wrap content">
   <section class="dashcover"><div class="dash-intro"><div class="location-label">${I('grid-2x2',15)} Papan Pemuka</div><h1>Selamat datang,<br><em>${esc(d.user.name)}.</em></h1>${search()}</div><div class="dash-art" aria-hidden="true"></div></section>
   <div class="sectionhead"><h2>Koleksi mata pelajaran</h2><span class="sectionline"></span>${uploadLink({})}</div>${subjectCards(d.subjects)}
   <div class="dashboard-lower"><section><div class="sectionhead"><h2>Bahan terkini</h2><span class="sectionline"></span><a href="#library">Semua bahan ${I('arrow-right',15)}</a></div>${rows(recent.files.slice(0,5))}</section>${storage}</div>
 </div>`;
 bindSearch();
}
async function library(ticket){const p=query(),params=Object.fromEntries(p),d=state.data,res=await api('/files?'+p);if(ticket!==state.version)return;
 const browse=(key,item,base)=>`<a class="choice" href="${link('library',{...base,[key]:item.id})}">${I('folder',16)} ${esc(item.name)}</a>`;
 const crumbs=[`<a href="#library">Perpustakaan</a>`];let base={};
 for(const [k,t] of [['subject','subjects'],['year','years'],['category','categories']])if(p.get(k)){base[k]=p.get(k);crumbs.push(`<a href="${link('library',base)}">${esc(model(t,p.get(k)))}</a>`);}
 main.innerHTML=`<div class="wrap content"><div class="crumb">${crumbs.join(' <span>›</span> ')}</div>${heading('Perpustakaan','Cari bahan pengajaran dan pembelajaran.',uploadLink(base))}<div data-drive-slot="compact">${driveStorageCardHtml(true)}</div><section class="library-search">${search(p.get('q'))}<details class="filter-block" ${matchMedia('(min-width: 761px)').matches?'open':''}><summary>${I('list-filter',17)} Penapis dan susunan ${I('chevron-down',15)}</summary><div class="filters" id="filters">${select('Mata pelajaran','subject',d.subjects,p.get('subject'),'Semua mata pelajaran')}${select('Tahun bahan','year',d.years,p.get('year'),'Semua tahun')}${select('Jenis bahan','category',d.categories,p.get('category'),'Semua jenis')}${select('Tingkatan','form',levels,p.get('form'),'Semua tingkatan')}${select('Susunan','sort',[{id:'new',name:'Terkini'},{id:'old',name:'Paling lama'},{id:'az',name:'Tajuk A–Z'}],p.get('sort'))}</div></details></section><div class="choices">${!p.get('subject')?d.subjects.map(x=>browse('subject',x,{})).join(''):!p.get('year')?d.years.map(x=>browse('year',x,{subject:p.get('subject')})).join(''):!p.get('category')?d.categories.map(x=>browse('category',x,base)).join(''):''}</div><div class="sectionhead"><h2>Bahan perpustakaan</h2><span class="sectionline"></span><span>${res.total} bahan</span></div>${rows(res.files)}${pagination(res,params,'library')}</div>`;
 bindSearch(params);$('#filters').onchange=e=>{location.hash=link('library',{...params,[e.target.name]:e.target.value,page:1});};
}
export function pagination(r,params,route){return r.total>12?`<div class="pager">${r.page>1?`<a href="${link(route,{...params,page:r.page-1})}">← Sebelumnya</a>`:''} Halaman ${r.page} daripada ${Math.ceil(r.total/12)} ${r.page*12<r.total?`<a href="${link(route,{...params,page:r.page+1})}">Seterusnya →</a>`:''}</div>`:'';}
export async function preview(id){const f=await api('/files/'+id);modal(f.title,`<div class="previewmeta"><p>${esc(model('subjects',f.subject))} › ${esc(model('years',f.year))} › ${esc(model('categories',f.category))}</p><p>${esc(f.filename)} · ${esc(f.ext.toUpperCase())} · ${size(f.bytes)} · Dimuat naik ${date(f.created)}</p>${f.form?'<p>Tingkatan '+esc(f.form)+'</p>':''}${f.topic?'<p>Topik · '+esc(f.topic)+'</p>':''}${f.description?'<p>'+esc(f.description)+'</p>':''}</div><div class="actions"><a class="primary" download="${esc(f.filename)}" href="/api/files/${id}/download">${I('download',17)} Muat Turun</a>${isAdmin()?`<button class="secondary" data-edit="${id}">${I('pencil',16)} Urus bahan</button>`:''}</div><div id="resource-viewer" class="viewer"></div>`,true);mountResourceViewer($('#resource-viewer'),f,$('#modal'));}
export async function render(){const ticket=++state.version;closeModal();header();const route=location.hash.slice(1).split('?')[0];try{
 if(!state.data){login();return;}
 if(route==='library')await library(ticket);else if(route==='upload'&&canUpload())uploadPage();else if(route==='admin'&&isAdmin())await adminPage(ticket);else await dashboard(ticket);
 }catch(e){if(ticket===state.version){main.innerHTML='<div class="wrap content"><p class="error">'+esc(e.message)+'</p><button class="secondary" data-reload>Cuba semula</button></div>';}}}
document.addEventListener('click',async e=>{const t=e.target.closest('button,a');if(!t)return;try{
 if(t.tagName==='A'&&t.getAttribute('href')?.startsWith('/api/files/')&&t.getAttribute('href')?.endsWith('/download')){
   e.preventDefault();
   await downloadResource(t.getAttribute('href'),t.getAttribute('download'));
   return;
 }
 if(t.hasAttribute('data-google-signin')){
   t.disabled=true;
   try{
     const res=await signInGoogleDrive();
     notice('Google Drive disambungkan ('+(res.folderName||'Pusat Sumber Sains Sosial')+').');
   }finally{
     if(document.contains(t))t.disabled=false;
   }
   return;
 }
 if(t.hasAttribute('data-google-signout')){
   await signOutGoogleDrive();
   notice('Sambungan Google Drive diputuskan.');
   return;
 }
 if(t.hasAttribute('data-login'))openLogin();
 if(t.hasAttribute('data-guest-subject')){
   e.preventDefault();
   const selected=(state.brand.subjects||defaultSubjects).find(s=>s.id==t.dataset.guestSubject);
   openLogin(selected);
 }
 if(t.hasAttribute('data-help'))modal('Bantuan portal','<p>Gunakan ID pengguna dan kata laluan yang dibekalkan oleh pentadbir SMK Taman Rinting 2.</p><p>Selepas log masuk, sambungkan akaun Google Drive anda melalui butang "Sign in with Google" untuk memuat naik, melihat pratonton dan memuat turun dokumen.</p><p>Hubungi pentadbir sekolah untuk akaun baharu atau bantuan akses.</p>');
 if(t.hasAttribute('data-eye')){const input=$('#login [name=password]'),show=input.type==='password';input.type=show?'text':'password';t.innerHTML=I(show?'eye-off':'eye',17);t.setAttribute('aria-label',show?'Sembunyikan kata laluan':'Tunjukkan kata laluan');}
 if(t.hasAttribute('data-forgot'))forgot();if(t.hasAttribute('data-reset'))forgot(true);if(t.hasAttribute('data-profile'))profile();
 if(t.hasAttribute('data-logout')){await send('/logout',{});await signOutGoogleDrive();state.data=null;location.hash='';render();}
 if(t.dataset.file)await preview(t.dataset.file);if(t.dataset.edit)await editFile(t.dataset.edit);if(t.hasAttribute('data-reload'))render();
 }catch(e){error(e.message);}});
window.addEventListener('hashchange',()=>{window.scrollTo(0,0);render();});
window.addEventListener('portal:refresh',render);
window.addEventListener('drive:changed',syncDriveSlots);
try{await initDriveAuth();state.brand=await api('/brand');await refresh();}catch(e){if(e.status!==401)notice(e.message);}await render();
export {rows};
