function getPacificDayKey(){return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())}
function getPacificResetInfo(){
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour12:false,hour:"2-digit",minute:"2-digit",second:"2-digit"}).formatToParts(new Date());
  const g=t=>Number(parts.find(p=>p.type===t)?.value||0)%60,h=Number(parts.find(p=>p.type==="hour")?.value||0)%24;
  const secLeft=Math.max(60,86400-(h*3600+g("minute")*60+g("second"))),rh=Math.floor(secLeft/3600),rm=Math.floor((secLeft%3600)/60);
  const tehranTime=new Date(Date.now()+secLeft*1000).toLocaleTimeString("fa-IR",{timeZone:"Asia/Tehran",hour:"2-digit",minute:"2-digit"});
  return {countdown:`${rh} ساعت و ${rm} دقیقه دیگر`,tehranTime};
}
function getAiCaps(){try{return{...DEFAULT_CAPS,...JSON.parse(localStorage.getItem(AI_CAPS_KEY)||"{}")}}catch(e){return{...DEFAULT_CAPS}}}
function saveAiCap(){const m=$("aiModelSel").value,caps=getAiCaps();caps[m]=Math.max(1,Number($("aiCapIn").value)||20);try{localStorage.setItem(AI_CAPS_KEY,JSON.stringify(caps))}catch(e){}renderAiQuota()}
function onAiModelChange(){const m=$("aiModelSel").value;$("aiCapIn").value=getAiCaps()[m]||20;renderAiQuota()}

function readUsageStore(dk){
  let obj={day:dk,models:{}};
  try{
    const prev=JSON.parse(localStorage.getItem(AI_USAGE_KEY)||"{}");
    if(prev&&prev.day===dk&&prev.models&&typeof prev.models==="object")obj=prev;
  }catch(e){}
  if(!obj.models||typeof obj.models!=="object")obj.models={};
  return obj;
}

async function getUsageRec(model){
  const dk=getPacificDayKey(),obj=readUsageStore(dk);
  const rec=obj.models[model]?{...obj.models[model]}:{count:0,inTok:0,outTok:0};
  if(sb&&navigator.onLine){try{const {data}=await sb.from("ai_usage").select("used_count,input_tokens,output_tokens").eq("day_key",dk).eq("model",model).maybeSingle();if(data){rec.count=Math.max(rec.count,Number(data.used_count||0));rec.inTok=Math.max(rec.inTok,Number(data.input_tokens||0));rec.outTok=Math.max(rec.outTok,Number(data.output_tokens||0))}}catch(e){}}
  return rec;
}
async function incUsageRec(model,usage){
  const dk=getPacificDayKey(),obj=readUsageStore(dk);
  const cur=obj.models[model]||{count:0,inTok:0,outTok:0};
  cur.count+=1;cur.inTok+=Number(usage?.promptTokens||0);cur.outTok+=Number(usage?.outputTokens||0);
  obj.models[model]=cur;
  try{localStorage.setItem(AI_USAGE_KEY,JSON.stringify(obj))}catch(e){}
  if(sb&&navigator.onLine){try{await sb.from("ai_usage").upsert({day_key:dk,model,used_count:cur.count,input_tokens:cur.inTok,output_tokens:cur.outTok})}catch(e){}}
  renderAiQuota();
}
async function calibrateAiUsage(){
  const m=$("aiModelSel").value,cur=await getUsageRec(m),v=prompt(`مصرف امروز مدل ${m} (برای صفر کردن 0 بزنید):`,String(cur.count));
  if(v===null)return;const num=Math.max(0,Math.floor(Number(v)||0)),dk=getPacificDayKey(),obj=readUsageStore(dk);
  const prev=obj.models[m]||{inTok:0,outTok:0};
  obj.models[m]={count:num,inTok:num===0?0:prev.inTok,outTok:num===0?0:prev.outTok};
  try{localStorage.setItem(AI_USAGE_KEY,JSON.stringify(obj))}catch(e){}
  if(sb&&navigator.onLine){try{await sb.from("ai_usage").upsert({day_key:dk,model:m,used_count:num,input_tokens:obj.models[m].inTok,output_tokens:obj.models[m].outTok})}catch(e){}}
  renderAiQuota();
}
async function renderAiQuota(){
  const m=$("aiModelSel").value,cap=Math.max(1,Number($("aiCapIn").value)||getAiCaps()[m]||20),rec=await getUsageRec(m),rem=Math.max(0,cap-rec.count),chunkMin=Number($("aiChunkMin").value)||8,rst=getPacificResetInfo();
  const tokInfo=rec.inTok||rec.outTok?` | توکن واقعی: ${(rec.inTok+rec.outTok).toLocaleString("fa-IR")}`:"";
  $("aiQuotaBox").innerHTML=`<div class="row" style="justify-content:space-between"><b>📊 سهمیه مدل ${esc(m)}:</b><div class="row"><button class="ico" onclick="calibrateAiUsage()">✏️ تراز عدد</button><a href="https://aistudio.google.com/usage" target="_blank" style="text-decoration:none;font-size:.73rem;color:var(--pri)">🔗 پنل گوگل</a></div></div>مصرف موفق امروز: <b>${rec.count}</b> از <b>${cap}</b> | باقیمانده: <b style="color:var(--pri)">${rem} درخواست</b> (~${rem*chunkMin} دقیقه)${tokInfo}<br><small style="color:var(--mut)">⏱ ریست سهمیه: ${rst.countdown} (ساعت ${rst.tehranTime} ایران) — فقط درخواست‌های موفق شمرده می‌شوند.</small>`;
}
function onAiModeChange(){
  const mode=$("aiModeSel").value;
  $("aiAudRow").classList.toggle("hide",mode==="upgrade");$("aiChunkWrap").classList.toggle("hide",mode==="upgrade");$("aiStartWrap").classList.toggle("hide",mode==="upgrade");$("aiAppendWrap").classList.toggle("hide",mode==="upgrade");
  $("aiModelLbl").textContent=mode==="hybrid"?"مدل مرحله ۲ (ویرایش و تقریر):":mode==="upgrade"?"مدل ارتقا و تقریر متن:":"مدل پردازش:";
  if(mode==="hybrid"){$("aiChunkMin").value=11;$("aiModelSel").value="gemini-4-hydrogen";onAiModelChange()}
  else if(mode==="upgrade"){$("aiModelSel").value="gemini-4-hydrogen";onAiModelChange()}else{$("aiChunkMin").value=8}
}

function aiLogAdd(msg){const b=$("aiLog");b.classList.remove("hide");const d=document.createElement("div");d.textContent=msg;b.appendChild(d);b.scrollTop=b.scrollHeight}
$("aiAudFile").onchange=e=>{const f=e.target.files[0];if(!f)return;aiPendingFile=f;$("aiAudStat").textContent="انتخاب شد: "+f.name+" ("+fmtBytes(f.size)+")";if(!$("aiTitleIn").value.trim())$("aiTitleIn").value=f.name.replace(/\.[^.]+$/,"")};

async function openAiMod(sid){
  if(aiRunning)return;aiTargetSid=sid||null;aiPendingFile=null;$("aiAudFile").value="";$("aiLog").innerHTML="";$("aiLog").classList.add("hide");
  const c=state.courses.find(x=>x.id===curCid);if(!c)return;const s=sid?c.sessions.find(x=>x.id===sid):null;
  $("aiModTtl").textContent=s?`🤖 هوش مصنوعی برای «${s.title}»`:"🤖 ساخت جلسه جدید از روی صوت";
  $("aiTitleIn").value=s?s.title:"";$("aiAudStat").textContent=s&&s.aud_name?`صوت فعلی: ${s.aud_name}`:"لطفاً فایل صوتی انتخاب کنید";$("aiStartIn").value="00:00";
  let hasText=false;if(s){try{const d=await ensureSesData(s);if((d.segments||[]).length){hasText=true;$("aiStartIn").value=d.segments[d.segments.length-1].end||"00:00"}}catch(e){}}
  $("aiModeSel").value=hasText?"upgrade":"hybrid";onAiModeChange();$("aiMod").classList.add("open");
}

function getAudioDuration(srcUrl){return new Promise(res=>{const a=new Audio();a.preload="metadata";const t=setTimeout(()=>res(0),6000);a.onloadedmetadata=()=>{clearTimeout(t);res(Number.isFinite(a.duration)?a.duration:0)};a.onerror=()=>{clearTimeout(t);res(0)};a.src=srcUrl})}
function appendPartSafe(base,part){
  const out={segments:[...(base.segments||[])],notes:[...(base.notes||[])],summary:[...(base.summary||[])]};
  let sN=out.segments.length,nN=out.notes.length,smN=out.summary.length;const sMap=new Map(),nMap=new Map();
  (part.segments||[]).forEach(sg=>{sN++;const nid="seg_"+String(sN).padStart(2,"0");if(sg.id)sMap.set(sg.id,nid);out.segments.push({...sg,id:nid})});
  (part.notes||[]).forEach(nt=>{nN++;const nid="note_"+String(nN).padStart(2,"0");if(nt.id)nMap.set(nt.id,nid);out.notes.push({...nt,id:nid,seg_ids:(nt.seg_ids||[]).map(x=>sMap.get(x)||x)})});
  (part.summary||[]).forEach(sm=>{smN++;const nid="sum_"+String(smN).padStart(2,"0");const item={...sm,id:nid,note_ids:(sm.note_ids||[]).map(x=>nMap.get(x)||x)};if(sm.seg_ids)item.seg_ids=sm.seg_ids.map(x=>sMap.get(x)||x);out.summary.push(item)});
  return out;
}
function buildPrevContext(baseData){
  const segs=baseData.segments||[],notes=baseData.notes||[];if(!segs.length)return "این اولین پارت جلسه است.";
  const lastH=[...segs].reverse().find(x=>x.heading)?.heading||"ندارد",lastSub=[...segs].reverse().find(x=>x.subheading)?.subheading||"ندارد";
  const tailSents=segs.slice(-2).flatMap(sg=>(sg.sentences||[]).map(x=>x.text)).slice(-3).join(" ");
  const tailNotes=notes.slice(-3).map(n=>n.title).filter(Boolean).join(" | ")||"ندارد";
  return `زمینه ادامه بحث از پارت قبلی (برای حفظ پیوستگی):\n- آخرین سرفصل اصلی: ${lastH}\n- آخرین سرفصل فرعی: ${lastSub}\n- آخرین عناوین جزوه: ${tailNotes}\n- آخرین جملات پارت قبل: «${tailSents}»`;
}

function buildFullDirectPrompt(partIdx,startStr,minEndStr,maxEndStr,totalStr,baseData){
  const lastSeg=baseData.segments.length?baseData.segments[baseData.segments.length-1].id:"ندارد (از seg_01 شروع کن)";
  const lastNote=baseData.notes.length?baseData.notes[baseData.notes.length-1].id:"ندارد (از note_01 شروع کن)";
  const lastSum=baseData.summary.length?baseData.summary[baseData.summary.length-1].id:"ندارد (از sum_01 شروع کن)";
  return `تو یک متخصص پیاده‌سازی دقیق صوت‌های علمی-دینی، ویراستار حرفه‌ای متون فارسی و عربی، تقریرنویس درس‌های تفسیری/فلسفی/دانشگاهی و تولیدکننده داده‌های ساختاریافته JSON برای یک سامانه مطالعه تعاملی هستی.
مدت کل صوت: ${totalStr||"نامشخص"}.
اکنون **فقط پارت ${partIdx}** را از زمان **${startStr}** شروع کن و یک بازه حدود ۷ تا ۹ دقیقه‌ای (بر اساس مرز طبیعی جملات و تغییر موضوع؛ ترجیحاً بین دقیقه ${minEndStr} تا ${maxEndStr} روی پایان یک موضوع یا جمله کامل) را پیاده‌سازی کن و متوقف شو.
${buildPrevContext(baseData)}
شماره‌گذاری شناسه‌ها ادامه قبلی باشد (${lastSeg} , ${lastNote} , ${lastSum}).

بخش ۱ (segments):
۱. کل صوت این بازه بدون کوچک‌ترین حذفی (شامل مقدمه، صلوات، دعا، سلام، گفت‌وگوهای استاد و شاگردان و پرانتزها) حفظ شود.
۲. اصلاحات املایی و اصطلاحات علمی/عربی انجام شود؛ در تغییر فضای بحث "para": true بگذار.
۳. جملات ناقص با کمترین تغییر تکمیل شوند؛ افزوده‌ها (به‌جز که، را، به، از، او، و، در) داخل [ ] و بخش‌های تکمیلی/اصلاحی با **...** بولد شوند (مثل **[است]**).
۴. افعال به انتهای جمله منتقل شوند و تغییرات ساختاری ناشی از جابه‌جایی با **...** بولد شوند.
۵. بلافاصله بعد از نقل/اشاره به آیه قرآن، ارجاع دقیق با فرمت (سوره شریفه [نام سوره]، [شماره سوره]:[شماره آیه]) درج شود. متن آیات با اعراب کامل داخل ﴿ ﴾ و سایر نقل‌قول‌ها داخل « » باشد؛ از " در متن فارسی هرگز استفاده نشود.
۶. هر چند پاراگراف با "heading" یا "subheading" تیتربندی کن و بلوک‌های ۲–۳ جمله‌ای با زمان دقیق "MM:SS" برای کل بلوک و تک‌تک جملات ("t") بساز.

بخش ۲ (جزوه تقریرشده چندلایه - notes):
- محتوای علمی این پارت را به‌صورت جزوه منسجم، رسمی، خوش‌خوان، مشروح و درختی تقریر کن (از خلاصه‌گویی سطحی پرهیز کن!):
  * level 1: تیتر فصل/بخش اصلی + خلاصه مقدماتی آن بخش.
  * level 2: نکات محوری، استدلال‌ها و مباحث اصلی (با **بولد**، شماره‌گذاری یا بولت‌پوینت •).
  * level 3: تفصیلات، نکات معترضه، اشکال و پاسخ‌ها، یا شواهد تکمیلی.
- هر بند دارای "tag"، "title"، "text" (با \\n) و آرایه دقیق "seg_ids" باشد.

بخش ۳ (خلاصه یک‌سوم چندلایه - summary):
- خلاصه‌ای منظم و وفادارانه به حجم واقعی یک‌سوم جزوه این پارت (نه خیلی مجمل) با "level" (1 یا 2)، "tag"، "title"، "text" و آرایه دقیق "note_ids" تولید کن.

فقط یک JSON معتبر مطابق این الگو برگردان:
{"_part":{"start":"${startStr}","end":"MM:SS","has_more":true},"title":"عنوان جلسه","segments":[{"id":"seg_01","heading":"...","subheading":"...","para":true,"start":"00:00","end":"00:25","sentences":[{"t":"00:00","text":"..."}]}],"notes":[{"id":"note_01","level":1,"tag":"فصل اول","title":"...","text":"...","seg_ids":["seg_01"]}],"summary":[{"id":"sum_01","level":1,"tag":"محور اول","title":"...","text":"...","note_ids":["note_01"]}]}
در _part.end زمان پایان آخرین جمله را بنویس و _part.has_more را فقط در صورت تمام شدن کل صوت false بگذار.`;
}

function buildRawTranscriptPrompt(partIdx,startStr,minEndStr,maxEndStr,totalStr,baseData){
  return `تو متخصص پیاده‌سازی کلمه‌به‌کلمه و دقیق صوت‌های علمی-دینی فارسی و عربی با تایم‌استمپ دقیق هستی. مدت کل: ${totalStr||"نامشخص"}.
فقط پارت ${partIdx} را از زمان **${startStr}** تا حدود بین **${minEndStr}** تا **${maxEndStr}** (روی پایان یک جمله کامل) پیاده‌سازی کن.
${buildPrevContext(baseData)}
قوانین: ۱. کل گفتار را کلمه‌به‌کلمه بدون هیچ حذفی (حتی مقدمه، صلوات و عربی‌ها) بنویس. ۲. بلوک‌های ۲–۳ جمله‌ای با "start"، "end" و "t" دقیق "MM:SS" بساز. ۳. در تغییر بحث "para": true بگذار و از " داخل متن فارسی استفاده نکن. ۴. در این مرحله "notes": [] و "summary": [] خالی بگذار.
فقط JSON معتبر برگردان: {"_part":{"start":"${startStr}","end":"MM:SS","has_more":true},"segments":[{"id":"seg_01","para":true,"start":"00:00","end":"00:24","sentences":[{"t":"00:00","text":"..."}]}],"notes":[],"summary":[]}`;
}

function buildHydrogenUpgradePrompt(batchIdx,totalBatches,segsChunk,prevBatchCtx,lastNoteId,lastSumId){
  const lean=segsChunk.map(sg=>({id:sg.id,start:sg.start,end:sg.end,sentences:(sg.sentences||[{t:sg.start,text:sg.text}]).map(st=>({t:st.t,text:st.text}))}));
  return `تو متخصص ویراستاری متون علمی-دینی فارسی و عربی، تقریرنویس حرفه‌ای درس‌های تفسیری/فلسفی و تولیدکننده JSON هستی.
بخش ${batchIdx} از ${totalBatches} متن خام و تایم‌استمپ‌دار یک درس به تو داده می‌شود.
${prevBatchCtx}
شماره‌گذاری notes و summary ادامه قبلی باشد (${lastNoteId} , ${lastSumId}).

۱. **ویراستاری segments:**
   - **حیاتی:** آرایه "segments" خروجی باید دقیقاً همین تعداد سگمنت با همین "id"، همین "start"، همین "end" و همین "t" برای هر جمله باشد؛ شناسه‌ها و زمان‌ها را تغییر نده!
   - غلط‌های املایی و شنیداری (به‌خصوص آیات، روایات و اصطلاحات علمی/عربی) را اصلاح کن.
   - جملات ناقص را تکمیل کن؛ افزوده‌ها (به‌جز که، را، به، از، او، و، در) داخل [ ] و بخش‌های اصلاحی/افزودنی با **...** بولد شوند. افعال به انتهای جمله منتقل و تغییراتش با **...** بولد شوند.
   - بعد از آیات قرآن، ارجاع (سوره شریفه [نام سوره]، [شماره سوره]:[شماره آیه]) درج کن و آیه با اعراب کامل داخل ﴿ ﴾ و سایر نقل‌قول‌ها داخل « » باشد (بدون "). با "heading"، "subheading" و "para": true تیتربندی و پاراگراف‌بندی کن.
۲. **جزوه تقریرشده چندلایه و غنی (notes):**
   - محتوای علمی همین بخش را مشروح، رسمی و خوش‌خوان (بدون خلاصه‌گویی سطحی!) با level 1 (فصل+مقدمه)، level 2 (استدلال‌ها با **بولد** و •)، level 3 (تفصیلات و اشکال و پاسخ)، "tag"، "title"، "text" و "seg_ids" دقیق تقریر کن.
۳. **خلاصه یک‌سوم (summary):**
   - خلاصه‌ای دقیق به حجم واقعی یک‌سوم جزوه همین بخش با "level" (1 یا 2)، "tag"، "title"، "text" و "note_ids" دقیق بساز.

ورودی خام: ${JSON.stringify(lean)}
خروجی فقط JSON معتبر با سه کلید "segments"، "notes" و "summary" باشد.`;
}

async function invokeGeminiWithRetry(payload,model,logFn){
  const max503=3;
  for(let attempt=1;attempt<=max503+1;attempt++){
    if(aiAbort)throw new Error("توسط شما متوقف شد.");
    const {data,error}=await sb.functions.invoke("gemini-worker",{body:payload});
    if(error){
      if(attempt<=max503){logFn(`⚠️ خطای موقت شبکه؛ تلاش (${attempt}/${max503}) تا ۱۰ ثانیه...`);await sleep(10000);continue}
      throw new Error("خطای اتصال به Edge Function: "+error.message);
    }
    if(data?.ok){await incUsageRec(model,data.usage);return data}
    const st=Number(data?.status||0);
    if((st===503||st===500||st===502||st===504)&&attempt<=max503){
      const w=attempt*12;logFn(`⏳ شلوغی سرور (${st})؛ بدون کسر سهمیه، صبر ${w} ثانیه و تلاش (${attempt}/${max503})...`);await sleep(w*1000);continue;
    }
    if(st===429){
      const ra=Number(data?.retryAfter||0);
      if(ra>0&&ra<=65&&attempt<=2){logFn(`⏳ محدودیت لحظه‌ای (429)؛ صبر ${ra+3} ثانیه...`);await sleep((ra+3)*1000);continue}
    }
    throw new Error(data?.error||"خطای نامشخص از جمنای");
  }
}

async function runAiPipeline(){
  if(aiRunning)return;const c=state.courses.find(x=>x.id===curCid);if(!c)return;
  let ses=aiTargetSid?c.sessions.find(x=>x.id===aiTargetSid):null;const mode=$("aiModeSel").value;
  if(mode!=="upgrade"){if(!ses&&!aiPendingFile)return alert("فایل صوتی انتخاب کنید.");if(ses&&!ses.aud_path&&!aiPendingFile)return alert("این جلسه صوت ندارد.")}
  else if(!ses)return alert("این حالت فقط برای جلسه‌ای است که متن دارد.");

  aiRunning=true;aiAbort=false;$("aiLog").innerHTML="";$("aiStartBtn").disabled=true;$("aiCloseBtn").disabled=true;$("aiStopBtn").classList.remove("hide");
  try{
    touchSessionActivity();const {data:{session:authSes}}=await sb.auth.getSession();if(!authSes)throw new Error("دوباره وارد حساب شوید.");
    const title=$("aiTitleIn").value.trim()||(ses?ses.title:"جلسه جدید"),mainModel=$("aiModelSel").value;
    const chunkMin=Math.max(4,Math.min(15,Number($("aiChunkMin").value)||8)),userDelaySec=Math.max(0,Math.min(60,Number($("aiDelaySec").value)||10));
    const doAppend=$("aiAppendChk").checked;let curStartSec=toSec($("aiStartIn").value.trim()||"00:00");
    let baseData={segments:[],notes:[],summary:[]};

    if(mode==="direct"||mode==="hybrid"){
      let durSec=0;
      if(aiPendingFile){
        const u=URL.createObjectURL(aiPendingFile);durSec=await getAudioDuration(u);URL.revokeObjectURL(u);
        if(!ses){
          aiLogAdd("⏳ ایجاد جلسه و آپلود صوت (نوار پیشرفت پایین صفحه)...");const sid=uid();
          const row={id:sid,course_id:c.id,title,sort_order:c.sessions.length,aud_name:"",aud_path:"",seg_count:0,data:{segments:[],notes:[],summary:[]}};
          const {error}=await sb.from("sessions").insert(row);if(error)throw error;ses=row;c.sessions.push(ses);aiTargetSid=sid;
          await startBgAudioUpload(c.id,sid,title,aiPendingFile,"");
        }else{aiLogAdd("⏳ آپلود صوت جدید...");await startBgAudioUpload(c.id,ses.id,title,aiPendingFile,ses.aud_path)}
        aiPendingFile=null;
      }else{const {data:u}=await sb.storage.from("audios").createSignedUrl(ses.aud_path,3600);if(u?.signedUrl)durSec=await getAudioDuration(u.signedUrl)}

      baseData=doAppend?await ensureSesData(ses):{segments:[],notes:[],summary:[]};
      if(!doAppend){await sb.from("sessions").update({title,seg_count:0,data:baseData}).eq("id",ses.id);ses.data=baseData;ses.seg_count=0;ses.title=title}

      aiLogAdd("☁️ ارسال فایل صوتی به جمنای...");
      const {data:upRes,error:upErr}=await sb.functions.invoke("gemini-worker",{body:{action:"uploadFromStorage",audPath:ses.aud_path,displayName:ses.aud_name||ses.title}});
      if(upErr)throw new Error("خطای اتصال به Edge Function: "+upErr.message);if(!upRes?.ok)throw new Error(upRes?.error||"خطا در آپلود به جمنای");

      const totalStr=durSec?fmt(durSec):"نامشخص",audioModel=(mode==="hybrid")?"gemini-3.5-flash-lite":mainModel;
      const audioTokensPerCall=durSec?Math.ceil(durSec*32):115000,minTpmIntervalSec=Math.ceil((audioTokensPerCall/205000)*60);
      aiLogAdd(`✅ صوت آماده شد (${totalStr} ≈ ${audioTokensPerCall.toLocaleString("fa-IR")} توکن). شروع با ${audioModel}...`);
      if(minTpmIntervalSec>15)aiLogAdd(`🛡️ محافظ TPM فعال شد: حداقل فاصله پارت‌ها ${minTpmIntervalSec} ثانیه.`);

      let partIdx=1;
      while(!aiAbort){
        const reqAt=Date.now(),startStr=fmt(curStartSec);
        const minEndStr=fmt(durSec?Math.min(durSec,curStartSec+Math.max(4,chunkMin-1)*60):(curStartSec+Math.max(4,chunkMin-1)*60));
        const maxEndStr=fmt(durSec?Math.min(durSec,curStartSec+(chunkMin+1)*60):(curStartSec+(chunkMin+1)*60));
        aiLogAdd(`🤖 پارت ${partIdx} (${startStr} ← حدود ${minEndStr}..${maxEndStr})...`);
        const prompt=(mode==="hybrid")?buildRawTranscriptPrompt(partIdx,startStr,minEndStr,maxEndStr,totalStr,baseData):buildFullDirectPrompt(partIdx,startStr,minEndStr,maxEndStr,totalStr,baseData);
        const pRes=await invokeGeminiWithRetry({action:"processPart",model:audioModel,fileUri:upRes.fileUri,mimeType:upRes.mimeType,prompt,temperature:mode==="hybrid"?0.15:0.35},audioModel,aiLogAdd);
        const partJson=pRes.data||{},meta=partJson._part||{};baseData=appendPartSafe(baseData,partJson);
        const {error:svErr}=await sb.from("sessions").update({title,seg_count:baseData.segments.length,data:baseData}).eq("id",ses.id);if(svErr)throw svErr;
        ses.data=baseData;ses.seg_count=baseData.segments.length;ses.title=title;if(offMap.has(ses.id))await saveSesOff(c.id,ses.id,true);
        const lastS=(partJson.segments||[])[(partJson.segments||[]).length-1],partEndStr=meta.end||lastS?.end||maxEndStr,nextSec=toSec(partEndStr);
        const tokTxt=pRes.usage?` | توکن واقعی: ${(pRes.usage.promptTokens+pRes.usage.outputTokens).toLocaleString("fa-IR")}`:"";
        aiLogAdd(`💾 پارت ${partIdx} ذخیره شد (+${(partJson.segments||[]).length} بخش تا ${partEndStr}${tokTxt}).`);
        if(meta.has_more===false||(durSec&&nextSec>=durSec-6)){aiLogAdd(mode==="hybrid"?"✅ مرحله صوتی تمام شد! شروع مرحله ۲...":"🎉 تمام صوت با موفقیت تکمیل شد!");break}
        if(nextSec<=curStartSec+5){aiLogAdd("⚠️ زمان پارت جلو نرفت؛ متوقف شد.");break}
        curStartSec=nextSec;partIdx++;
        const waitSec=Math.max(userDelaySec,minTpmIntervalSec-Math.floor((Date.now()-reqAt)/1000));
        if(waitSec>0&&!aiAbort){aiLogAdd(`⏱ مکث هوشمند ${waitSec} ثانیه (TPM)...`);await sleep(waitSec*1000)}
      }
    }else{baseData=await ensureSesData(ses)}

    if((mode==="hybrid"||mode==="upgrade")&&!aiAbort){
      const allSegs=baseData.segments||[];if(!allSegs.length)throw new Error("متن خامی برای ارتقا وجود ندارد.");
      const batchSize=45,totalBatches=Math.ceil(allSegs.length/batchSize);let newSegs=[],newNotes=[],newSummary=[];
      aiLogAdd(`✨ شروع ویرایش ادبی، آیات، جزوه و خلاصه با ${mainModel} در ${totalBatches} بخش متنی...`);
      for(let bi=0;bi<totalBatches;bi++){
        if(aiAbort)break;
        const origBatch=allSegs.slice(bi*batchSize,(bi+1)*batchSize);
        const prevCtx=bi===0?"این اولین بخش جلسه است.":`ادامه از بخش قبل:\n- آخرین سرفصل: ${[...newSegs].reverse().find(x=>x.heading)?.heading||"ندارد"}\n- آخرین عناوین جزوه: ${newNotes.slice(-2).map(n=>n.title).join(" | ")||"ندارد"}`;
        const lastN=newNotes.length?newNotes[newNotes.length-1].id:"ندارد (از note_01 شروع کن)",lastS=newSummary.length?newSummary[newSummary.length-1].id:"ندارد (از sum_01 شروع کن)";
        aiLogAdd(`✨ ارتقای بخش ${bi+1} از ${totalBatches} با ${mainModel}...`);
        const uRes=await invokeGeminiWithRetry({action:"processPart",model:mainModel,fileUri:"",mimeType:"",prompt:buildHydrogenUpgradePrompt(bi+1,totalBatches,origBatch,prevCtx,lastN,lastS),temperature:0.35},mainModel,aiLogAdd);
        const outJson=uRes.data||{},outSegMap=new Map((outJson.segments||[]).map(x=>[x.id,x]));
        newSegs.push(...origBatch.map(orig=>{
          const ed=outSegMap.get(orig.id);if(!ed)return orig;
          const origSents=orig.sentences||[{t:orig.start,text:orig.text}],edSents=ed.sentences||[];
          const finalSents=origSents.map((os,idx)=>({t:os.t,text:(edSents[idx]?.text)||os.text}));
          for(let k=origSents.length;k<edSents.length;k++)if(edSents[k]?.text)finalSents.push({t:origSents[origSents.length-1]?.t||orig.end,text:edSents[k].text});
          const resSeg={id:orig.id,start:orig.start,end:orig.end,sentences:finalSents};
          if(ed.heading)resSeg.heading=ed.heading;if(ed.subheading)resSeg.subheading=ed.subheading;if(ed.para)resSeg.para=true;return resSeg;
        }));
        const noteMap=new Map();
        (outJson.notes||[]).forEach(nt=>{const nid="note_"+String(newNotes.length+1).padStart(2,"0");if(nt.id)noteMap.set(nt.id,nid);newNotes.push({...nt,id:nid})});
        (outJson.summary||[]).forEach(sm=>{const nid="sum_"+String(newSummary.length+1).padStart(2,"0");newSummary.push({...sm,id:nid,note_ids:(sm.note_ids||[]).map(x=>noteMap.get(x)||x)})});
        const partialSave={segments:[...newSegs,...allSegs.slice((bi+1)*batchSize)],notes:newNotes,summary:newSummary};
        await sb.from("sessions").update({title,seg_count:partialSave.segments.length,data:partialSave}).eq("id",ses.id);
        ses.data=partialSave;ses.seg_count=partialSave.segments.length;ses.title=title;if(offMap.has(ses.id))await saveSesOff(c.id,ses.id,true);
        const tokTxt=uRes.usage?` | توکن: ${(uRes.usage.promptTokens+uRes.usage.outputTokens).toLocaleString("fa-IR")}`:"";
        aiLogAdd(`✅ بخش ${bi+1}/${totalBatches} ذخیره شد (+${(outJson.notes||[]).length} نکته${tokTxt}).`);
        if(bi+1<totalBatches&&!aiAbort){const w=Math.max(12,userDelaySec);aiLogAdd(`⏱ مکث ${w} ثانیه...`);await sleep(w*1000)}
      }
      if(!aiAbort)aiLogAdd("🎉 کل جلسه با کیفیت نهایی ویراستاری، تقریر و خلاصه شد!");
    }
    if(aiAbort)aiLogAdd("⏹ متوقف شد (مراحل تکمیل‌شده ذخیره شده‌اند).");
    if(!$("courseView").classList.contains("hide"))renderSessions(c);else if(!$("workView").classList.contains("hide")&&curSid===ses.id)renderWork(ses.data);
  }catch(err){aiLogAdd("❌ خطا: "+(err.message||String(err)));alert("خطا:\n"+(err.message||String(err)))}
  finally{aiRunning=false;aiAbort=false;$("aiStartBtn").disabled=false;$("aiCloseBtn").disabled=false;$("aiStopBtn").classList.add("hide")}
}

async function gasCall(payload){
  if(typeof GDOC_WEBAPP_URL==="undefined"||!GDOC_WEBAPP_URL.startsWith("http")||typeof GDOC_SECRET==="undefined"||!GDOC_SECRET)throw new Error("تنظیمات config.js کامل نیست.");
  const res=await fetch(GDOC_WEBAPP_URL,{method:"POST",body:JSON.stringify({...payload,secret:GDOC_SECRET}),redirect:"follow"});
  const json=await res.json();if(!json.ok)throw new Error(json.error||"خطا از اسکریپت گوگل");return json;
}
function setGdMode(m){gdMode=m;$("gdTabEx").classList.toggle("pri",m==="existing");$("gdTabNw").classList.toggle("pri",m==="new");$("gdExBox").classList.toggle("hide",m!=="existing");$("gdNewBox").classList.toggle("hide",m!=="new")}
function filterGdList(){const q=$("gdSearch").value.trim().toLowerCase(),sel=$("gdDocSel");sel.innerHTML="";gdDocsCache.filter(d=>!q||d.name.toLowerCase().includes(q)).forEach(d=>{const o=document.createElement("option");o.value=d.id;o.textContent=d.name;sel.appendChild(o)});if(sel.options.length)sel.selectedIndex=0}
async function loadGdDocs(){const sel=$("gdDocSel");sel.innerHTML="<option>در حال دریافت...</option>";try{const r=await gasCall({action:"listDocs"});gdDocsCache=r.docs||[];filterGdList();if(!gdDocsCache.length)sel.innerHTML="<option value=''>فایلی پیدا نشد</option>"}catch(e){sel.innerHTML="";alert("خطا:\n"+e.message)}}
function openGdocMod(type,sid){
  gdTargetType=type;gdTargetSid=sid||null;const c=state.courses.find(x=>x.id===curCid);if(!c)return;const s=type==="session"?c.sessions.find(x=>x.id===sid):null;
  const hasCfg=(typeof GDOC_WEBAPP_URL!=="undefined"&&GDOC_WEBAPP_URL.startsWith("http")&&typeof GDOC_SECRET!=="undefined"&&GDOC_SECRET&&!GDOC_WEBAPP_URL.includes("PASTE_"));
  $("gdCfgErr").classList.toggle("hide",hasCfg);$("gdBody").classList.toggle("hide",!hasCfg);$("gdResult").classList.add("hide");
  $("gdModTtl").textContent=type==="course"?`📄 ارسال کل کورس «${c.title}»`:`📄 ارسال جلسه «${s?.title||""}»`;
  const st=s?s.title:"عنوان جلسه";$("gdTreeInfo").innerHTML=`<b>ساختار تب‌ها:</b><br>📁 <b>${esc(st)} — خلاصه</b> (والد)<br>&nbsp;&nbsp;↳ 📄 <b>${esc(st)} — تقریر</b><br>&nbsp;&nbsp;↳ 🎙️ <b>${esc(st)} — متن خام</b>`;
  $("gdNewTitle").value=c.title||"جزوه جدید";setGdMode("existing");$("gdocMod").classList.add("open");if(hasCfg)loadGdDocs();
}
async function sendToGdoc(){
  const c=state.courses.find(x=>x.id===curCid);if(!c)return;const list=gdTargetType==="course"?c.sessions:[c.sessions.find(x=>x.id===gdTargetSid)].filter(Boolean);if(!list.length)return alert("جلسه‌ای نیست.");
  const incTs=$("gdIncTs").checked;let docId="",isNewDoc=false;if(gdMode==="existing"){docId=$("gdDocSel").value;if(!docId)return alert("یک داک انتخاب کنید.")}
  $("gdResult").classList.add("hide");setBusy(true,"در حال آماده‌سازی گوگل داک...");
  try{
    if(gdMode==="new"){const cr=await gasCall({action:"createDoc",title:$("gdNewTitle").value.trim()||c.title||"جزوه جدید"});docId=cr.doc.id;isNewDoc=true}
    let lastUrl="https://docs.google.com/document/d/"+docId+"/edit";
    for(let i=0;i<list.length;i++){
      const s=list[i];setBusy(true,`ارسال جلسه ${i+1} از ${list.length}: ${s.title}`);
      const r=await gasCall({action:"appendSession",docId,isNewDoc:(isNewDoc&&i===0),sessionTitle:s.title,includeTimestamps:incTs,data:await ensureSesData(s)});
      if(r.result?.url)lastUrl=r.result.url;
    }
    $("gdResult").innerHTML=`<span>✅ ${list.length} جلسه ارسال شد!</span><a href="${esc(lastUrl)}" target="_blank" style="background:#047857;color:#fff;padding:5px 12px;border-radius:7px;text-decoration:none;font-weight:700">🔗 باز کردن داک</a>`;
    $("gdResult").classList.remove("hide");if(gdMode==="new")loadGdDocs();
  }catch(e){alert("خطا:\n"+e.message)}finally{setBusy(false)}
}
