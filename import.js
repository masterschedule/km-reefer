'use strict';
/* The three header buttons: Import KM chat, Import truck report, Check reefer hours.
   The chosen file is read in this browser and never uploaded. Only unit numbers, dates, KM, hours and the sheet's short
   notes are saved, and which odd numbers someone marked as checked, in the fleet site's database (document public/kmReefer), after signing in with the fleet team password.
   Anyone can read that document; only signed-in fleet users can write it. */
const SAVED='https://firestore.googleapis.com/v1/projects/burnac-fleet/databases/(default)/documents/public/kmReefer';

/* ---------- saved imports, put on top of data.json ---------- */
async function loadSaved(){const usual=usualSheet(),s=await savedImports();return {...(s||{at:''}),usual:await usual}}
async function savedImports(){try{const r=await fetch(SAVED,{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!r.ok)return null;const f=(await r.json()).fields||{};
 return {km:f.km?JSON.parse(f.km.stringValue):null,reefer:f.reefer?JSON.parse(f.reefer.stringValue):null,report:f.report?JSON.parse(f.report.stringValue):null,checked:f.checked?JSON.parse(f.checked.stringValue):{},at:f.at?.stringValue||''}}catch(e){return null}}
// The tracker always wins: imported KM only counts for days after the tracker's last date.
function applyKm(km){for(const u of D.units){const n=km[u.id];if(!n)continue;const o=Object.fromEntries(u.km.map(x=>[x[0],x[1]]));let ch=false;
 for(const [d,v] of Object.entries(n))if(d>D.trackerTo&&typeof v==='number'){o[d]=v;ch=true;if(!D.chatTo||d>D.chatTo)D.chatTo=d}if(ch)u.km=KMR.kmRows(o)}}
// The sheet is used whole, and only when it is newer than the one already shown.
function applyReefer(s){if(!s||!s.dates?.length||(D.reeferModified&&s.modified<=D.reeferModified))return;D.reeferModified=s.modified;D.reeferDates=s.dates;
 for(const u of D.units){u.hr=KMR.hourRows(s.h[u.id]);u.notes=s.notes[u.id]||{}}}
function applySaved(s){D.checked=s?.checked||{};D.report=s?.report||{};if(!s)return;if(s.km)applyKm(s.km);if(s.usual)applyReefer(s.usual);if(s.reefer)applyReefer(s.reefer);if(s.at>D.built)D.built=s.at}

/* ---------- sign-in and saving ---------- */
let fb=null;
const script=u=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=u;s.onload=ok;s.onerror=()=>no(new Error('Could not reach the fleet database. Check your internet connection and try again.'));document.head.append(s)});
async function connectFleet(){if(!fb){const g='https://www.gstatic.com/firebasejs/10.12.2/firebase-';await script('https://masterschedule.github.io/burnac-fleet/firebase-config.js');await script(g+'app-compat.js');await Promise.all([script(g+'auth-compat.js'),script(g+'firestore-compat.js')]);
  if(!firebase.apps.length)firebase.initializeApp(window.FIREBASE_CONFIG);fb={auth:firebase.auth(),db:firebase.firestore()}}
 await new Promise(ok=>{const off=fb.auth.onAuthStateChanged(()=>{ok();setTimeout(()=>off(),0)})});return fb.auth.currentUser}
async function saveChecked(part){const ref=fb.db.doc('public/kmReefer');return fb.db.runTransaction(async tx=>{const s=await tx.get(ref),c=s.exists&&s.data().checked?JSON.parse(s.data().checked):{},at=new Date().toISOString().slice(0,10);
 for(const k of part.check)if(part.on)c[k]=at;else delete c[k];tx.set(ref,{checked:JSON.stringify(c)},{merge:true});return c})}
async function saveShared(part){const ref=fb.db.doc('public/kmReefer'),at=new Date().toISOString();
 await fb.db.runTransaction(async tx=>{const s=await tx.get(ref),o={at};
  if(part.km){const all=s.exists&&s.data().km?JSON.parse(s.data().km):{},keep={};
   for(const src of [all,part.km])for(const [u,ds] of Object.entries(src))for(const [d,v] of Object.entries(ds))if(d>D.trackerTo)(keep[u]??={})[d]=v;o.km=JSON.stringify(keep)}
  if(part.report)o.report=JSON.stringify({...(s.exists&&s.data().report?JSON.parse(s.data().report):{}),...part.report});
  if(part.reefer){const old=s.exists&&s.data().reefer?JSON.parse(s.data().reefer):null;if(old&&old.modified>part.reefer.modified)throw new Error('Someone has already saved a newer copy of the sheet. Reload the page to see it.');o.reefer=JSON.stringify(part.reefer)}
  tx.set(ref,o,{merge:true})});return at}

/* ---------- dialog ---------- */
const dlg=$('dlg');let pending=null;
function show(title,html){dlg.innerHTML=`<button class="x" data-close>Close</button><h2 style="font-size:20px">${title}</h2>${html}<p class="sub bad" id="imsg" role="alert"></p><div id="isign"></div>`;if(!dlg.open)dlg.showModal()}
const say=t=>{const m=$('imsg');if(m)m.textContent=t};
const plural=(n,w)=>`${nf(n)} ${w}${n===1?'':'s'}`;
const tbl=(h,rows)=>`<div class="scroll" style="max-height:300px;margin-top:8px"><table><thead><tr>${h.map(x=>`<th class="l">${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td class="l">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const saveBtn=(label)=>`<p style="margin:16px 0 0"><button class="btn main" id="isave">${label}</button> <span class="sub">Everyone who opens this page will see it.</span></p>`;

function askChat(){pending=null;show('Import KM chat',`<p>In WhatsApp, open the truck KM group, choose <b>Export chat</b>, then <b>Without media</b>. Choose that file here (.zip or .txt).</p>
 <p><label class="btn main">Choose the chat file<input type="file" id="ichat" accept=".zip,.txt" class="fi"></label></p>
 <p class="sub">The file stays on your device. Driver names are not saved. Days up to ${fd(D.trackerTo,1)} come from the tracker and stay as they are.</p>`)}
async function readChat(file){show('Import KM chat','<p>Reading the chat…</p>');
 try{const b=new Uint8Array(await file.arrayBuffer());let t;
  if(b[0]===0x50&&b[1]===0x4b){const z=KMR.unzip(b),n=Object.keys(z).filter(x=>/\.txt$/i.test(x)).sort((a,c)=>/chat/i.test(c)-/chat/i.test(a))[0];if(!n)throw new Error('There is no chat text in this zip file.');t=await z[n]()}else t=KMR.utf8(b);
  const c=KMR.parseChat(t,D.trackerTo,new Set(D.units.filter(isTruck).map(u=>u.id)));
  if(!c.lines)throw new Error('This does not look like a WhatsApp chat export. Choose the file WhatsApp made, .zip or .txt.');
  const was={},news=[],chg=[];for(const u of D.units)was[u.id]=Object.fromEntries(u.km.map(x=>[x[0],x[1]]));
  for(const [u,ds] of Object.entries(c.km))for(const [d,v] of Object.entries(ds)){const w=was[u][d];if(w==null)news.push({u,d,v});else if(w!==v)chg.push({u,d,v,w})}
  const put=[...news,...chg],odd=[];
  for(const u of D.units){const mine=put.filter(x=>x.u===u.id);if(!mine.length)continue;const R=KMR.kmRows({...was[u.id],...c.km[u.id]});R.forEach((x,i)=>{if(x[3]&&mine.some(m=>m.d===x[0]))odd.push([u.id,fd(x[0]),nf(x[1]),prevGood(u,R,i)?nf(prevGood(u,R,i)[1]):''])})}
  const days=[...new Set(put.map(x=>x.d))].sort().reverse();
  pending=put.length?{km:c.km}:null;
  show('Import KM chat',`<p>The chat runs to <b>${fd(c.to,1)}</b>. ${put.length?`Found <b>${plural(news.length,'new reading')}</b>${chg.length?` and <b>${plural(chg.length,'changed reading')}</b>`:''}.`:c.to<D.posted?`The page already has KM to ${fd(D.posted)}, so this is an older export. Nothing to add.`:'The page already has all of it. Nothing to add.'}</p>
  ${days.length?tbl(['Day','New trucks','Changed'],days.map(d=>[fd(d,1),news.filter(x=>x.d===d).map(x=>x.u).sort().join(', '),chg.filter(x=>x.d===d).map(x=>`${x.u}: ${nf(x.w)} → ${nf(x.v)}`).join(', ')])):''}
  ${odd.length?`<h3>Needs a look (${odd.length})</h3><p class="sub">These will show but not count.</p>${tbl(['Truck','Day','Reading','Good reading before'],odd)}`:''}
  ${c.unread.length?`<h3>Messages that could not be read (${c.unread.length})</h3><p class="sub">No truck number was found in these. Add them to the tracker by hand if they matter.</p>${tbl(['Day','Time','Message'],c.unread.map(x=>[fd(x.d),esc(x.t),esc(x.text)]))}`:''}
  ${put.length?saveBtn('Save to the dashboard'):''}`)
 }catch(e){show('Import KM chat',`<p>${esc(e.message)}</p><p><label class="btn main">Choose another file<input type="file" id="ichat" accept=".zip,.txt" class="fi"></label></p>`)}}

/* The truck report normally comes by itself from the 9 AM email (report.json). This is for days that were missed.
   A day that came from the email always wins over the same day imported here. */
function askReport(note){pending=null;show('Import truck report',`${note?'<p class="bad">'+esc(note)+'</p>':''}<p>The report comes in by itself every morning. Use this only for a day that is missing.</p>
 <p>Open the Omnitracs email <b>Telematics Diagnostics</b>, save the attached file, and choose it here (.csv or .xlsx). You can choose more than one day at once.</p>
 <p><label class="btn main">Choose the report<input type="file" id="irep" accept=".csv,.xlsx" multiple class="fi"></label></p>
 <p class="sub">${D.repDays.length?'The dashboard has the report to '+fd(D.repDays.at(-1),1)+'. ':''}The file stays on your device. Only truck numbers and odometers are saved. It shows in the side-by-side table under Daily KM and never changes the chat KM.</p>`)}
let repFiles=[];
async function readReports(files){show('Import truck report','<p>Reading the report…</p>');repFiles=[];
 for(const f of files)try{repFiles.push({name:f.name,...await KMR.readReport(new Uint8Array(await f.arrayBuffer()))})}catch(e){return askReport(f.name+': '+e.message)}
 repFiles.sort((a,b)=>(a.day||'')<(b.day||'')?-1:1);reportCheck()}
function reportCheck(){const today=new Date().toLocaleDateString('en-CA'),fleet=new Set(D.units.filter(isTruck).map(u=>u.id)),days=repFiles.map(f=>f.day),part={},odd=[];
 const rows=repFiles.map((f,i)=>{const km=Object.fromEntries(Object.entries(f.km).filter(([u])=>fleet.has(u))),twice=f.day&&days.indexOf(f.day)!==i,has=f.day&&D.report[f.day],why=!f.day?'Choose the day':f.day>today?'This day has not come yet':twice?'Same day as another file':has?'Already on the dashboard':'New';
  if(why==='New'){part[f.day]=km;for(const [u,v] of Object.entries(km)){const p=D.repDays.filter(d=>d<f.day&&D.report[d][u]).at(-1),n=D.repDays.find(d=>d>f.day&&D.report[d][u]),a=p&&D.report[p][u],b=n&&D.report[n][u];if(a&&(v<a||v-a>1500*gap(p,f.day)))odd.push([u,fd(f.day),nf(v),nf(a)+' ('+fd(p)+')']);else if(b&&(v>b||b-v>1500*gap(f.day,n)))odd.push([u,fd(f.day),nf(v),nf(b)+' ('+fd(n)+')'])}}
  return [esc(f.name),'<input type="date" class="rday" data-i="'+i+'" value="'+(f.day||'')+'" max="'+today+'" aria-label="Day of '+esc(f.name)+'">',Object.keys(km).length,why==='New'?'<b>New</b>':why]});
 pending=Object.keys(part).length?{report:part}:null;
 show('Import truck report',`<p>${pending?`Found <b>${plural(Object.keys(part).length,'new day')}</b>.`:'Nothing new to add.'} The day comes from the newest time in the file. Change it if it is wrong.</p>
 ${tbl(['File','Day','Trucks',''],rows)}
 ${odd.length?`<h3>Needs a look (${odd.length})</h3><p class="sub">These do not follow the report before or after. If there are many, the day may be wrong.</p>${tbl(['Truck','Day','Odometer','Nearest report'],odd)}`:''}
 ${pending?saveBtn('Save to the dashboard'):''}<p style="margin:14px 0 0"><label class="btn">Choose other files<input type="file" id="irep" accept=".csv,.xlsx" multiple class="fi"></label></p>`)}

// The usual sheet: a GitHub job reads its SharePoint link every 10 minutes into reefer.json (.github/workflows/reefer.yml),
// because a browser may not read SharePoint files from another site.
const GH='https://api.github.com/repos/masterschedule/km-reefer/',when=t=>new Date(t).toLocaleString('en-CA',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
async function usualSheet(now){if(now)try{const r=await fetch(GH+'contents/reefer.json',{cache:'no-store',headers:{Accept:'application/vnd.github.raw+json'},signal:AbortSignal.timeout(8000)});if(r.ok)return await r.json()}catch(e){}
 try{const r=await fetch('reefer.json',{cache:'no-cache',signal:AbortSignal.timeout(8000)});return r.ok?await r.json():null}catch(e){return null}}
async function lastRead(){try{const r=await fetch(GH+'actions/workflows/reefer.yml/runs?status=completed&per_page=10',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)return null;const w=(await r.json()).workflow_runs,g=w.find(x=>x.conclusion==='success');return {ok:w[0]?.conclusion==='success',at:g?.updated_at}}catch(e){return null}}
async function checkReefer(){pending=null;show('Check reefer hours','<p>Getting the usual sheet…</p>');const [s,run]=await Promise.all([usualSheet(1),lastRead()]);if(!dlg.open)return;
 if(!s)return askSheet('The usual sheet could not be reached. Try again in a minute, or choose a file.');report({odd:[],...s},run||{})}
const pickBtn=(l,c=' main')=>`<label class="btn${c}">${l}<input type="file" id="isheet" accept=".xlsx,.xlsm" class="fi"></label>`;
const linkRow=()=>{let l='';try{l=localStorage.getItem('reefer_link')||''}catch(e){}return `<button class="btn" id="iopen">Open the sheet online</button>${l?' <button class="btn" id="irelink">Change link</button>':''}`};
function askSheet(note){show('Check reefer hours',`<p>${esc(note)}</p><p><button class="btn main" id="iusual">Use the usual sheet</button> ${pickBtn('Choose a file','')} ${linkRow()}</p>`)}
async function readSheet(file){show('Check reefer hours','<p>Reading the file…</p>');
 try{const s=await KMR.readReefer(new Uint8Array(await file.arrayBuffer()));if(!s.modified)s.modified=new Date(file.lastModified).toISOString();report(s,null)}catch(e){askSheet(e.message)}}
// run = when the usual link was last read; null when the person chose a file.
function report(s,run){
  const known=new Set(D.units.map(u=>u.id)),strange=[...new Set([...Object.keys(s.h),...Object.keys(s.notes)])].filter(x=>!known.has(x)),older=D.reeferModified&&s.modified<D.reeferModified;
  const add=[],chg=[],gone=[];for(const u of D.units){const w=Object.fromEntries(u.hr.map(x=>[x[0],x[1]])),n=s.h[u.id]||{};
   for(const d of new Set([...Object.keys(w),...Object.keys(n)])){if(w[d]==null)add.push([u.id,d,n[d]]);else if(n[d]==null)gone.push([u.id,d,w[d]]);else if(w[d]!==n[d])chg.push([u.id,d,w[d],n[d]])}}
  const newDates=s.dates.filter(d=>!D.reeferDates.includes(d)),notesCh=D.units.some(u=>JSON.stringify(u.notes)!==JSON.stringify(s.notes[u.id]||{}));
  // the last reading day, checked against the others
  const L=s.dates.at(-1),P=s.dates.at(-2),odd=[],blank=[],seen={};
  for(const u of D.units){const v=s.h[u.id]?.[L];if(v!=null)(seen[v]??=[]).push(u.id)}
  for(const u of D.units){const R=KMR.hourRows(s.h[u.id]),i=R.findIndex(x=>x[0]===L),x=R[i];
   if(!x){if(!s.notes[u.id]?.[L]&&s.h[u.id]?.[P]!=null)blank.push(u.id);continue}
   const p=prevGood(u,R,i),twin=seen[x[1]].filter(z=>z!==u.id),why=[];
   if(x[3])why.push(p?(x[1]<p[1]?'Lower than before':`Up ${nf(x[1]-p[1])} h in ${plural(KMR.days(p[0],L),'day')}`):'Does not fit the other readings');if(twin.length)why.push('Same number as '+twin.join(', '));
   if(why.length)odd.push([u.id,nf(x[1]),p?`${nf(p[1])} (${fd(p[0])})`:'',why.join('. ')])}
  const any=add.length||chg.length||gone.length||newDates.length||notesCh;pending=!run&&any&&!older?{reefer:{h:s.h,notes:s.notes,dates:s.dates,modified:s.modified}}:null;
  if(run&&any&&!older){applyReefer(s);stamp();render()}
  show('Check reefer hours',`<p>Newest readings: <b>${fd(L,1)}</b>. Sheet last saved: <b>${when(s.modified)}</b></p>
  ${run?`<p class="sub">From the usual link${run.at?` (last read ${when(run.at)})`:''}.</p>${run.ok===false?'<p class="bad">The last try to read the link failed. These are the hours from the last good one.</p>':''}`:'<p class="sub">From the file you chose.</p>'}
  <p>${older?(run?'The page is already using a newer copy, from a file someone saved.':'This copy is older than the one the page already uses, so it cannot be saved.'):any?`${run?'Just added':'New in this file'}: <b>${plural(add.length,'reading')}</b>${newDates.length?` (new date${newDates.length>1?'s':''} ${newDates.map(d=>fd(d)).join(', ')})`:''}${chg.length?`, <b>${nf(chg.length)} changed</b>`:''}${gone.length?`, <b>${nf(gone.length)} removed</b>`:''}${!add.length&&!chg.length&&!gone.length&&!newDates.length?', and some notes changed':''}.`:'The dashboard has everything in this sheet.'}</p>
  ${chg.length||gone.length?tbl(['Unit','Date','Was','Now'],[...chg.map(x=>[x[0],fd(x[1],1),nf(x[2]),nf(x[3])]),...gone.map(x=>[x[0],fd(x[1],1),nf(x[2]),'blank'])]):''}
  <h3>Check these for ${fd(L)} (${odd.length})</h3>${odd.length?tbl(['Unit','Reading','Good reading before','Why'],odd):'<p class="sub">Every reading fits.</p>'}
  ${blank.length?`<h3>No reading on ${fd(L)} (${blank.length})</h3><p>${blank.join(', ')}</p>`:''}
  ${strange.length?`<h3>Not on the fleet list</h3><p>${esc(strange.join(', '))}. These are left out.</p>`:''}
  ${s.odd.length?`<h3>Dates that could not be read</h3><p>${esc(s.odd.join(', '))}. Those columns are left out.</p>`:''}
  ${pending?saveBtn('Save to the dashboard'):''}<p style="margin:14px 0 0">${pickBtn('Choose a file instead','')} ${run?'':'<button class="btn" id="iusual">Use the usual sheet</button> '}${linkRow()}</p>`)}
// The sheet's link lets anyone who has it open the sheet, so it is never put in this public page. Each browser keeps its own copy.
function openSheet(change){let l='';try{l=localStorage.getItem('reefer_link')||''}catch(e){}if(l&&!change){open(l,'_blank','noopener');return}
 $('isign').innerHTML=`<form id="ilink" class="iform"><label for="ilinkv">Paste the sheet's SharePoint link</label><input id="ilinkv" type="url" required placeholder="https://…sharepoint.com/…"><button class="btn main">Open</button><p class="sub">Kept in this browser only. It is not put on the public page.</p></form>`;$('ilinkv').focus()}

const passForm=()=>{$('isign').innerHTML=`<form id="ipassf" class="iform"><label for="ipass">Fleet team password</label><input id="ipass" type="password" autocomplete="current-password" required><button class="btn main">Sign in and save</button><p class="sub">The same password as the fleet site. You stay signed in on this browser.</p></form>`;$('ipass').focus()};
async function save(){const p=pending,b=$('isave');if(!p)return;b.disabled=true;b.textContent='Saving…';say('');
 try{if(!await connectFleet()){b.hidden=true;passForm();return}
  if(p.check){D.checked=await saveChecked(p);pending=null;findOff();render(1);if(dlg.open)dlg.close();return}
  const at=await saveShared(p);if(p.km)applyKm(p.km);else if(p.report)D.report={...p.report,...D.report};else applyReefer(p.reefer);D.built=at;pending=null;stamp();render();
  show('Saved',`<p>${p.report?`The truck report is on the dashboard for ${Object.keys(p.report).sort().map(d=>fd(d)).join(', ')}. See it at the bottom of Daily KM.`:p.km?`The KM chat is on the dashboard, up to ${fd(D.posted,1)}.`:`The reefer hours are on the dashboard, up to ${fd(D.reeferDates.at(-1),1)}.`} Others see it when they open or reload the page.</p>`)
 }catch(e){b.hidden=false;b.disabled=false;b.textContent=p.check?'Try again':'Save to the dashboard';say(e.code==='permission-denied'?'This sign-in is not allowed to save. Ask whoever manages the fleet site.':/unavailable|network/.test(e.code||'')?'Not saved. Check your internet connection and try again.':'Not saved. '+e.message)}}

// Checked and Undo on the Numbers to check tab. Saves at once when already signed in, else asks for the password first.
async function mark(keys,on,btn){pending={check:keys,on};const was=btn.textContent;btn.disabled=true;btn.textContent='Saving…';
 try{if(await connectFleet()){D.checked=await saveChecked(pending);pending=null;findOff();render(1);return}}catch(e){btn.disabled=false;btn.textContent=was;show('Not saved',`<p>${/unavailable|network/.test(e.code||'')||/internet/.test(e.message)?'Check your internet connection and try again.':esc(e.message)}</p>`);return}
 btn.disabled=false;btn.textContent=was;show('Sign in to save',`<p>${on?'Marking a number as checked':'Undoing this'} changes it for everyone who opens this page.</p><button class="btn main" id="isave" hidden>Save</button>`);passForm()}
function askOld(){const U=pick(),L=D.off.filter(o=>U.includes(o.u)&&gap(o.d,D.to)>29);pending={check:L.map(offKey),on:1};show('Mark older ones checked',`<p>This marks <b>${plural(L.length,'number')}</b> from before ${fd(new Date(T(D.to)-29*DAY).toISOString().slice(0,10),1)} as checked. The numbers stay in the tables. You can undo them one at a time under Checked.</p>${saveBtn('Mark them checked')}`)}
addEventListener('click',e=>{const t=e.target.closest('button');if(!t||!D)return;if(t.dataset.check)return mark([t.dataset.check],!!t.dataset.on,t);if('checkold'in t.dataset)return askOld();({bchat:askChat,breport:()=>askReport(),breefer:checkReefer,iusual:checkReefer,iopen:()=>openSheet(),irelink:()=>openSheet(1),isave:save})[t.id]?.()});
addEventListener('change',e=>{if(e.target.classList.contains('rday')){repFiles[+e.target.dataset.i].day=e.target.value||null;return reportCheck()}const f=e.target.files?.[0];if(!f)return;if(e.target.id==='ichat')readChat(f);if(e.target.id==='irep')readReports([...e.target.files]);if(e.target.id==='isheet')readSheet(f)});
addEventListener('submit',async e=>{e.preventDefault();
 if(e.target.id==='ilink'){const l=$('ilinkv').value.trim();if(!/^https:\/\/[^/]+\.sharepoint\.com\//i.test(l))return say('That is not a SharePoint link.');try{localStorage.setItem('reefer_link',l)}catch(x){}say('');$('isign').innerHTML='';open(l,'_blank','noopener')}
 if(e.target.id==='ipassf'){const b=e.target.querySelector('button');b.disabled=true;say('');try{await fb.auth.signInWithEmailAndPassword(window.FLEET_TEAM_EMAIL,$('ipass').value);$('isign').innerHTML='';$('isave').hidden=false;await save()}catch(x){b.disabled=false;say(/password|credential/.test(x.code||'')?'That password is not right.':/too-many/.test(x.code||'')?'Too many tries. Wait a few minutes and try again.':'Could not sign in. Check your internet connection and try again.')}}});
