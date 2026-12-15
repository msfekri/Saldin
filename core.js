const $=id=>document.getElementById(id);
const PREFS_KEY="jozveh_device_prefs_v1",LAST_ACTIVE_KEY="jozveh_last_active_v1",AUTH_FLAG_KEY="jozveh_authed_v1",CATALOG_LS_KEY="jozveh_catalog_ls_v1",AI_USAGE_KEY="jozveh_ai_usage_v1",AI_CAPS_KEY="jozveh_ai_caps_v1";
const SESSION_TTL_MS=7*24*60*60*1000,DEFAULT_CAPS={"gemini-4-hydrogen":20,"gemini-3.8-flash":20,"gemini-3.5-flash-lite":500,"gemini-2.5-flash":20};

let sb=null,offDB=null,offMap=new Map(),memAud={},isOfflineMode=false;
let state={courses:[],prefs:{font:"Vazirmatn,Tahoma,sans-serif",size:15,theme:"light",speed:1,offlineLimitGB:10}};
let curCid=null,curSid=null,pendingAud=null,dirFiles={jsons:[],audios:[]};
let gdMode="existing",gdTargetType="session",gdTargetSid=null,gdDocsCache=[];
let aiTargetSid=null,aiPendingFile=null,aiRunning=false,aiAbort=false,bgUploads=new Map();
let userScrollUntil=0,lastScrolledEl=null,wasPaused=false,dragIdx=null,curSpeed=1;
const speeds=[1,1.25,1.5,2,0.75];

const esc=s=>String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const toSec=t=>{if(typeof t==="number")return t;const p=String(t||0).split(":").map(Number);return p.length===3?p[0]*3600+p[1]*60+p[2]:p.length===2?p[0]*60+p[1]:Number(t)||0};
const fmt=s=>{s=Math.floor(s);return String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0")};
const uid=()=>"id_"+Math.random().toString(36).slice(2,9);
const fmtBytes=b=>{b=Number(b)||0;return b<1024?b+" بایت":b<1048576?(b/1024).toFixed(1)+" کیلوبایت":b<1073741824?(b/1048576).toFixed(1)+" مگابایت":(b/1073741824).toFixed(2)+" گیگابایت"};
const withTimeout=(p,ms)=>Promise.race([p,new Promise((_,rej)=>setTimeout(()=>rej(new Error("timeout")),ms))]);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

function showToast(msg){const t=$("toast");t.textContent=msg;t.classList.remove("hide");clearTimeout(t._tm);t._tm=setTimeout(()=>t.classList.add("hide"),3200)}
function touchSessionActivity(){
  const now=Date.now();
  try{localStorage.setItem(LAST_ACTIVE_KEY,String(now));localStorage.setItem(AUTH_FLAG_KEY,"1")}catch(e){}
  offPut("meta","lastActive",now).catch(()=>{});offPut("meta","authed",true).catch(()=>{});
}

function openOffDB(){
  return new Promise(res=>{
    try{
      const r=indexedDB.open("JozvehOfflineDB",1);
      r.onupgradeneeded=e=>{const d=e.target.result;if(!d.objectStoreNames.contains("sessions"))d.createObjectStore("sessions",{keyPath:"id"});if(!d.objectStoreNames.contains("audios"))d.createObjectStore("audios");if(!d.objectStoreNames.contains("meta"))d.createObjectStore("meta")};
      r.onsuccess=()=>{
        offDB=r.result;
        offDB.onclose=()=>{offDB=null};
        offDB.onversionchange=()=>{try{offDB.close()}catch(e){}offDB=null};
        res(offDB);
      };
      r.onerror=()=>res(null);
    }catch(e){res(null)}
  });
}
async function ensureOffDB(){return offDB?offDB:await openOffDB()}
async function idbRun(st,mode,fn,fallback){
  for(let attempt=0;attempt<2;attempt++){
    const db=await ensureOffDB();
    if(!db)return fallback;
    try{
      return await new Promise((res,rej)=>{
        const tx=db.transaction(st,mode),os=tx.objectStore(st);
        const req=fn(os);
        if(req){req.onsuccess=()=>res(req.result);req.onerror=()=>rej(req.error)}
        else{tx.oncomplete=()=>res(true);tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error)}
      });
    }catch(e){
      offDB=null;
      if(attempt===0)continue;
      return fallback;
    }
  }
  return fallback;
}
const offGet=(st,k)=>idbRun(st,"readonly",os=>os.get(k),null);
const offGetAll=st=>idbRun(st,"readonly",os=>os.getAll(),[]);
const offPut=(st,k,v)=>idbRun(st,"readwrite",os=>{k!==null?os.put(v,k):os.put(v);return null},false);
const offDel=(st,k)=>idbRun(st,"readwrite",os=>{os.delete(k);return null},false);
const offClear=st=>idbRun(st,"readwrite",os=>{os.clear();return null},false);

async function refreshOffMap(){const list=await offGetAll("sessions");offMap=new Map();list.forEach(x=>offMap.set(x.id,x))}
function getUsedOffBytes(){let sum=0;offMap.forEach(x=>sum+=(x.total_bytes||0));return sum}
function setOfflineBanner(on){isOfflineMode=!!on;$("offBan").classList.toggle("hide",!on)}
function setBusy(on,msg){$("busyMsg").textContent=msg||"در حال ارتباط با سرور...";$("busyOv").classList.toggle("open",!!on)}
function fmtRich(t){return String(t||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\*\*(.+?)\*\*/g,"<b>$1</b>").replace(/(﴿[^﴾]+﴾)/g,'<span class="qur">$1</span>').replace(/(\[[^\]]+\])/g,'<span class="brk">$1</span>').replace(/\n/g,"<br>")}
function scrollInside(box,el){if(!box||!el)return;const rE=el.getBoundingClientRect(),rB=box.getBoundingClientRect();box.scrollBy({top:(rE.top-rB.top)-(rB.height/2)+(rE.height/2),behavior:"smooth"})}
function pauseAutoScroll(){userScrollUntil=Date.now()+5000;wasPaused=true}
["wheel","touchstart","pointerdown"].forEach(ev=>$("b0").addEventListener(ev,pauseAutoScroll,{passive:true}));

const aud=$("aud");
["loadedmetadata","canplay","play","playing"].forEach(ev=>aud.addEventListener(ev,()=>{if(Math.abs(aud.playbackRate-curSpeed)>0.01)aud.playbackRate=curSpeed}));
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&typeof clearHL==="function")clearHL()});

function loadPrefs(){
  try{const p=JSON.parse(localStorage.getItem(PREFS_KEY)||"null");if(p)state.prefs={...state.prefs,...p}}catch(e){}
  curSpeed=Number(state.prefs.speed)||1;$("spdBtn").textContent=curSpeed+"x";syncPrefUI();applyPrefs(true);
}
function savePrefs(){try{localStorage.setItem(PREFS_KEY,JSON.stringify(state.prefs))}catch(e){}}
function syncPrefUI(){
  const p=state.prefs,opts=[...$("fntSel").options].map(o=>o.value);
  if(opts.includes(p.font))$("fntSel").value=p.font;else{$("fntSel").value="custom";$("fntCustom").classList.remove("hide");$("fntCustom").value=p.font}
  $("fsRange").value=p.size||15;$("thmSel").value=p.theme||"light";
}
function applyPrefs(noSave){
  const isC=$("fntSel").value==="custom";$("fntCustom").classList.toggle("hide",!isC);
  const f=isC?($("fntCustom").value||"Tahoma"):$("fntSel").value,s=Number($("fsRange").value)||15,th=$("thmSel").value||"light";
  document.documentElement.style.setProperty("--fnt",f);document.documentElement.style.setProperty("--fs",s+"px");document.documentElement.setAttribute("data-theme",th);
  $("fsVal").textContent=s+"px";state.prefs={...state.prefs,font:f,size:s,theme:th,speed:curSpeed};if(!noSave)savePrefs();
}
function openFontMod(){$("fontMod").classList.add("open")}
function closeM(id){$(id).classList.remove("open")}

function showView(v){
  const authed=(v!=="auth");
  $("authView").classList.toggle("hide",authed);$("homeView").classList.toggle("hide",v!=="home");$("courseView").classList.toggle("hide",v!=="course");$("workView").classList.toggle("hide",v!=="work");
  $("backBtn").classList.toggle("hide",v==="home"||v==="auth");$("syncBtn").classList.toggle("hide",!authed);$("offMgrBtn").classList.toggle("hide",!authed);
  $("dirLbl").classList.toggle("hide",!authed);$("backupBtn").classList.toggle("hide",!authed);$("logoutBtn").classList.toggle("hide",!authed);
  document.body.classList.toggle("ws-hdr",v==="work");
  if(v==="home"||v==="auth"){$("hdrTitle").textContent="📚 آرشیو کورس‌های صوتی";$("hdrSub").textContent="";aud.pause()}
}
function goBack(){if(!$("workView").classList.contains("hide")){aud.pause();openCourse(curCid);return}showView("home");renderHome()}

async function init(){
  if("serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js").catch(()=>{});
  loadPrefs();await openOffDB();await refreshOffMap();
  window.addEventListener("online",()=>{setOfflineBanner(false);bgUploads.forEach(u=>{if(!u.userPaused&&u.status==="waiting"&&u.tus)u.tus.start()})});
  window.addEventListener("offline",()=>setOfflineBanner(true));

  if(typeof SUPABASE_URL==="undefined"||!SUPABASE_URL.startsWith("http")||SUPABASE_KEY.includes("PASTE_")){$("cfgWarn").classList.remove("hide");showView("auth");return}
  sb=supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true}});

  const lsAuthed=localStorage.getItem(AUTH_FLAG_KEY)==="1",dbAuthed=await offGet("meta","authed"),wasAuthed=lsAuthed||!!dbAuthed;
  const lastActive=Number(localStorage.getItem(LAST_ACTIVE_KEY)||0)||(await offGet("meta","lastActive"))||0;

  if(wasAuthed&&lastActive&&(Date.now()-lastActive>SESSION_TTL_MS)){
    await offPut("meta","authed",false);try{localStorage.removeItem(AUTH_FLAG_KEY);localStorage.removeItem(LAST_ACTIVE_KEY)}catch(e){}
    try{await sb.auth.signOut()}catch(e){}
    $("loginErr").textContent="نشست شما پس از ۷ روز عدم فعالیت منقضی شد؛ لطفاً دوباره وارد شوید.";$("loginErr").classList.remove("hide");
    showView("auth");return;
  }

  if(wasAuthed){
    touchSessionActivity();await loadOfflineCatalog();setOfflineBanner(!navigator.onLine);renderHome();
    if(navigator.onLine){
      withTimeout((async()=>{
        const {data:{session}}=await sb.auth.getSession();
        if(session){
          await loadAll();setOfflineBanner(false);
          if(!$("homeView").classList.contains("hide"))renderHome();else if(!$("courseView").classList.contains("hide")&&curCid)openCourse(curCid);
        }
      })(),8000).catch(()=>{if(!navigator.onLine)setOfflineBanner(true)});
    }
    return;
  }

  setBusy(true,"در حال بررسی ورود...");
  try{
    const {data:{session}}=await withTimeout(sb.auth.getSession(),8000);
    if(session){touchSessionActivity();await loadAll();setOfflineBanner(false);renderHome()}else showView("auth");
  }catch(e){showView("auth")}finally{setBusy(false)}
}

async function doLogin(e){
  e.preventDefault();if(!sb)return alert("ابتدا فایل config.js را پر کنید.");
  $("loginErr").classList.add("hide");$("loginBtn").disabled=true;$("loginBtn").textContent="در حال ورود...";
  try{
    const {error}=await sb.auth.signInWithPassword({email:$("loginEmail").value.trim(),password:$("loginPass").value});
    if(error)throw new Error("ایمیل یا رمز اشتباه است: "+error.message);
    touchSessionActivity();await loadAll();setOfflineBanner(false);renderHome();
  }catch(err){$("loginErr").textContent="خطا: "+(err.message||"مشکل در ورود");$("loginErr").classList.remove("hide")}
  finally{$("loginBtn").disabled=false;$("loginBtn").textContent="ورود به سامانه"}
}

async function doLogout(){
  if(sb&&navigator.onLine){try{await sb.auth.signOut()}catch(e){}}
  await offPut("meta","authed",false);try{localStorage.removeItem(AUTH_FLAG_KEY);localStorage.removeItem(LAST_ACTIVE_KEY)}catch(e){}
  state.courses=[];curCid=null;curSid=null;aud.pause();aud.removeAttribute("src");aud.load();setOfflineBanner(false);showView("auth");
}

async function syncServer(){
  if(!navigator.onLine){alert("برای همگام‌سازی باید اینترنت وصل باشد.");return}
  setBusy(true,"در حال بروزرسانی از سرور...");
  try{
    touchSessionActivity();if("serviceWorker" in navigator)navigator.serviceWorker.getRegistration().then(r=>r&&r.update()).catch(()=>{});
    const {data:{session}}=await sb.auth.getSession();
    if(!session){const r=await sb.auth.refreshSession();if(r.error)throw new Error("نشست منقضی شده؛ لطفاً خارج و دوباره وارد شوید.")}
    await loadAll();setOfflineBanner(false);
    if(!$("courseView").classList.contains("hide")&&curCid)openCourse(curCid);
    else if(!$("workView").classList.contains("hide")&&curSid)openWork(curSid);else renderHome();
    showToast("✅ با سرور بروزرسانی شد");
  }catch(e){alert("خطا در بروزرسانی:\n"+e.message)}finally{setBusy(false)}
}

async function loadAll(){
  const [{data:cs,error:ce},{data:ss,error:se}]=await Promise.all([
    sb.from("courses").select("id,title,sort_order").order("sort_order",{ascending:true}),
    sb.from("sessions").select("id,course_id,title,sort_order,aud_name,aud_path,seg_count").order("sort_order",{ascending:true})
  ]);
  if(ce)throw ce;if(se)throw se;
  const map=new Map();(cs||[]).forEach(c=>map.set(c.id,{...c,sessions:[]}));(ss||[]).forEach(s=>{if(map.has(s.course_id))map.get(s.course_id).sessions.push(s)});
  state.courses=[...map.values()];
  await offPut("meta","catalog",{courses:state.courses,saved_at:Date.now()});
  try{localStorage.setItem(CATALOG_LS_KEY,JSON.stringify(state.courses))}catch(e){}
}

async function loadOfflineCatalog(){
  const cat=await offGet("meta","catalog");if(cat&&Array.isArray(cat.courses)&&cat.courses.length){state.courses=cat.courses;return}
  try{const ls=JSON.parse(localStorage.getItem(CATALOG_LS_KEY)||"null");if(Array.isArray(ls)&&ls.length){state.courses=ls;return}}catch(e){}
  const map=new Map();offMap.forEach(s=>{if(!map.has(s.course_id))map.set(s.course_id,{id:s.course_id,title:s.course_title||"کورس آفلاین",sort_order:0,sessions:[]});map.get(s.course_id).sessions.push(s)});
  state.courses=[...map.values()];
}

async function addCourse(){
  const t=prompt("نام کورس جدید را وارد کنید:");if(!t||!t.trim())return;setBusy(true,"در حال ساخت کورس...");
  try{const nc={id:uid(),title:t.trim(),sort_order:state.courses.length};const {error}=await sb.from("courses").insert(nc);if(error)throw error;state.courses.push({...nc,sessions:[]});await offPut("meta","catalog",{courses:state.courses,saved_at:Date.now()});renderHome()}
  catch(e){alert("خطا: "+e.message)}finally{setBusy(false)}
}
async function renameCourse(id,ev){
  ev.stopPropagation();const c=state.courses.find(x=>x.id===id);if(!c)return;const t=prompt("عنوان جدید کورس:",c.title);if(!t||!t.trim())return;setBusy(true,"در حال ذخیره...");
  try{const {error}=await sb.from("courses").update({title:t.trim()}).eq("id",id);if(error)throw error;c.title=t.trim();renderHome()}catch(e){alert("خطا: "+e.message)}finally{setBusy(false)}
}
async function saveCourseOrder(){const rows=state.courses.map((c,i)=>({id:c.id,title:c.title,sort_order:i}));if(rows.length){const {error}=await sb.from("courses").upsert(rows);if(error)alert("خطا: "+error.message)}}
function moveCourse(idx,dir,ev){ev.stopPropagation();const ni=idx+dir;if(ni<0||ni>=state.courses.length)return;const [it]=state.courses.splice(idx,1);state.courses.splice(ni,0,it);renderHome();saveCourseOrder()}
async function delCourse(id,ev){
  ev.stopPropagation();if(!confirm("این کورس و تمام جلسات و صوت‌هایش حذف شود؟"))return;setBusy(true,"در حال حذف...");
  try{
    const c=state.courses.find(x=>x.id===id),paths=(c?.sessions||[]).map(s=>s.aud_path).filter(Boolean);
    if(paths.length)await sb.storage.from("audios").remove(paths);
    const {error}=await sb.from("courses").delete().eq("id",id);if(error)throw error;
    for(const s of (c?.sessions||[]))await removeSesOff(s.id,true);await refreshOffMap();
    state.courses=state.courses.filter(x=>x.id!==id);renderHome();
  }catch(e){alert("خطا: "+e.message)}finally{setBusy(false)}
}
async function exportCourse(cid,ev){
  ev.stopPropagation();const c=state.courses.find(x=>x.id===cid);if(!c)return;setBusy(true,"در حال خروجی...");
  try{
    const {data:ss,error}=await sb.from("sessions").select("title,aud_name,data").eq("course_id",cid).order("sort_order");if(error)throw error;
    const blob=new Blob([JSON.stringify({format:"jozveh-course-v1",title:c.title,sessions:(ss||[]).map(s=>({title:s.title,audName:s.aud_name,data:s.data}))},null,2)],{type:"application/json"});
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=(c.title||"course").replace(/[\\/:*?"<>|]/g,"_")+".json";a.click();
  }catch(e){alert("خطا: "+e.message)}finally{setBusy(false)}
}
async function exportBackup(){
  setBusy(true,"در حال تهیه بکاپ...");
  try{
    const {data:ss,error}=await sb.from("sessions").select("*").order("sort_order");if(error)throw error;
    const out=state.courses.map(c=>({title:c.title,sessions:(ss||[]).filter(s=>s.course_id===c.id).map(s=>({title:s.title,audName:s.aud_name,data:s.data}))}));
    const blob=new Blob([JSON.stringify({format:"jozveh-archive-v1",courses:out},null,2)],{type:"application/json"});
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="jozveh-backup.json";a.click();
  }catch(e){alert("خطا: "+e.message)}finally{setBusy(false)}
}

$("impCourseIn").onchange=async e=>{
  const f=e.target.files[0];if(!f)return;setBusy(true,"در حال ایمپورت کورس...");
  try{
    const p=JSON.parse(await f.text());let list=[];
    if(Array.isArray(p.courses))list=p.courses;else if(Array.isArray(p.sessions))list=[{title:p.title||f.name.replace(/\.json$/i,""),sessions:p.sessions}];
    else if(Array.isArray(p.segments))list=[{title:p.title||f.name.replace(/\.json$/i,""),sessions:[{title:p.title||"جلسه ۱",audName:"",data:{segments:p.segments,notes:p.notes||[],summary:p.summary||[]}}]}];
    else throw new Error("فرمت فایل معتبر نیست");
    for(const item of list){
      const cid=uid(),nc={id:cid,title:item.title||"کورس",sort_order:state.courses.length};
      const {error:ce}=await sb.from("courses").insert(nc);if(ce)throw ce;
      const rows=(item.sessions||[]).map((s,idx)=>{const d=s.data||{segments:[],notes:[],summary:[]};return{id:uid(),course_id:cid,title:s.title||`جلسه ${idx+1}`,sort_order:idx,aud_name:"",aud_path:"",seg_count:(d.segments||[]).length,data:d}});
      if(rows.length){const {error:se}=await sb.from("sessions").insert(rows);if(se)throw se}
      state.courses.push({...nc,sessions:rows});
    }
    renderHome();
  }catch(err){alert("خطا:\n"+err.message)}finally{setBusy(false);e.target.value=""}
};

function renderHome(){
  showView("home");const g=$("courseGrid");g.innerHTML="";
  if(!state.courses.length){g.innerHTML='<div class="ccard">هنوز کورسی نساخته‌اید.</div>';return}
  state.courses.forEach((c,idx)=>{
    const offCnt=c.sessions.filter(s=>offMap.has(s.id)).length,d=document.createElement("div");d.className="ccard";d.style.cursor="pointer";d.draggable=true;
    d.ondragstart=ev=>{dragIdx=idx;ev.dataTransfer.effectAllowed="move"};d.ondragover=ev=>{ev.preventDefault();d.classList.add("over")};d.ondragleave=()=>d.classList.remove("over");
    d.ondrop=ev=>{ev.preventDefault();d.classList.remove("over");if(dragIdx!==null&&dragIdx!==idx){const [it]=state.courses.splice(dragIdx,1);state.courses.splice(idx,0,it);renderHome();saveCourseOrder()}dragIdx=null};
    d.innerHTML=`<div class="row" style="justify-content:space-between"><strong>${esc(c.title)}</strong><div class="row"><button class="ico" onclick="moveCourse(${idx},-1,event)">▲</button><button class="ico" onclick="moveCourse(${idx},1,event)">▼</button><button class="ico" onclick="renameCourse('${c.id}',event)">✏️</button></div></div><small style="color:var(--mut)">تعداد جلسات: ${c.sessions.length}${offCnt?` (${offCnt} آفلاین)`:""}</small><div class="row" style="justify-content:space-between;margin-top:4px"><button class="pri">ورود به کورس</button><div class="row"><button class="ico" onclick="exportCourse('${c.id}',event)">📤</button><button class="ico dan" onclick="delCourse('${c.id}',event)">حذف</button></div></div>`;
    d.onclick=()=>openCourse(c.id);g.appendChild(d);
  });
}

function openCourse(cid){touchSessionActivity();curCid=cid;const c=state.courses.find(x=>x.id===cid);if(!c)return renderHome();showView("course");$("hdrTitle").textContent="📖 "+c.title;$("hdrSub").textContent=c.sessions.length+" جلسه";cTab(0);renderSessions(c)}
function cTab(i){$("ct0").classList.toggle("act",i===0);$("ct1").classList.toggle("act",i===1);$("cPane0").classList.toggle("hide",i!==0);$("cPane1").classList.toggle("hide",i!==1)}
