const roles = ['Pentadbir','GKMP','Guru','Murid'];
const tables = ['subjects','years','categories'];
const quotaLimit = 9_000_000_000;

async function readJson(req) {
  const contentType = req.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json' || !req.body) fail(400,'Data borang tidak sah.');
  const reader = req.body.getReader();
  const buffer = new Uint8Array(16_384);
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (bytes + value.byteLength > buffer.length) {
        await reader.cancel();
        fail(413,'Data borang melebihi had saiz.');
      }
      buffer.set(value, bytes);
      bytes += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(buffer.subarray(0, bytes)));
  } catch {
    fail(400,'Data borang tidak sah.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400,'Data borang tidak sah.');
  return data;
}
const id = () => crypto.randomUUID();
const token = () => id().replaceAll('-','')+id().replaceAll('-','');
const now = () => Math.floor(Date.now()/1000);
const hex = buffer => Array.from(new Uint8Array(buffer), byte=>byte.toString(16).padStart(2,'0')).join('');
const encode = value => new TextEncoder().encode(value);
const sha = async value => hex(await crypto.subtle.digest('SHA-256',value));
function fail(status,message) { throw Object.assign(new Error(message),{status}); }
function val(value,max=200,required=true) {
  const text=String(value??'').trim();
  if ((required&&!text)||text.length>max) fail(400,'Sila semak ruangan yang diisi.');
  return text;
}
function passwordCheck(value) {
  if(typeof value!=='string'||value.length<12||value.length>200) fail(400,'Gunakan kata laluan sepanjang 12 hingga 200 aksara.');
  return value;
}
async function hash(value,salt) {
  const key=await crypto.subtle.importKey('raw',encode(value),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:encode(salt),iterations:100000},key,256));
}
function json(data,status=200,headers={}) { return Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}}); }
const mime={pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
async function serve(req,env) {
 const url=new URL(req.url), path=url.pathname.slice(4), method=req.method, p=url.searchParams;
 if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(req);
 const stmt=(sql,...values)=>env.DB.prepare(sql).bind(...values);
 const one=(sql,...values)=>stmt(sql,...values).first();
 const all=async(sql,...values)=>(await stmt(sql,...values).all()).results;
 const run=(sql,...values)=>stmt(sql,...values).run();
 const body=()=>readJson(req);
 const origin=req.headers.get('Origin');
 if(method!=='GET' && ((origin && origin!==url.origin) || req.headers.get('Sec-Fetch-Site')==='cross-site')){
   fail(403,'Asal permintaan tidak dibenarkan.');
 }
 const route=(verb,name)=>method===verb&&path===name;
 if(method==='POST' && ['/login','/forgot','/reset'].includes(path) && env.AUTH_RATE_LIMIT){
   const ip=req.headers.get('x-vercel-forwarded-for')||'local';
   const {success}=await env.AUTH_RATE_LIMIT.limit({key:'portal-auth:'+ip});
   if(!success)fail(429,'Terlalu banyak percubaan. Cuba semula dalam satu minit.');
 }
 async function throttle(bucket,limit) {
   const ip=req.headers.get('x-vercel-forwarded-for')||'local';
   const slot=Math.floor(now()/600);
   const key=await sha(encode(ip+'|'+bucket+'|'+slot));
   const row=await one('INSERT INTO attempts(key,count,until) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=attempts.count+1 RETURNING count',key,now()+600);
   if(row.count>limit)fail(429,'Terlalu banyak percubaan. Cuba semula selepas 10 minit.');
   if(row.count===1)await run('DELETE FROM attempts WHERE until<?',now());
 }
 if(route('GET','/brand'))return json({...await one('SELECT school_logo,ts_logo FROM settings WHERE id=1'),subjects:await all('SELECT id,name FROM subjects ORDER BY id')});
 if(route('POST','/login')) {
   const b=await body(),name=val(b.username,80);await throttle('login:'+name.toLowerCase(),12);
   const u=await one('SELECT * FROM users WHERE lower(username)=lower(?) AND active=1',name);
   if(typeof b.password!=='string'||b.password.length>200)fail(400,'Kata laluan tidak sah.');
   const actual=await hash(b.password,u?.salt??'pusat-sumber-digital');
   if(!u||u.hash!==actual)fail(401,'ID pengguna atau kata laluan tidak tepat.');
   const raw=token(),age=b.remember?604800:28800;
   await env.DB.batch([stmt('DELETE FROM sessions WHERE expires<=?',now()),stmt('INSERT INTO sessions VALUES(?,?,?)',await sha(encode(raw)),u.id,now()+age)]);
   return json({ok:true},200,{'Set-Cookie':'psd='+raw+'; Path=/; HttpOnly; SameSite=Strict'+(url.protocol==='https:'?'; Secure':'')+(b.remember?'; Max-Age='+age:'')});
 }
 if(route('POST','/forgot')){
   await throttle('forgot',12);const b=await body();
   await run('UPDATE users SET reset_requested=1 WHERE lower(username)=lower(?) AND active=1',val(b.username,80));
   return json({ok:true});
 }
 if(route('POST','/reset')){
   await throttle('reset',15);const b=await body(),secret=await sha(encode(val(b.code,100)));
   const u=await one('SELECT id FROM users WHERE reset_hash=? AND active=1 AND reset_until>?',secret,now());
   if(!u)fail(400,'Kod tidak sah atau sudah tamat tempoh.');
   const salt=id(),h=await hash(passwordCheck(b.password),salt);
   const results=await env.DB.batch([stmt('UPDATE users SET hash=?,salt=?,reset_hash=NULL,reset_until=NULL,reset_requested=0 WHERE id=? AND reset_hash=? AND reset_until>?',h,salt,u.id,secret,now()),stmt('DELETE FROM sessions WHERE user_id=?',u.id)]);
   if(!results[0].meta.changes)fail(400,'Kod telah digunakan.');
   return json({ok:true});
 }
 const raw=(req.headers.get('Cookie')||'').match(/(?:^|;\s*)psd=([a-f0-9]{64})(?:;|$)/)?.[1];
 const session=raw&&await sha(encode(raw));
 const u=session&&await one('SELECT u.id,u.name,u.username,u.role FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND u.active=1 AND s.expires>?',session,now());
 if(!u)fail(401,'Sila log masuk untuk meneruskan.');
 const admin=()=>{if(u.role!=='Pentadbir')fail(403,'Tindakan ini memerlukan akses pentadbir.');};
 const publish=()=>{if(!['Pentadbir','GKMP'].includes(u.role))fail(403,'Akaun ini mempunyai akses baca sahaja.');};
 const audit=(action,detail)=>stmt('INSERT INTO audit(actor,action,detail) VALUES(?,?,?)',u.username,action,detail);
 const change=async(query,action,detail)=>{await env.DB.batch([query,audit(action,detail)]);return json({ok:true});};
 if(route('POST','/logout')) {await run('DELETE FROM sessions WHERE token=?',session);return json({ok:true},200,{'Set-Cookie':'psd=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict'+(url.protocol==='https:'?'; Secure':'')});}
 if(route('GET','/state')) {
   const [subjects,years,categories,settings]=await Promise.all([all('SELECT s.*,count(f.id) AS count FROM subjects s LEFT JOIN files f ON f.subject=s.id AND f.deleted=0 GROUP BY s.id ORDER BY s.id'),all('SELECT * FROM years ORDER BY name DESC'),all('SELECT * FROM categories ORDER BY id'),one('SELECT max_mb,quota FROM settings')]);
   const used=u.role==='Pentadbir'?Number((await one('SELECT coalesce(sum(bytes),0) AS n FROM files')).n):undefined;
   return json({user:u,subjects,years,categories,max_mb:settings.max_mb,quota:u.role==='Pentadbir'?Number(settings.quota):undefined,used});
 }
 if(route('POST','/profile')) {
   const b=await body(),name=val(b.name,100);
   if(b.password){const old=await one('SELECT hash,salt FROM users WHERE id=?',u.id);if(await hash(typeof b.old==='string'&&b.old.length<=200?b.old:'',old.salt)!==old.hash)fail(400,'Kata laluan semasa tidak tepat.');
     const salt=id();await env.DB.batch([stmt('UPDATE users SET name=?,salt=?,hash=?,reset_hash=NULL,reset_until=NULL WHERE id=?',name,salt,await hash(passwordCheck(b.password),salt),u.id),stmt('DELETE FROM sessions WHERE user_id=? AND token<>?',u.id,session),audit('Tukar kata laluan',u.username)]);
   }else await run('UPDATE users SET name=? WHERE id=?',name,u.id);
   return json({ok:true});
 }
 const publicFields='id,title,filename,bytes,ext,subject,year,category,form,topic,description,created,deleted';
 if(route('GET','/files')){
   const deleted=p.get('trash')==='1'?1:0;if(deleted)admin();
   const filters=['deleted=?'],args=[deleted];
   for(const field of ['subject','year','category','form'])if(p.get(field)){filters.push(field+'=?');args.push(val(p.get(field)));}
   if(p.get('q')){const q=val(p.get('q'));filters.push('(strpos(lower(title),lower(?))>0 OR strpos(lower(filename),lower(?))>0 OR strpos(lower(topic),lower(?))>0)');args.push(q,q,q);}
   const where=' FROM files WHERE '+filters.join(' AND '),order=({old:'created ASC',az:'lower(title) ASC'})[p.get('sort')]||'created DESC';
   const total=(await one('SELECT count(*) AS n'+where,...args)).n;
   const page=Math.min(Math.max(1,parseInt(p.get('page'))||1),Math.max(1,Math.ceil(total/12)));
   return json({total,page,files:await all('SELECT '+publicFields+where+' ORDER BY '+order+',id LIMIT 12 OFFSET ?',...args,(page-1)*12)});
 }
 const match=path.match(/^\/files\/([a-f0-9-]+)(?:\/(download|preview|replace|restore|purge))?$/);
 let f;
 if(match){
   if(method!=='GET')admin();
   f=await one('SELECT * FROM files WHERE id=?',match[1]);if(!f||(f.deleted&&u.role!=='Pentadbir'))fail(404,'Bahan tidak ditemui.');
   const op=match[2];
   if(method==='GET'&&['download','preview'].includes(op)){
     if(op==='preview'&&f.ext!=='pdf')fail(400,'Pratonton tersedia untuk PDF sahaja.');
     if(p.has('object')&&p.get('object')!==f.object)fail(409,'Fail berubah semasa sandaran. Mulakan eksport semula.');
     const obj=await env.FILES.get(f.object);if(!obj)fail(404,'Fail tidak ditemui dalam storan.');
     return new Response(obj.body,{headers:{'Content-Type':mime[f.ext],'Content-Length':String(obj.size ?? f.bytes),'Content-Disposition':(op==='preview'?'inline':'attachment')+"; filename*=UTF-8''"+encodeURIComponent(f.filename).replaceAll("'","%27"),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"frame-ancestors 'self'"}}); 
   }
   if(method==='GET'&&!op){const {object,digest,owner,...data}=f;return json(data);}
   if(method==='DELETE'&&!op)return change(stmt('UPDATE files SET deleted=1 WHERE id=?',f.id),'Padam bahan',f.title);
   if(method==='POST'&&op==='restore')return change(stmt('UPDATE files SET deleted=0 WHERE id=?',f.id),'Pulihkan bahan',f.title);
   if(method==='DELETE'&&op==='purge'&&f.deleted){const result=await env.DB.batch([stmt('DELETE FROM files WHERE id=? AND deleted=1',f.id),audit('Padam kekal',f.title)]);if(result[0].meta.changes)await env.FILES.delete(f.object);return json({ok:true});}
 }
 function details(b){const level=val(b.form,1,false);if(level&&!/^[1-6]$/.test(level))fail(400,'Tingkatan tidak sah.');return [val(b.title),val(b.subject),val(b.year),val(b.category),level,val(b.topic,200,false),val(b.description,2000,false)];}
 if(f&&method==='PATCH'&&!match[2])return change(stmt('UPDATE files SET title=?,subject=?,year=?,category=?,form=?,topic=?,description=? WHERE id=?',...details(await body()),f.id),'Sunting bahan',f.title);
 if(route('POST','/files')||(f&&method==='POST'&&match[2]==='replace')){
   publish();const settings=await one('SELECT * FROM settings');
   const cap=settings.max_mb*1000000;
   if(Number(req.headers.get('Content-Length'))>cap+100000)fail(413,'Fail melebihi had saiz.');
   const b=Object.fromEntries(await req.formData()),file=b.file;
   if(!file||typeof file==='string'||!file.size||file.size>cap)fail(400,'Saiz fail tidak dibenarkan.');
   const filename=val(file.name,220),ext=filename.split('.').pop().toLowerCase();
   if(!Object.hasOwn(mime,ext))fail(400,'Format fail tidak disokong.');
   const buf=await file.arrayBuffer(),head=new Uint8Array(buf,0,Math.min(5,file.size));
   if(ext==='pdf'?String.fromCharCode(...head)!=='%PDF-':head[0]!==80||head[1]!==75)fail(400,'Kandungan fail tidak sepadan dengan format.');
   const digest=await sha(buf),meta=f?null:details(b);
   if(!f&&b.confirm!=='1'&&await one('SELECT id FROM files WHERE deleted=0 AND (digest=? OR lower(filename)=lower(?)) LIMIT 1',digest,filename))fail(409,'Kemungkinan fail pendua. Sahkan untuk menyimpan salinan baharu.');
   const object=await env.FILES.createId(),fileId=f?.id||id();
   const query=f?stmt('UPDATE files SET filename=?,object=?,bytes=?,ext=?,digest=? WHERE id=? AND object=?',filename,object,file.size,ext,digest,f.id,f.object):stmt('INSERT INTO files(id,filename,object,bytes,ext,digest,owner,title,subject,year,category,form,topic,description) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',fileId,filename,object,file.size,ext,digest,u.id,...meta);
   try{
     await env.FILES.put(object,buf,filename);
     const res=await env.DB.batch([query,audit(f?'Ganti fail':'Muat naik',filename)]);
     if(!res[0].meta.changes)fail(409,'Fail telah berubah. Muat semula halaman.');
   }catch(e){
     await env.FILES.delete(object).catch(error=>console.error('Pembersihan objek gagal',error.code));
     throw e;
   }
   if(f)await env.FILES.delete(f.object);
   return json({id:fileId},201);
 }
 if(path.startsWith('/admin/'))admin();
 if(route('GET','/admin/users')){const q=p.get('q')||'';return json(await all('SELECT id,username,name,role,active,reset_requested FROM users WHERE strpos(lower(username),lower(?))>0 OR strpos(lower(name),lower(?))>0 ORDER BY reset_requested DESC,name',q,q));}
 if(route('POST','/admin/users')){
   const b=await body(),name=val(b.name,100),username=val(b.username,80),role=b.role;
   if(!roles.includes(role)||! /^[\w.@-]+$/.test(username))fail(400,'ID pengguna atau peranan tidak sah.');
   const salt=id();return change(stmt('INSERT INTO users(id,name,username,role,salt,hash) VALUES(?,?,?,?,?,?)',id(),name,username,role,salt,await hash(passwordCheck(b.password),salt)),'Cipta akaun',username+' · '+role);
 }
 const account=path.match(/^\/admin\/users\/([a-f0-9-]+)(\/reset)?$/);
 if(account&&method==='POST'){
   const target=await one('SELECT * FROM users WHERE id=?',account[1]);if(!target)fail(404,'Akaun tidak ditemui.');
   if(account[2]){const secret=token();await env.DB.batch([stmt('UPDATE users SET reset_hash=?,reset_until=?,reset_requested=0 WHERE id=?',await sha(encode(secret)),now()+1800,target.id),audit('Jana kod pemulihan',target.username)]);return json({code:secret});}
   const b=await body();if(!roles.includes(b.role))fail(400,'Peranan tidak sah.');
   await env.DB.batch([stmt('UPDATE users SET role=?,active=?,reset_hash=NULL WHERE id=?',b.role,b.active?1:0,target.id),stmt('DELETE FROM sessions WHERE user_id=?',target.id),audit('Ubah akses',target.username+' · '+b.role+' · '+(b.active?'Aktif':'Tidak aktif'))]);return json({ok:true});
 }
 if(route('GET','/admin/audit')){const page=Math.max(1,Number(p.get('page'))||1);return json(await all('SELECT * FROM audit ORDER BY id DESC LIMIT 50 OFFSET ?',(page-1)*50));}
 if(route('GET','/admin/export'))return json({version:1,exported:new Date().toISOString(),subjects:await all('SELECT * FROM subjects'),years:await all('SELECT * FROM years'),categories:await all('SELECT * FROM categories'),files:await all('SELECT '+publicFields+',digest,object,owner FROM files'),settings:await one('SELECT * FROM settings')});
 if(route('POST','/admin/settings')){const b=await body(),mb=Number(b.max_mb),quota=Number(b.quota);if(!Number.isInteger(mb)||mb<1||mb>4||!Number.isSafeInteger(quota)||quota<1000000||quota>quotaLimit)fail(400,'Had fail 1–4 MB dan kuota 1 MB–9 GB diperlukan.');return change(stmt('UPDATE settings SET max_mb=?,quota=?',mb,quota),'Tetapan storan',mb+' MB');}
 if(route('POST','/admin/logo')){
   if(Number(req.headers.get('Content-Length'))>220_000)fail(413,'Saiz logo melebihi had.');
   const b=await req.formData(),key=b.get('type'),logo=b.get('file');if(!['school_logo','ts_logo'].includes(key)||!logo?.size||logo.size>200000)fail(400,'Gunakan imej PNG atau JPEG sehingga 200 KB.');
   const bytes=new Uint8Array(await logo.arrayBuffer()),png=bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71,jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;if(!png&&!jpg)fail(400,'Format imej tidak sah.');
   let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
   return change(stmt('UPDATE settings SET '+key+'=?','data:image/'+(png?'png':'jpeg')+';base64,'+btoa(binary)),'Kemas kini logo',key);
 }
 const taxonomy=path.match(/^\/admin\/taxonomy\/(subjects|years|categories)(?:\/(\d+))?$/);
 if(taxonomy&&['POST','DELETE'].includes(method)){
   const [,table,key]=taxonomy;if(!tables.includes(table))fail(400,'Pilihan tidak sah.');
   if(method==='DELETE'&&key)return change(stmt('DELETE FROM '+table+' WHERE id=?',key),'Padam pilihan',table+' '+key);
   const name=val((await body()).name);if(table==='years'&&!/^\d{4}$/.test(name))fail(400,'Masukkan tahun empat digit.');
   return change(key?stmt('UPDATE '+table+' SET name=? WHERE id=?',name,key):stmt('INSERT INTO '+table+'(name) VALUES(?)',name),'Kemas kini perpustakaan',name);
 }
 fail(404,'Halaman tidak ditemui.');
}
export default {async fetch(req,env){try{return await serve(req,env);}catch(e){
 const msg=String(e.code??'')+' '+String(e.message);
 if(e.status)return json({error:String(e.message)},e.status);
 for(const [pattern,message] of [['last_admin','Sekurang-kurangnya seorang pentadbir aktif diperlukan.'],['quota','Kuota storan telah dicapai.'],['23505','Rekod dengan nama yang sama telah wujud.'],['23503','Pilihan tidak sah atau masih digunakan oleh bahan.'],['forbidden','Akses tidak dibenarkan.']])if(msg.includes(pattern))return json({error:message},400);
 console.error('Ralat portal',e.name,e.code);return json({error:'Tindakan gagal. Sila cuba semula.'},500);
}}};
