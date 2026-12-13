function normAudioMime(file){
  const m=(file.type||"").toLowerCase(),n=file.name.toLowerCase();
  if(m==="audio/x-m4a"||m==="audio/m4a"||n.endsWith(".m4a"))return "audio/mp4";
  if(m==="audio/mp3"||n.endsWith(".mp3"))return "audio/mpeg";
  if(m&&m.startsWith("audio/"))return m;if(n.endsWith(".wav"))return "audio/wav";if(n.endsWith(".ogg"))return "audio/ogg";return "audio/mpeg";
}

function renderUpDock(){
  const dock=$("upDock");dock.innerHTML="";
  bgUploads.forEach(u=>{
    const card=document.createElement("div");card.className="up-card";const pct=u.total?Math.round((u.uploaded/u.total)*100):0;
    let btns=u.status==="done"||u.status==="error"?`<button class="ico" onclick="dismissBgUp('${u.id}')">✖ بستن</button>`:u.userPaused?`<button class="ico pri" onclick="resumeBgUp('${u.id}')">▶ ادامه</button><button class="ico dan" onclick="cancelBgUp('${u.id}')">✖ لغو</button>`:`<button class="ico" onclick="pauseBgUp('${u.id}')">⏸ مکث</button><button class="ico dan" onclick="cancelBgUp('${u.id}')">✖ لغو</button>`;
    card.innerHTML=`<div class="row" style="justify-content:space-between"><strong>🎵 ${esc(u.sesTitle)}</strong><span>${pct}%</span></div><div class="pbar"><div class="pfill" style="width:${pct}%"></div></div><div class="row" style="justify-content:space-between"><small style="color:var(--mut)">${esc(u.msg)} (${fmtBytes(u.uploaded)} / ${fmtBytes(u.total)})</small><div class="row">${btns}</div></div>`;
    dock.appendChild(card);
  });
}
function pauseBgUp(id){const u=bgUploads.get(id);if(!u||!u.tus)return;u.userPaused=true;u.status="paused";u.msg="متوقف شده";u.tus.abort();renderUpDock()}
function resumeBgUp(id){const u=bgUploads.get(id);if(!u||!u.tus)return;u.userPaused=false;u.status="uploading";u.msg="در حال ادامه آپلود...";u.tus.start();renderUpDock()}
function cancelBgUp(id){const u=bgUploads.get(id);if(!u)return;u.cancelled=true;if(u.tus){try{u.tus.abort(true)}catch(e){}}bgUploads.delete(id);renderUpDock();if(u.reject)u.reject(new Error("آپلود لغو شد."))}
function dismissBgUp(id){bgUploads.delete(id);renderUpDock()}

function startBgAudioUpload(cid,sid,sesTitle,file,oldPath,onDone){
  if(file.size>50*1024*1024){const err=new Error("حجم فایل صوتی بیشتر از ۵۰ مگابایت است.");alert(err.message);return Promise.reject(err)}
  const ext=(file.name.split(".").pop()||"mp3").toLowerCase().replace(/[^a-z0-9]/g,"")||"mp3",path=`${cid}/${sid}.${ext}`,contentType=normAudioMime(file),upId=uid();
  return new Promise(async (resolve,reject)=>{
    try{
      const {data:{session}}=await sb.auth.getSession();if(!session)throw new Error("لطفاً دوباره وارد حساب شوید.");
      const rec={id:upId,sesTitle:sesTitle||file.name,uploaded:0,total:file.size,status:"uploading",msg:"در حال ارسال...",userPaused:false,cancelled:false,tus:null,reject};
      bgUploads.set(upId,rec);renderUpDock();
      const finishSuccess=async()=>{
        if(oldPath&&oldPath!==path)await sb.storage.from("audios").remove([oldPath]).catch(()=>{});
        const {error:dbErr}=await sb.from("sessions").update({aud_name:file.name,aud_path:path}).eq("id",sid);if(dbErr)throw dbErr;
        const c=state.courses.find(x=>x.id===cid),s=c?.sessions.find(x=>x.id===sid);if(s){s.aud_name=file.name;s.aud_path=path}
        rec.status="done";rec.uploaded=file.size;rec.msg="تکمیل شد ✅";renderUpDock();
        setTimeout(()=>{if(bgUploads.get(upId)?.status==="done")dismissBgUp(upId)},6000);
        if(onDone)await onDone(path,file.name);resolve(path);
      };
      if(typeof tus!=="undefined"&&tus.Upload){
        const upload=new tus.Upload(file,{
          endpoint:SUPABASE_URL.replace(/\/+$/,"")+"/storage/v1/upload/resumable",
          retryDelays:[0,2000,4000,8000,15000,30000,60000],
          headers:{authorization:`Bearer ${session.access_token}`,apikey:SUPABASE_KEY,"x-upsert":"true"},
          uploadDataDuringCreation:true,removeFingerprintOnSuccess:true,chunkSize:6*1024*1024,
          metadata:{bucketName:"audios",objectName:path,contentType,cacheControl:"3600"},
          onProgress:(up,tot)=>{rec.uploaded=up;rec.total=tot;rec.msg="در حال آپلود";renderUpDock()},
          onShouldRetry:(err,ra)=>{if(rec.userPaused||rec.cancelled)return false;rec.status="waiting";rec.msg=`قطعی شبکه — تلاش (${ra+1})...`;renderUpDock();return true},
          onError:err=>{if(rec.userPaused||rec.cancelled)return;rec.status="error";rec.msg="خطا: "+(err.message||"ناموفق");renderUpDock();reject(err)},
          onSuccess:async()=>{try{await finishSuccess()}catch(e){rec.status="error";rec.msg=e.message;renderUpDock();reject(e)}}
        });
        rec.tus=upload;upload.start();
      }else{
        const {error}=await sb.storage.from("audios").upload(path,file,{upsert:true,contentType});if(error)throw error;await finishSuccess();
      }
    }catch(e){const r=bgUploads.get(upId);if(r){r.status="error";r.msg=e.message;renderUpDock()}reject(e)}
  });
}

async function renameSes(sid){
  const c=state.courses.find(x=>x.id===curCid);if(!c)return;const s=c.sessions.find(x=>x.id===sid);if(!s)return;const t=prompt("عنوان جدید جلسه:",s.title);if(!t||!t.trim())return;setBusy(true,"در حال ذخیره...");
  try{const {error}=await sb.from("sessions").update({title:t.trim()}).eq("id",sid);if(error)throw error;s.title=t.trim();if(offMap.has(sid)){const r=offMap.get(sid);r.title=s.title;await offPut("sessions",null,r)}renderSessions(c)}catch(e){alert("خطا: "+e.message)}finally{setBusy(false)}
}
async function saveSesOrder(c){await Promise.all(c.sessions.map((s,i)=>sb.from("sessions").update({sort_order:i}).eq("id",s.id)))}
function moveSes(idx,dir){const c=state.courses.find(x=>x.id===curCid);if(!c)return;const ni=idx+dir;if(ni<0||ni>=c.sessions.length)return;const [it]=c.sessions.splice(idx,1);c.sessions.splice(ni,0,it);renderSessions(c);saveSesOrder(c)}

function renderSessions(c){
  const list=$("sesList");list.innerHTML="";if(!c.sessions.length){list.innerHTML='<div class="sitem">هنوز جلسه‌ای اضافه نشده است.</div>';return}
  c.sessions.forEach((s,idx)=>{
    const off=offMap.get(s.id),d=document.createElement("div");d.className="sitem";d.draggable=true;
    d.ondragstart=ev=>{dragIdx=idx;ev.dataTransfer.effectAllowed="move"};d.ondragover=ev=>{ev.preventDefault();d.classList.add("over")};d.ondragleave=()=>d.classList.remove("over");
    d.ondrop=ev=>{ev.preventDefault();d.classList.remove("over");if(dragIdx!==null&&dragIdx!==idx){const [it]=c.sessions.splice(dragIdx,1);c.sessions.splice(idx,0,it);renderSessions(c);saveSesOrder(c)}dragIdx=null};
    const offBtn=off?`<button class="ico ok" onclick="removeSesOff('${s.id}');event.stopPropagation()">✅ آفلاین (${fmtBytes(off.total_bytes)}) ✖</button>`:`<button class="ico" onclick="saveSesOff('${c.id}','${s.id}');event.stopPropagation()">📥 آفلاین</button>`;
    d.innerHTML=`<div><strong>${idx+1}. ${esc(s.title)}</strong><br><small style="color:var(--mut)">${s.seg_count||0} بخش متنی | ${esc(s.aud_name||"صوت آپلودنشده")}</small></div><div class="row"><button class="ico" onclick="openAiMod('${s.id}');event.stopPropagation()" title="هوش مصنوعی">🤖</button><button class="ico" onclick="openGdocMod('session','${s.id}');event.stopPropagation()" title="گوگل داک">📄</button>${offBtn}<button class="ico" onclick="moveSes(${idx},-1)">▲</button><button class="ico" onclick="moveSes(${idx},1)">▼</button><button class="ico" onclick="renameSes('${s.id}')">✏️</button><button class="pri playb">▶ مطالعه</button><button class="dan delb">حذف</button></div>`;
    d.querySelector(".playb").onclick=()=>openWork(s.id);
    d.querySelector(".delb").onclick=async()=>{
      if(!confirm("جلسه و صوتش از سرور حذف شود؟"))return;setBusy(true,"در حال حذف...");
      try{if(s.aud_path)await sb.storage.from("audios").remove([s.aud_path]);const {error}=await sb.from("sessions").delete().eq("id",s.id);if(error)throw error;await removeSesOff(s.id,true);await refreshOffMap();c.sessions=c.sessions.filter(x=>x.id!==s.id);renderSessions(c)}
      catch(e){alert("خطا: "+e.message)}finally{setBusy(false)}
    };
    list.appendChild(d);
  });
}

async function ensureSesData(s){
  if(s.data)return s.data;const off=offMap.get(s.id);
  if(off&&off.data&&(!navigator.onLine||isOfflineMode)){s.data=off.data;return s.data}
  try{const {data,error}=await sb.from("sessions").select("data").eq("id",s.id).single();if(error)throw error;s.data=data.data||{segments:[],notes:[],summary:[]};return s.data}
  catch(e){if(off&&off.data){s.data=off.data;return s.data}throw e}
}

async function saveSesOff(cid,sid,silent){
  const c=state.courses.find(x=>x.id===cid);if(!c)return;const s=c.sessions.find(x=>x.id===sid);if(!s)return;
  const limGB=Number(state.prefs.offlineLimitGB ?? 10),limBytes=limGB>0?limGB*1024*1024*1024:Infinity,baseUsed=getUsedOffBytes()-(offMap.get(sid)?.total_bytes||0);
  if(!silent)setBusy(true,`در حال دانلود آفلاین «${s.title}»...`);
  try{
    if(navigator.storage?.persist)navigator.storage.persist().catch(()=>{});
    const d=await ensureSesData(s),textBytes=new Blob([JSON.stringify(d)]).size;
    if(baseUsed+textBytes>limBytes)throw new Error(`سقف مجاز (${limGB} گیگابایت) پر شده است.`);
    let audBytes=0;
    if(s.aud_path){
      const {data:ud,error:ue}=await sb.storage.from("audios").createSignedUrl(s.aud_path,3600);if(ue)throw ue;
      const resp=await fetch(ud.signedUrl);if(!resp.ok)throw new Error("خطا در دریافت صوت");
      const cl=Number(resp.headers.get("content-length")||0);
      if(cl&&(baseUsed+textBytes+cl>limBytes))throw new Error(`حجم این صوت (${fmtBytes(cl)}) از سقف ${limGB} گیگابایت رد می‌شود.`);
      const blob=await resp.blob();audBytes=blob.size;
      if(baseUsed+textBytes+audBytes>limBytes)throw new Error(`حجم فایل (${fmtBytes(audBytes)}) از سقف ${limGB} گیگابایت بیشتر است.`);
      await offPut("audios",sid,{type:blob.type||"audio/mpeg",blob});
    }
    await offPut("sessions",null,{id:s.id,course_id:cid,course_title:c.title,title:s.title,sort_order:s.sort_order||0,aud_name:s.aud_name||"",seg_count:(d.segments||[]).length,data:d,text_bytes:textBytes,aud_bytes:audBytes,total_bytes:textBytes+audBytes,saved_at:Date.now()});
    await refreshOffMap();if(memAud[sid]){URL.revokeObjectURL(memAud[sid]);delete memAud[sid]}
    if(!silent){if(!$("courseView").classList.contains("hide"))renderSessions(c);updateWsOffBtn()}return true;
  }catch(e){if(!silent)alert("خطا:\n"+e.message);else throw e;return false}finally{if(!silent)setBusy(false)}
}

async function removeSesOff(sid,silent){
  await offDel("sessions",sid);await offDel("audios",sid);if(memAud[sid]){URL.revokeObjectURL(memAud[sid]);delete memAud[sid]}
  if(!silent){await refreshOffMap();const c=state.courses.find(x=>x.id===curCid);if(c&&!$("courseView").classList.contains("hide"))renderSessions(c);if($("offMod").classList.contains("open"))renderOffMod();updateWsOffBtn()}
}
async function downloadCourseOff(){
  const c=state.courses.find(x=>x.id===curCid);if(!c||!c.sessions.length)return;
  const todo=c.sessions.filter(s=>!offMap.has(s.id));if(!todo.length){alert("همه جلسات آفلاین هستند!");return}
  setBusy(true,`دانلود ${todo.length} جلسه...`);let done=0;
  try{for(const s of todo){done++;setBusy(true,`دانلود آفلاین جلسه ${done} از ${todo.length}: ${s.title}`);await saveSesOff(c.id,s.id,true)}renderSessions(c);alert(`${done} جلسه ذخیره شد.`)}
  catch(e){renderSessions(c);alert(`توقف در جلسه ${done}:\n`+e.message)}finally{setBusy(false)}
}
function updateWsOffBtn(){const b=$("wsOffBtn");if(!b||!curSid)return;const off=offMap.get(curSid);b.textContent=off?"✅ آفلاین ("+fmtBytes(off.total_bytes)+")":"📥 آفلاین";b.classList.toggle("ok",!!off)}
function toggleCurSesOff(){if(!curCid||!curSid)return;if(offMap.has(curSid)){if(confirm("نسخه آفلاین این جلسه پاک شود؟"))removeSesOff(curSid)}else saveSesOff(curCid,curSid)}
async function openOffMod(){await refreshOffMap();$("offLimIn").value=(state.prefs.offlineLimitGB ?? 10);await renderOffMod();$("offMod").classList.add("open")}
async function renderOffMod(){
  const used=getUsedOffBytes(),limGB=Number(state.prefs.offlineLimitGB ?? 10),limBytes=limGB>0?limGB*1024*1024*1024:0,pct=limBytes?Math.min(100,Math.round((used/limBytes)*100)):0;
  $("offStatTxt").textContent=limGB>0?`مصرف‌شده: ${fmtBytes(used)} از ${limGB} گیگابایت (${pct}٪)`:`مصرف‌شده: ${fmtBytes(used)} (نامحدود)`;$("offBar").style.width=pct+"%";
  if(navigator.storage?.estimate){try{const est=await navigator.storage.estimate();$("offDevFree").textContent=`فضای آزاد مرورگر روی دستگاه: حدود ${fmtBytes(Math.max(0,(est.quota||0)-(est.usage||0)))}`}catch(e){}}
  const list=$("offList");list.innerHTML="";if(!offMap.size){list.innerHTML='<div style="color:var(--mut);padding:12px;text-align:center">مورد آفلاینی نیست.</div>';return}
  offMap.forEach(r=>{
    const row=document.createElement("div");row.className="off-row";
    row.innerHTML=`<div><strong>${esc(r.title)}</strong><br><small style="color:var(--mut)">${esc(r.course_title||"")} | مجموع: ${fmtBytes(r.total_bytes)} (صوت: ${fmtBytes(r.aud_bytes)})</small></div><div class="row"><button class="ico pri">▶ باز کردن</button><button class="ico dan">🗑 حذف</button></div>`;
    row.querySelector(".pri").onclick=()=>{closeM("offMod");curCid=r.course_id;openWork(r.id)};row.querySelector(".dan").onclick=()=>removeSesOff(r.id);list.appendChild(row);
  });
}
function updateOffLimit(){state.prefs.offlineLimitGB=Math.max(0,Number($("offLimIn").value)||0);savePrefs();renderOffMod()}
async function clearAllOff(){if(!offMap.size||!confirm("همه فایل‌های آفلاین این دستگاه پاک شوند؟"))return;await offClear("sessions");await offClear("audios");Object.keys(memAud).forEach(k=>URL.revokeObjectURL(memAud[k]));memAud={};await refreshOffMap();await renderOffMod();if(!$("courseView").classList.contains("hide")){const c=state.courses.find(x=>x.id===curCid);if(c)renderSessions(c)}updateWsOffBtn()}

async function openSesMod(editMode){
  pendingAud=null;$("sAudStat").textContent="";$("sAudFile").value="";$("sJsonFile").value="";
  if(editMode&&curSid){
    const s=getSes();if(!s)return;setBusy(true,"در حال دریافت متن...");
    try{const d=await ensureSesData(s);$("sesModTtl").textContent="ویرایش / افزودن JSON (دستی)";$("sTitleIn").value=s.title;$("sJsonIn").value=JSON.stringify(d,null,2);$("appendBtn").classList.remove("hide");$("sesMod").classList.add("open")}
    catch(e){alert("خطا: "+e.message)}finally{setBusy(false)}
  }else{curSid=null;$("sesModTtl").textContent="افزودن جلسه (دستی)";$("sTitleIn").value="";$("sJsonIn").value="";$("appendBtn").classList.add("hide");$("sesMod").classList.add("open")}
}
$("sJsonFile").onchange=e=>{const f=e.target.files[0];if(!f)return;const r=new FileReader();r.onload=()=>$("sJsonIn").value=r.result;r.readAsText(f,"UTF-8")};
$("sAudFile").onchange=e=>{const f=e.target.files[0];if(!f)return;pendingAud=f;$("sAudStat").textContent="انتخاب شد: "+f.name};
const merge=(a,b)=>{const m=new Map();(a||[]).forEach(x=>m.set(x.id,x));(b||[]).forEach(x=>m.set(x.id,x));return[...m.values()]};

async function saveSes(append){
  let parsed={segments:[],notes:[],summary:[]};const raw=$("sJsonIn").value.trim().replace(/^```json\s*/i,"").replace(/```$/i,"").trim();
  if(raw){try{parsed=JSON.parse(raw)}catch(e){alert("خطا در JSON:\n"+e.message);return}}
  const c=state.courses.find(x=>x.id===curCid);if(!c)return;const title=$("sTitleIn").value.trim()||parsed.title||"جلسه بدون عنوان";
  const inWs=!$("workView").classList.contains("hide");let ses=curSid?c.sessions.find(x=>x.id===curSid):null;
  const audFileToUpload=pendingAud;pendingAud=null;setBusy(true,"در حال ذخیره...");
  try{
    if(!ses){
      const sid=uid(),d={segments:parsed.segments||[],notes:parsed.notes||[],summary:parsed.summary||[]};
      const row={id:sid,course_id:c.id,title,sort_order:c.sessions.length,aud_name:"",aud_path:"",seg_count:d.segments.length,data:d};
      const {error}=await sb.from("sessions").insert(row);if(error)throw error;ses=row;c.sessions.push(ses);curSid=sid;
    }else{
      const oldData=await ensureSesData(ses);
      const d=append?{segments:merge(oldData.segments,parsed.segments),notes:merge(oldData.notes,parsed.notes),summary:merge(oldData.summary,parsed.summary)}:{segments:parsed.segments||[],notes:parsed.notes||[],summary:parsed.summary||[]};
      const {error}=await sb.from("sessions").update({title,seg_count:d.segments.length,data:d}).eq("id",ses.id);if(error)throw error;
      ses.title=title;ses.seg_count=d.segments.length;ses.data=d;if(offMap.has(ses.id))await saveSesOff(c.id,ses.id,true);
    }
    closeM("sesMod");setBusy(false);if(inWs){$("hdrTitle").textContent=ses.title;renderWork(ses.data);updateWsOffBtn()}else renderSessions(c);
    if(audFileToUpload){
      showToast("🎵 آپلود صوت در پس‌زمینه شروع شد...");
      startBgAudioUpload(c.id,ses.id,ses.title,audFileToUpload,ses.aud_path,async(path,name)=>{
        showToast(`✅ صوت «${ses.title}» آپلود شد`);if(!$("courseView").classList.contains("hide")&&curCid===c.id)renderSessions(c);
        if(!$("workView").classList.contains("hide")&&curSid===ses.id){$("hdrSub").textContent=name;const {data}=await sb.storage.from("audios").createSignedUrl(path,7200);if(data?.signedUrl){aud.src=data.signedUrl;aud.dataset.sid=ses.id;aud.playbackRate=curSpeed}}
        if(offMap.has(ses.id))await saveSesOff(c.id,ses.id,true);
      }).catch(()=>{});
    }
  }catch(e){setBusy(false);alert("خطا:\n"+e.message)}
}

const getSes=()=>{const c=state.courses.find(x=>x.id===curCid);return c?c.sessions.find(x=>x.id===curSid):null};

async function openWork(sid){
  touchSessionActivity();const same=(curSid===sid&&aud.dataset.sid===sid&&aud.src);curSid=sid;const s=getSes();if(!s)return;
  userScrollUntil=0;lastScrolledEl=null;wasPaused=false;setBusy(true,"در حال بارگذاری...");
  try{
    const off=offMap.get(sid);let d=null;
    if(off&&off.data){d=off.data;s.data=d}else{if(!navigator.onLine)throw new Error("آفلاین ذخیره نشده و اینترنت قطع است.");d=await ensureSesData(s)}
    if(!same){
      const offAud=await offGet("audios",sid);
      if(offAud&&offAud.blob){if(!memAud[sid])memAud[sid]=URL.createObjectURL(offAud.blob);aud.src=memAud[sid];aud.dataset.sid=s.id}
      else if(s.aud_path&&navigator.onLine){const {data,error}=await sb.storage.from("audios").createSignedUrl(s.aud_path,7200);if(error)throw error;aud.src=data.signedUrl;aud.dataset.sid=s.id}
      else{aud.removeAttribute("src");aud.dataset.sid="";aud.load()}
    }
    showView("work");$("hdrTitle").textContent=s.title;$("hdrSub").textContent=(s.aud_name||"صوت آپلودنشده")+(off?" • آفلاین":"");
    aud.playbackRate=curSpeed;$("spdBtn").textContent=curSpeed+"x";updateWsOffBtn();renderWork(d);
  }catch(e){alert("خطا:\n"+e.message)}finally{setBusy(false)}
}

$("wsAudIn").onchange=e=>{
  const f=e.target.files[0];if(!f)return;const s=getSes();if(!s){e.target.value="";return}
  const cid=curCid,sid=s.id,oldPath=s.aud_path,sesTitle=s.title;e.target.value="";
  showToast("🎵 آپلود صوت در پس‌زمینه شروع شد...");
  startBgAudioUpload(cid,sid,sesTitle,f,oldPath,async(path,name)=>{
    showToast(`✅ صوت «${sesTitle}» آپلود شد`);
    if(!$("workView").classList.contains("hide")&&curSid===sid){$("hdrSub").textContent=name;const {data}=await sb.storage.from("audios").createSignedUrl(path,7200);if(data?.signedUrl){aud.src=data.signedUrl;aud.dataset.sid=sid;aud.playbackRate=curSpeed}}
    if(!$("courseView").classList.contains("hide")&&curCid===cid){const c=state.courses.find(x=>x.id===cid);if(c)renderSessions(c)}
    if(offMap.has(sid))await saveSesOff(cid,sid,true);
  }).catch(err=>alert("خطا در آپلود:\n"+(err.message||err)));
};

function playAt(sec,el){if(!aud.src){alert("صوتی انتخاب/آپلود نشده است.");return}userScrollUntil=0;wasPaused=false;if(el)lastScrolledEl=el;aud.currentTime=sec;aud.playbackRate=curSpeed;aud.play()}
function skip(d){if(aud.src)aud.currentTime=Math.max(0,aud.currentTime+d)}
function cycleSpd(){const idx=(speeds.indexOf(curSpeed)+1)%speeds.length;curSpeed=speeds[idx];aud.playbackRate=curSpeed;$("spdBtn").textContent=curSpeed+"x";state.prefs.speed=curSpeed;savePrefs()}
function mTab(i,b){document.querySelectorAll(".mtabs button").forEach(x=>x.classList.remove("act"));b.classList.add("act");[0,1,2].forEach(k=>$("p"+k).classList.toggle("ma",k===i))}
function toggleCol(i,ev){ev.stopPropagation();const p=$("p"+i),openCount=[0,1,2].filter(k=>!$("p"+k).classList.contains("col")).length;if(!p.classList.contains("col")&&openCount<=1)return;p.classList.toggle("col")}
function clearHL(){document.querySelectorAll(".hl,.sel").forEach(e=>e.classList.remove("hl","sel"))}
function hlSegs(ids){let first=null;(ids||[]).forEach(id=>{const el=$("seg_"+id);if(el){el.classList.add("hl");if(!first)first=el}});if(first){pauseAutoScroll();scrollInside($("b0"),first)}}
[$("b0"),$("b1"),$("b2")].forEach(box=>box.addEventListener("click",e=>{if(!e.target.closest(".nblk,.sent,.ts,.pref"))clearHL()}));

function renderWork(d){
  const b0=$("b0"),b1=$("b1"),b2=$("b2");b0.innerHTML="";b1.innerHTML="";b2.innerHTML="";
  (d.segments||[]).forEach(seg=>{
    if(seg.heading){const h=document.createElement("div");h.className="t-h1";h.textContent=seg.heading;b0.appendChild(h)}
    if(seg.subheading){const h=document.createElement("div");h.className="t-h2";h.textContent=seg.subheading;b0.appendChild(h)}
    if(seg.para){const p=document.createElement("div");p.className="t-p";b0.appendChild(p)}
    const sp=document.createElement("span");sp.className="segblk";sp.id="seg_"+seg.id;sp.dataset.s=toSec(seg.start);sp.dataset.e=toSec(seg.end);
    const ts=document.createElement("span");ts.className="ts";ts.textContent="▶ "+fmt(sp.dataset.s);ts.onclick=()=>playAt(Number(sp.dataset.s),sp);sp.appendChild(ts);
    (seg.sentences||[{t:seg.start,text:seg.text}]).forEach(st=>{const sn=document.createElement("span");sn.className="sent";sn.innerHTML=fmtRich(st.text)+" ";sn.dataset.t=toSec(st.t);sn.onclick=()=>playAt(Number(sn.dataset.t),sn);sp.appendChild(sn)});
    b0.appendChild(sp);b0.appendChild(document.createTextNode(" "));
  });
  (d.notes||[]).forEach(n=>{
    const lv=n.level||2,div=document.createElement("div");div.className="nblk lv"+lv;div.id="note_"+n.id;
    const top=document.createElement("div");top.className="ntop";const left=document.createElement("div");left.className="row";
    if(n.tag){const bg=document.createElement("span");bg.className="badge";bg.textContent=n.tag;left.appendChild(bg)}
    const st=document.createElement("strong");st.textContent=n.title||"";left.appendChild(st);top.appendChild(left);
    const fs=(n.seg_ids||[]).map(id=>(d.segments||[]).find(x=>x.id===id)).find(Boolean);
    if(fs){const pb=document.createElement("button");pb.className="pref";pb.textContent="▶ "+fmt(toSec(fs.start));pb.onclick=ev=>{ev.stopPropagation();playAt(toSec(fs.start))};top.appendChild(pb)}
    div.appendChild(top);if(n.text){const tx=document.createElement("div");tx.innerHTML=fmtRich(n.text);div.appendChild(tx)}
    div.onclick=()=>{const was=div.classList.contains("sel");clearHL();if(!was){div.classList.add("sel");hlSegs(n.seg_ids)}};b1.appendChild(div);
  });
  (d.summary||[]).forEach(s=>{
    const lv=s.level||2,div=document.createElement("div");div.className="nblk lv"+lv;
    if(s.title||s.tag){const top=document.createElement("div");top.className="ntop";if(s.tag){const bg=document.createElement("span");bg.className="badge";bg.textContent=s.tag;top.appendChild(bg)}if(s.title){const st=document.createElement("strong");st.textContent=s.title;top.appendChild(st)}div.appendChild(top)}
    if(s.text){const tx=document.createElement("div");tx.innerHTML=fmtRich(s.text);div.appendChild(tx)}
    div.onclick=()=>{
      const was=div.classList.contains("sel");clearHL();if(was)return;div.classList.add("sel");
      let segs=new Set(s.seg_ids||[]),fn=null;
      (s.note_ids||[]).forEach(nid=>{const ne=$("note_"+nid);if(ne){ne.classList.add("hl");if(!fn)fn=ne}const no=(d.notes||[]).find(x=>x.id===nid);if(no)(no.seg_ids||[]).forEach(x=>segs.add(x))});
      if(fn)scrollInside(b1,fn);hlSegs([...segs]);
    };
    b2.appendChild(div);
  });
}

aud.ontimeupdate=()=>{
  const t=aud.currentTime;let curEl=null;const sents=[...document.querySelectorAll(".sent")];
  sents.forEach((sp,i)=>{const st=Number(sp.dataset.t),nx=sents[i+1]?Number(sents[i+1].dataset.t):1e9;const on=t>=st&&t<nx;sp.classList.toggle("ply",on);if(on)curEl=sp});
  if(curEl&&$("ascr").checked&&!aud.paused&&Date.now()>=userScrollUntil){if(curEl!==lastScrolledEl||wasPaused){scrollInside($("b0"),curEl);lastScrolledEl=curEl;wasPaused=false}}
};

$("dirIn").onchange=async e=>{
  const files=[...e.target.files];if(!files.length)return;
  dirFiles.jsons=files.filter(f=>f.name.toLowerCase().endsWith(".json"));dirFiles.audios=files.filter(f=>/\.(mp3|m4a|wav|ogg|aac|opus)$/i.test(f.name));
  if(!state.courses.length){const nc={id:uid(),title:"کورس واردشده از فولدر",sort_order:0};await sb.from("courses").insert(nc);state.courses.push({...nc,sessions:[]})}
  $("dirCourseSel").innerHTML="";state.courses.forEach(c=>{const o=document.createElement("option");o.value=c.id;o.textContent=c.title;$("dirCourseSel").appendChild(o)});
  if(curCid)$("dirCourseSel").value=curCid;$("dirList").innerHTML=`<div>فایل JSON: <b>${dirFiles.jsons.length}</b> | فایل صوتی: <b>${dirFiles.audios.length}</b></div>`;$("dirMod").classList.add("open");
};

async function importDirJsons(){
  const cid=$("dirCourseSel").value,c=state.courses.find(x=>x.id===cid);if(!c)return;setBusy(true,"در حال آپلود...");
  try{
    for(const jf of dirFiles.jsons){
      const p=JSON.parse(await jf.text()),base=jf.name.replace(/\.json$/i,""),sid=uid();
      const ma=dirFiles.audios.find(a=>a.name.replace(/\.[^.]+$/,"")===base)||(dirFiles.audios.length===1?dirFiles.audios[0]:null);
      const d={segments:p.segments||[],notes:p.notes||[],summary:p.summary||[]};
      const row={id:sid,course_id:cid,title:p.title||base,sort_order:c.sessions.length,aud_name:"",aud_path:"",seg_count:d.segments.length,data:d};
      const {error}=await sb.from("sessions").insert(row);if(error)throw error;c.sessions.push(row);
      if(ma)await startBgAudioUpload(cid,sid,row.title,ma,"");
    }
    closeM("dirMod");openCourse(cid);
  }catch(e){alert("خطا:\n"+e.message)}finally{setBusy(false)}
}
