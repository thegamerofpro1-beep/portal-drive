import {driveAuthHeaders,clearDriveToken} from './drive-auth.js';
export const $=s=>document.querySelector(s);
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export const I=(name,size=20)=>`<svg width="${size}" height="${size}" class="icon" aria-hidden="true"><use href="/icons.svg#${name}"></use></svg>`;
export const state={data:null,brand:{},after:'',version:0};
export const canUpload=()=>['GKMP','Pentadbir'].includes(state.data?.user.role);
export const isAdmin=()=>state.data?.user.role==='Pentadbir';
export const size=n=>n>=1e9?(n/1e9).toLocaleString('ms-MY',{maximumFractionDigits:2})+' GB':n>=1e6?(n/1e6).toLocaleString('ms-MY',{maximumFractionDigits:2})+' MB':n>=1000?Math.round(n/1000)+' KB':n+' B';
export const date=s=>new Date(s).toLocaleDateString('ms-MY',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kuala_Lumpur'});
export const roles=['Pentadbir','GKMP','Guru','Murid'];
export const subjectIcon=id=>['landmark','scale','moon-star','globe'][(Number(id)-1)%4]||'book-open';
export const model=(key,id)=>state.data?.[key]?.find(x=>x.id==id)?.name||'';
export const query=()=>new URLSearchParams(location.hash.split('?')[1]||'');
export function link(route,params={}){const p=new URLSearchParams(params);for(const key of [...p.keys()])if(!p.get(key))p.delete(key);return '#'+route+(p.size?'?'+p:'');}
export function opts(list,selected,first=''){return (first?`<option value="">${esc(first)}</option>`:'')+list.map(x=>`<option value="${esc(x.id)}" ${String(selected)===String(x.id)?'selected':''}>${esc(x.name)}</option>`).join('');}
export const levels=[1,2,3,4,5,6].map(id=>({id,name:'Tingkatan '+id}));
export function field(label,name,value='',type='text',required=true){return `<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${required?'required':''} ${type==='password'?'minlength="12" maxlength="200"':''}></label>`;}
export function select(label,name,list,value,first=''){return `<label>${label}<select name="${name}">${opts(list,value,first)}</select></label>`;}
export function notice(message){const el=$('#notice');el.textContent=message;el.classList.add('on');clearTimeout(notice.timer);notice.timer=setTimeout(()=>el.classList.remove('on'),4500);}
export function closeModal(){const m=$('#modal');if(m.open)m.close();m.innerHTML='';}
export function modal(title,html,wide=false){const m=$('#modal');m.className=wide?'wide':'';m.innerHTML=`<div class="dialoghead"><h2 id="dialog-title">${esc(title)}</h2><button class="iconbtn" data-close aria-label="Tutup">${I('x')}</button></div><div class="dialogbody">${html}<p class="error" id="dialog-error" role="alert"></p></div>`;if(!m.open)m.showModal();m.querySelector('[data-close]').onclick=closeModal;}
export function confirmAction({title,message,confirmText='Sahkan',cancelText='Batal',danger=false}){
 return new Promise(resolve=>{
   let dlg=document.getElementById('confirm-dialog');
   if(!dlg){dlg=document.createElement('dialog');dlg.id='confirm-dialog';dlg.className='confirm-dialog';document.body.appendChild(dlg);}
   dlg.innerHTML=`<div class="dialoghead"><h2>${esc(title)}</h2><button type="button" class="iconbtn" data-cancel aria-label="Tutup">${I('x')}</button></div><div class="dialogbody"><p>${esc(message)}</p><div class="actions confirm-actions"><button type="button" class="secondary" data-cancel>${esc(cancelText)}</button><button type="button" class="${danger?'danger':'primary'}" data-confirm>${esc(confirmText)}</button></div></div>`;
   let settled=false;
   const finish=ok=>{if(settled)return;settled=true;if(dlg.open)dlg.close();dlg.innerHTML='';resolve(ok);};
   dlg.querySelectorAll('[data-cancel]').forEach(btn=>btn.onclick=()=>finish(false));
   dlg.querySelector('[data-confirm]').onclick=()=>finish(true);
   dlg.addEventListener('cancel',e=>{e.preventDefault();finish(false);},{once:true});
   dlg.showModal();
 });
}
export function error(msg){const el=$('#modal[open] #dialog-error')||$('#form-error');if(el)el.textContent=msg;else notice(msg);}
export async function api(path,options={}){
 const mergedHeaders=new Headers(options.headers||{});
 const driveHeaders=driveAuthHeaders();
 if(driveHeaders.Authorization&&!mergedHeaders.has('Authorization'))mergedHeaders.set('Authorization',driveHeaders.Authorization);
 const r=await fetch('/api'+path,{cache:'no-store',...options,headers:mergedHeaders});
 const text=await r.text();let d;
 try{d=JSON.parse(text);}catch{throw Object.assign(new Error(r.ok?'Respons pelayan tidak sah.':'Pelayan tidak tersedia ('+r.status+'). Sila cuba semula.'),{status:r.status});}
 if(!r.ok){
   if(d?.driveAuthRequired){clearDriveToken();throw Object.assign(new Error(d.error||'Sila sambungkan akaun Google Drive.'),{status:r.status,driveAuthRequired:true});}
   if(r.status===401&&state.data){state.data=null;closeModal();location.hash='';window.dispatchEvent(new Event('portal:refresh'));}
   throw Object.assign(new Error(d.error||'Permintaan gagal.'),{status:r.status});
 }
 return d;
}
export const send=(path,data,method='POST')=>api(path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
export async function refresh(){state.data=await api('/state');}
export const values=form=>Object.fromEntries(new FormData(form));
export function bindForm(selector,fn){const form=$(selector);form.onsubmit=async e=>{e.preventDefault();const btn=e.submitter;if(btn)btn.disabled=true;try{await fn(values(form),form);}catch(e){error(e.message);}finally{if(btn)btn.disabled=false;}};}
export const button=(text,icon='arrow-right')=>`<button class="primary">${esc(text)} ${I(icon,17)}</button>`;
export const heading=(title,sub='',action='')=>`<div class="pagehead"><div><h1>${esc(title)}</h1>${sub?`<p>${esc(sub)}</p>`:''}</div>${action}</div>`;
export function mark(){return `<img class="brandlogo" src="${esc(state.brand.school_logo||'/assets/aistudio/images_9c6f238e.jpg')}" alt="Logo SMK Taman Rinting 2">`;}
export function subjectCards(items,guest=false) {
 const cards=items.map(s=>{
   const cover=Number(s.id)>=1&&Number(s.id)<=4?'c'+(s.id-1):'custom-cover';
   return `<a class="subject ${cover}" href="${guest?'#subject-'+s.id:link('library',{subject:s.id})}" ${guest?'data-guest-subject="'+s.id+'"':''}>
    <div class="book-cover" aria-hidden="true">${cover==='custom-cover'?I('book-open',40):''}</div>
    <div class="book-info"><div><h3>${esc(s.name)}</h3><small>${guest?'Buka koleksi':s.count+' bahan'}</small></div><span class="book-arrow">${I('arrow-up-right',18)}</span></div>
   </a>`;
 });
 return '<div class="subjectgrid">'+cards.join('')+'</div>';
}

document.addEventListener('invalid',e=>{
 const input=e.target;
 if(!input.setCustomValidity)return;
 if(input.validity.valueMissing)input.setCustomValidity('Sila isi ruangan ini.');
 else if(input.validity.tooShort)input.setCustomValidity('Gunakan sekurang-kurangnya '+input.minLength+' aksara.');
 else if(input.validity.typeMismatch||input.validity.badInput)input.setCustomValidity('Sila masukkan nilai yang sah.');
},true);
document.addEventListener('input',e=>e.target.setCustomValidity?.(''));
