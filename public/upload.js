import {$,esc,I,state,size,query,link,field,select,levels,heading,notice,refresh,values} from './core.js';
import {driveAuthHeaders,clearDriveToken,driveStorageCardHtml,isDriveReady} from './drive-auth.js';
export function uploadPage(){
 const d=state.data,p=query(),entries=[];
 $('#main').innerHTML=`<div class="wrap content"><div class="crumb"><a href="${link('library',Object.fromEntries(p))}">← Kembali ke perpustakaan</a></div>${heading('Muat Naik Bahan','Semak butiran setiap fail sebelum menerbitkan bahan ke Google Drive.')}<div data-drive-slot="compact">${driveStorageCardHtml(true)}</div><section class="panel"><div class="formgrid" id="defaults">${select('Mata pelajaran','subject',d.subjects,p.get('subject'))}${select('Tahun bahan','year',d.years,p.get('year')||d.years.find(x=>x.name===String(new Date().getFullYear()))?.id)}${select('Jenis bahan untuk semua fail','category',d.categories,p.get('category'))}</div><div class="drop" id="drop">${I('file-up',36)}<h3>Seret dan lepaskan fail di sini</h3><p>PDF, DOCX, PPTX dan XLSX · Maksimum ${d.max_mb} MB setiap fail</p><label class="secondary picker">Pilih Fail<input id="pick" type="file" multiple accept=".pdf,.docx,.pptx,.xlsx"></label></div><div id="queue"></div><div class="actions"><button class="primary" id="publish" disabled>${I('upload',17)} Terbitkan bahan</button><a href="#library">Lihat perpustakaan →</a></div></section></div>`;
 const defaults=()=>Object.fromEntries([...document.querySelectorAll('#defaults select')].map(x=>[x.name,x.value]));
 function update(){const pending=entries.filter(x=>!x.done&&!x.busy&&!x.error);$('#publish').disabled=!pending.length||entries.some(x=>x.busy);}
 function add(files){
   for(const file of files){const entry={file,confirm:false};entries.push(entry);
     const row=document.createElement('form');row.className='uploadrow';entry.row=row;
     row.innerHTML=`<div class="rowhead"><b>${I('file-text',18)} ${esc(file.name)}</b><small>${size(file.size)}</small><button type="button" class="iconbtn" data-remove aria-label="Keluarkan fail">${I('x',16)}</button></div><fieldset><div class="formgrid">${field('Tajuk','title',file.name.replace(/\.[^.]+$/,''))}${select('Jenis bahan','category',d.categories,defaults().category)}${select('Tingkatan','form',levels,'','Semua tingkatan')}${field('Topik (pilihan)','topic','','text',false)}</div><label>Penerangan (pilihan)<textarea name="description" maxlength="2000"></textarea></label></fieldset><progress value="0" max="100"></progress><div class="rowstatus" role="status">Sedia untuk diterbitkan</div><button type="button" class="secondary" data-retry hidden>Cuba semula</button>`;
     row.onsubmit=e=>e.preventDefault();row.querySelector('[data-remove]').onclick=()=>{entries.splice(entries.indexOf(entry),1);row.remove();update();};
     row.querySelector('[data-retry]').onclick=()=>process(entry);
     $('#queue').append(row);
     if(file.size>d.max_mb*1e6||!file.size||!(/\.(pdf|docx|pptx|xlsx)$/i).test(file.name)){entry.error=true;row.querySelector('.rowstatus').textContent='Fail tidak boleh diterbitkan. Semak format dan had saiz.';}
   }update();
 }
 async function uploadChunked(item,meta,bar){
   const auth=driveAuthHeaders();
   const initRes=await fetch('/api/upload-chunks/init',{method:'POST',headers:{'Content-Type':'application/json',...auth},body:'{}',cache:'no-store'});
   if(initRes.status===404)return false;
   const initData=await initRes.json().catch(()=>({}));
   if(!initRes.ok){
     if(initData.driveAuthRequired)clearDriveToken();
     throw Object.assign(new Error(initData.error||('Muat naik gagal (HTTP '+initRes.status+').')),{status:initRes.status,driveAuthRequired:!!initData.driveAuthRequired});
   }
   const {uploadId}=initData,chunkSize=512*1024,total=item.file.size;
   for(let offset=0;offset<total;offset+=chunkSize){
     const slice=item.file.slice(offset,offset+chunkSize);
     const res=await fetch('/api/upload-chunks/'+uploadId,{method:'POST',headers:{'Content-Type':'application/octet-stream',...auth},body:slice,cache:'no-store'});
     const data=await res.json().catch(()=>({}));
     if(!res.ok){
       if(data.driveAuthRequired)clearDriveToken();
       throw Object.assign(new Error(data.error||('Muat naik gagal (HTTP '+res.status+').')),{status:res.status,driveAuthRequired:!!data.driveAuthRequired});
     }
     bar.value=Math.min(95,Math.round(95*(offset+slice.size)/total));
   }
   const doneRes=await fetch('/api/upload-chunks/'+uploadId+'/complete',{method:'POST',headers:{'Content-Type':'application/json',...auth},body:JSON.stringify({...meta,filename:item.file.name,confirm:item.confirm?'1':'0'}),cache:'no-store'});
   const doneData=await doneRes.json().catch(()=>({}));
   if(doneRes.status!==201){
     if(doneData.driveAuthRequired)clearDriveToken();
     throw Object.assign(new Error(doneData.error||('Muat naik gagal (HTTP '+doneRes.status+').')),{status:doneRes.status,driveAuthRequired:!!doneData.driveAuthRequired});
   }
   return true;
 }
 async function process(item){
   if(item.busy||item.done||!item.row.reportValidity())return;const row=item.row;
   const fd=new FormData(row);for(const [k,v] of Object.entries(defaults()))if(k!=='category')fd.set(k,v);fd.set('file',item.file);if(item.confirm)fd.set('confirm','1');
   const meta={...values(row),...defaults(),category:row.elements.category.value};
   item.busy=true;item.error=false;row.querySelector('fieldset').disabled=true;row.querySelector('[data-remove]').disabled=true;row.querySelector('[data-retry]').hidden=true;update();
   const status=row.querySelector('.rowstatus'),bar=row.querySelector('progress');status.textContent='Sedang memuat naik ke Google Drive…';
   try{
     const usedChunked=await uploadChunked(item,meta,bar);
     if(!usedChunked){
       const auth=driveAuthHeaders();
       await new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();xhr.open('POST','/api/files');if(auth.Authorization)xhr.setRequestHeader('Authorization',auth.Authorization);xhr.responseType='json';xhr.upload.onprogress=e=>{if(e.lengthComputable)bar.value=100*e.loaded/e.total;};xhr.onload=()=>{if(xhr.status===201)return resolve();if(xhr.response?.driveAuthRequired)clearDriveToken();reject(Object.assign(new Error(xhr.response?.error||('Muat naik gagal (HTTP '+xhr.status+').')),{status:xhr.status}));};xhr.onerror=()=>reject(new Error('Sambungan terputus. Cuba semula.'));xhr.send(fd);});
     }
     item.done=true;bar.value=100;status.textContent='Berjaya diterbitkan ke Google Drive';row.querySelector('[data-remove]').hidden=true;
   }catch(e){item.error=true;status.textContent=e.message;const retry=row.querySelector('[data-retry]');retry.hidden=false;item.confirm=e.status===409;retry.textContent=item.confirm?'Terbitkan sebagai salinan':'Cuba semula';row.querySelector('fieldset').disabled=false;row.querySelector('[data-remove]').disabled=false;}
   finally{item.busy=false;update();}
 }
 $('#defaults [name=category]').onchange=e=>{for(const item of entries)if(!item.done&&!item.busy)item.row.elements.category.value=e.target.value;};
 $('#pick').onchange=e=>{add(e.target.files);e.target.value='';};
 const drop=$('#drop');drop.ondragover=e=>{e.preventDefault();drop.classList.add('over');};drop.ondragleave=()=>drop.classList.remove('over');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');add(e.dataTransfer.files);};
 $('#publish').onclick=async()=>{
   if(!isDriveReady()){notice('Sila klik "Sign in with Google" untuk menyambungkan Google Drive terlebih dahulu.');document.querySelector('[data-drive-slot]')?.scrollIntoView({behavior:'smooth',block:'center'});return;}
   const todo=entries.filter(x=>!x.done&&!x.error);for(const item of todo){if(!document.contains(item.row))break;await process(item);}await refresh();if(entries.length&&entries.every(x=>x.done))notice('Semua bahan berjaya diterbitkan ke Google Drive.');
 };
}
