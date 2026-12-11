(function(){
'use strict';

var NOW=new Date();
function fmt(d){return d.toLocaleDateString('en-ZA',{day:'2-digit',month:'short',year:'numeric'});}
var DM=NOW.toLocaleDateString('en-ZA',{day:'2-digit',month:'short'});
var MONTH=NOW.toLocaleDateString('en-ZA',{month:'long'});
var LONGDATE=NOW.toLocaleDateString('en-ZA',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
function daysTo(d){return Math.round((d.getTime()-new Date(NOW.toDateString()).getTime())/864e5);}
function leaseEndDefault(){return new Date(NOW.getMonth()===11?NOW.getFullYear()+1:NOW.getFullYear(),11,31);}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function uid(p){return p+Date.now().toString(36)+Math.floor(Math.random()*1296).toString(36);}
function money(n){return 'R'+String(n).replace(/\B(?=(\d{3})+(?!\d))/g,' ');}
function plural(n,w,pl){return n+' '+(n===1?w:(pl||w+'s'));}
function initials(n){return String(n).split(' ').filter(Boolean).map(function(w){return w[0];}).slice(0,2).join('').toUpperCase();}
function chip(k,t){return '<span class="chip '+k+'">'+esc(t)+'</span>';}
function opts(list,val){return list.map(function(o){return '<option value="'+esc(o[0])+'"'+(String(o[0])===String(val)?' selected':'')+'>'+esc(o[1])+'</option>';}).join('');}
var TYPE_RENT={'Single':3200,'En-suite':3900,'Studio':5200,'Shared':2400};
var RENT_META={paid:{l:'Paid',k:'ok',r:9},partial:{l:'Part-paid',k:'warn',r:2},overdue:{l:'Overdue',k:'bad',r:1},nsfas:{l:'Awaiting NSFAS',k:'info',r:3},due:{l:'Not yet paid',k:'warn',r:4},reported:{l:'Payment reported',k:'info',r:0}};
var ROOM_ITEMS=['Bed and mattress','Desk and chair','Wardrobe','Window and curtains','Key set (2)'];
var OVERRIDE={};
var COND_KIND={Good:'ok',Fair:'warn',Poor:'bad'},COND_NEXT={Good:'Fair',Fair:'Poor',Poor:'Good'};
var PRIO_KIND={High:'bad',Medium:'warn',Low:'neutral'};
var ST_ISSUE={'new':{l:'Reported',k:'warn'},progress:{l:'In progress',k:'info'},done:{l:'Resolved',k:'ok'}};
var ST_ROOM={occupied:{l:'Occupied',k:'ok'},vacant:{l:'Vacant',k:'warn'},maintenance:{l:'Repairs',k:'bad'}};
var ICON={
grid:'M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z',
building:'M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16 M15 9h4a1 1 0 0 1 1 1v11 M2 21h20 M8 8h3 M8 12h3 M8 16h3',
inbox:'M22 12h-6l-2 3h-4l-2-3H2 M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
cash:'M2 6h20v12H2z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 12h.01 M18 12h.01',
wrench:'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
box:'M21 8l-9-5-9 5v8l9 5 9-5z M3 8l9 5 9-5 M12 13v8',
home:'M3 11l9-7 9 7 M5 10v10h14V10 M10 20v-6h4v6',
image:'M3 5h18v14H3z M3 16l5-5 4 4 3-3 6 6 M8.5 9.5h.01',
file:'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 13h8 M8 17h8'};
function svg(d,s){return '<svg width="'+(s||18)+'" height="'+(s||18)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+d+'"></path></svg>';}

/* ---------- data: everything lives in the SQL database behind /api ---------- */
function api(method,url,body){
if(window.StayAPI)return window.StayAPI(method,url,body);
var o={method:method,credentials:'same-origin',headers:{}};
if(body instanceof FormData)o.body=body;else if(body!==undefined){o.headers['Content-Type']='application/json';o.body=JSON.stringify(body);}
return fetch(url,o).then(function(r){return r.text().then(function(t){var j=null;try{j=t?JSON.parse(t):null;}catch(x){}
if(!r.ok){var e=new Error((j&&j.error)||((r.status===404||r.status===405||r.status===501)?'Not connected to Supabase yet. Open public/config.js, paste your Supabase URL and anon key, save it, then refresh the page with Ctrl+Shift+R.':'Something went wrong ('+r.status+')'));e.status=r.status;throw e;}return j;});});}
function fail(e){if(e&&e.status===401){ME=null;D=emptyData();ST=emptyStudent();S.view='';render();toast('Please sign in again.');return;}toast((e&&e.message)||'Could not reach the server. Is it running?');}
function emptyData(){return {props:[],rooms:[],tenants:[],assets:[],stock:[],issues:[],applications:[],cond:{},listed:{}};}
function emptyStudent(){return {home:null,apps:[],listings:[]};}
var D=emptyData(),ST=emptyStudent(),ME=null,BOOT=false,AUTH={mode:'login',role:'student',err:''};
var S={view:'',prop:'',room:'',roomFilter:'all',query:'',rentFilter:'all',invProp:'all',invAttention:false,fType:'',fMax:'',fProp:'',applyRoom:'',busy:false};
function isoDate(s){return s?new Date(String(s).slice(0,10)+'T00:00:00'):null;}
function fmtISO(s){var d=isoDate(s);return d&&!isNaN(d.getTime())?fmt(d):'';}
function shortISO(s){var d=isoDate(s);return d&&!isNaN(d.getTime())?d.toLocaleDateString('en-ZA',{day:'2-digit',month:'short'}):'';}
var RS_MAP={paid:'paid',partial:'partial',overdue:'overdue',nsfas_pending:'nsfas',due:'due',reported:'reported'};
function adaptSnapshot(s){
var d=emptyData();
d.props=s.properties.map(function(p){return {id:String(p.id),name:p.name,area:p.area||''};});
var leaseRoom={};
s.rooms.forEach(function(r){var id=String(r.id);
d.rooms.push({id:id,no:r.no,prop:String(r.propertyId),type:r.type,status:r.status,tenant:null,rent:r.rent,photo:r.photoUrl||null});
if(r.listed)d.listed[id]=true;
r.items.forEach(function(it){d.cond[id+':'+it.idx]=it.cond;});});
var payByLease={};s.payments.forEach(function(p){payByLease[p.leaseId]=p;});
s.tenants.forEach(function(t){var id=String(t.leaseId),end=isoDate(t.endDate),docs={},n=0;
['lease','id','deposit'].forEach(function(k){var x=t.documents&&t.documents[k];if(x){docs[k]={name:x.fileName,date:shortISO(x.uploadedAt),id:x.id};n++;}});
var p=payByLease[t.leaseId]||null;
d.tenants.push({id:id,name:t.name,room:String(t.roomId),funding:t.funding,leaseEnd:end?fmt(end):'Not set',daysLeft:end?daysTo(end):null,documents:docs,docs:n,pay:p});
d.rooms.forEach(function(r){if(r.id===String(t.roomId))r.tenant=id;});});
d.applications=s.applications.map(function(a){return {id:String(a.id),roomId:String(a.roomId),name:a.name,phone:a.phone||'',funding:a.funding,moveIn:a.moveIn?fmtISO(a.moveIn):'',message:a.message||'',status:a.status,note:a.note||'',date:shortISO(a.createdAt)};});
d.issues=s.issues.map(function(i){return {id:String(i.id),title:i.title,prop:String(i.propertyId),room:i.roomId?String(i.roomId):null,priority:i.priority,status:i.status,date:shortISO(i.createdAt),reporter:i.reporter||'',details:i.details||''};});
d.assets=s.assets.map(function(a){return {id:String(a.id),prop:String(a.propertyId),name:a.name,category:a.category,cond:a.cond,checked:shortISO(a.checkedAt)};});
d.stock=s.stock.map(function(x){var p=d.props.filter(function(q){return q.id===String(x.propertyId);})[0];return {id:String(x.id),name:x.name,where:p?p.name:'All properties',qty:x.qty,min:x.minQty};});
return d;}
function loadAll(){
if(!ME)return Promise.resolve();
if(ME.role==='landlord')return api('GET','/api/landlord/snapshot').then(function(s){D=adaptSnapshot(s);});
return Promise.all([api('GET','/api/student/home'),api('GET','/api/student/applications'),api('GET','/api/listings')]).then(function(r){ST={home:r[0],apps:r[1].applications,listings:r[2].listings};});}
function reload(msg){return loadAll().then(function(){render();if(msg)toast(msg);}).catch(fail);}
function run(p,msg){return p.then(function(){return reload(msg);}).catch(fail);}

/* ---------- derived ---------- */
function roomById(id){return D.rooms.filter(function(r){return r.id===id;})[0];}
function propById(id){return D.props.filter(function(p){return p.id===id;})[0];}
function pname(id){var p=propById(id);return p?p.name:'';}
function tenantRows(){return D.tenants.filter(function(t){return roomById(t.room);});}
function rentRow(t){var room=roomById(t.room),p=t.pay,amt=p?p.amountDue:(Number(room.rent)||0),st=p?(RS_MAP[p.displayStatus]||'due'):'due',meta=RENT_META[st]||RENT_META.due;
var paid=p?p.amountPaid:0;
return {t:t,id:t.id,payId:p?p.id:null,name:t.name,room:room.no,status:st,amt:amt,paid:paid,bal:amt-paid,label:meta.l,kind:meta.k,rank:meta.r,reminded:!!(p&&p.reminded)};}
function locOf(i){var r=i.room?roomById(i.room):null;if(r)return r.no+' · '+pname(r.prop);if(i.prop&&propById(i.prop))return 'Shared · '+pname(i.prop);return 'Location not set';}
function pendingCount(){return D.applications.filter(function(a){return a.status==='pending';}).length;}

/* ---------- ui helpers ---------- */
var toastTimer;
function toast(msg){var el=document.getElementById('toast');el.textContent=msg;el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(function(){el.hidden=true;},4500);}
function pill(act,attrs,label,on){return '<button class="pill" type="button" data-act="'+act+'" '+attrs+' aria-pressed="'+(on?'true':'false')+'">'+esc(label)+'</button>';}
function empty(t){return '<p class="msg">'+esc(t)+'</p>';}

var DOCS=[['lease','Signed lease','Your signed rental agreement'],['id','ID copy','A clear copy of your ID or passport'],['deposit','Deposit receipt','Proof that your deposit was paid']];
function docInfo(t){return t.documents||{};}
function photoBox(r){return '<div class="ph">'+(r.photo?'<img src="'+esc(r.photo)+'" alt="Room '+esc(r.no)+'">':svg(ICON.image,26)+'<span>No photo yet</span>')+'</div>';}
/* shrink a photo in the browser before uploading it (max 1200px, JPEG) */
function shrinkPhoto(file,cb){if(!file||!file.size||!/^image\//.test(file.type)){cb(null);return;}var url=URL.createObjectURL(file),img=new Image();img.onload=function(){var max=1200,sc=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*sc));c.height=Math.max(1,Math.round(img.height*sc));c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);if(c.toBlob)c.toBlob(function(b){cb(b);},'image/jpeg',0.8);else cb(null);};img.onerror=function(){URL.revokeObjectURL(url);cb(null);};img.src=url;}

/* ================= SIGN IN / REGISTER ================= */
function authScreen(){
var reg=AUTH.mode==='register';
return '<div class="landing"><div class="brand"><div class="logo">'+svg(ICON.home,20)+'</div><div><div style="font-size:16px;font-weight:700">StayDesk</div><div class="muted" style="font-size:12px">Student housing, managed</div></div></div>'+
'<h1>One place for rooms, rent and repairs.</h1>'+
'<section class="card pad stack" style="max-width:460px;gap:14px"><div style="display:flex;gap:8px">'+pill('authMode','data-v="login"','Sign in',!reg)+pill('authMode','data-v="register"','Create account',reg)+'</div>'+
'<form class="stack" style="gap:12px" data-form="auth">'+
(reg?'<div style="display:flex;gap:8px;flex-wrap:wrap">'+pill('authRole','data-v="student"','I\'m a student',AUTH.role==='student')+pill('authRole','data-v="landlord"','I\'m a landlord',AUTH.role==='landlord')+'</div><label class="lbl">Full name<input class="field" id="a-name" name="name" autocomplete="name" required></label><label class="lbl">Cellphone number (optional)<input class="field" id="a-phone" name="phone" inputmode="tel" autocomplete="tel"></label>':'')+
'<label class="lbl">Email<input class="field" id="a-email" name="email" type="email" autocomplete="email" required></label>'+
'<label class="lbl">Password'+(reg?' (at least 8 characters)':'')+'<input class="field" id="a-pass" name="password" type="password" autocomplete="'+(reg?'new-password':'current-password')+'" minlength="'+(reg?8:1)+'" required></label>'+
(AUTH.err?'<p class="msg" style="color:var(--bad,#b42318);padding:0" role="alert">'+esc(AUTH.err)+'</p>':'')+
'<button class="btn" type="submit"'+(S.busy?' disabled':'')+'>'+(reg?'Create account':'Sign in')+'</button></form>'+
'<p class="muted" style="font-size:13px">Everything you enter is saved in the StayDesk SQL database on the server.</p></section></div>';}


/* ================= LANDLORD ================= */
function landlordShell(content){
var rows=tenantRows().map(rentRow),owing=rows.filter(function(r){return r.bal>0;}).length,openI=D.issues.filter(function(i){return i.status!=='done';}).length;
var items=[['overview','Overview',ICON.grid,0],['properties','Properties',ICON.building,0],['applications','Applications',ICON.inbox,pendingCount()],['tenants','Tenants',ICON.users,0],['rent','Rent',ICON.cash,owing],['maintenance','Maintenance',ICON.wrench,openI],['inventory','Inventory',ICON.box,0]];
var nav=items.map(function(n){return '<button type="button" data-act="nav" data-v="'+n[0]+'"'+(S.view===n[0]?' aria-current="page"':'')+'>'+svg(n[2])+'<span class="lbl2">'+n[1]+'</span>'+(n[3]>0?'<span class="badge">'+n[3]+'</span>':'')+'</button>';}).join('');
var note='<div class="sidenote"><div style="font-weight:600;font-size:13px">'+esc(ME.name)+'</div><div class="muted" style="font-size:12px">Signed in as '+esc(ME.email)+'. Everything you enter is saved in the StayDesk SQL database.</div><button class="btn-sm" type="button" data-act="signOut">Sign out</button></div>';
return '<div class="shell"><aside class="side card"><div class="brand"><div class="logo">'+svg(ICON.home,20)+'</div><div><div style="font-size:16px;font-weight:700">StayDesk</div><div class="muted" style="font-size:12px">Landlord</div></div></div><nav class="nav" aria-label="Main">'+nav+'</nav>'+note+'</aside><main class="main">'+content+'</main></div>';}

function head(title,sub,extra){return '<div class="head"><div><h1>'+esc(title)+'</h1><p class="muted" style="margin-top:4px">'+esc(sub)+'</p></div>'+(extra||'')+'</div>';}
function remindBtn(rows){var n=rows.filter(function(r){return r.bal>0&&!r.reminded;}).length;return n?'<button class="btn" type="button" data-act="remindAll">Send '+n+' rent reminders</button>':'';}

function vOverview(){
if(!D.props.length)return head('Overview','Add a property to get started')+'<section class="card pad stack" style="align-items:flex-start"><h2 class="h2" style="font-size:18px">Add your first property</h2><p class="muted" style="max-width:52ch">Start with a property, then add its rooms, tenants and inventory.</p><button class="btn" type="button" data-act="nav" data-v="properties">Go to properties</button></section>';
var rows=tenantRows().map(rentRow),RM=D.rooms;
var occ=RM.filter(function(r){return r.status==='occupied';}).length,occP=RM.length?Math.round(occ/RM.length*100):0;
var exp=rows.reduce(function(a,r){return a+r.amt;},0),col=rows.reduce(function(a,r){return a+r.paid;},0),owing=rows.filter(function(r){return r.bal>0;});
var colP=exp?Math.round(col/exp*100):0,openI=D.issues.filter(function(i){return i.status!=='done';}),high=openI.filter(function(i){return i.priority==='High';});
function kpi(l,v,sub,bar){return '<div class="card kpi"><span class="muted" style="font-size:13px;font-weight:500">'+l+'</span><span class="v num">'+v+'</span>'+(bar!=null?'<div class="bar"><i style="width:'+bar+'%"></i></div>':'')+'<span class="muted" style="font-size:13px">'+sub+'</span></div>';}
var stats=D.props.map(function(p){var rs=RM.filter(function(r){return r.prop===p.id;}),o=rs.filter(function(r){return r.status==='occupied';}).length,v=rs.filter(function(r){return r.status==='vacant';}).length,m=rs.filter(function(r){return r.status==='maintenance';}).length;
return '<div style="padding:14px 0;border-bottom:1px solid var(--line2)"><div class="row" style="padding:0;border:0"><b>'+esc(p.name)+'</b><span class="num muted" style="font-size:13px">'+o+' of '+plural(rs.length,'room')+' occupied</span></div><div class="bar" style="margin:8px 0"><i style="width:'+(rs.length?Math.round(o/rs.length*100):0)+'%"></i></div><span class="muted" style="font-size:12px">'+esc([v+' vacant',m+' in maintenance',p.area].filter(Boolean).join(' · '))+'</span></div>';}).join('');
var ending=tenantRows().filter(function(t){return t.daysLeft!=null&&t.daysLeft<=90;}).sort(function(a,b){return a.daysLeft-b.daysLeft;}).slice(0,5).map(function(t){var r=roomById(t.room);return '<div class="row"><div><b>'+esc(t.name)+'</b><div class="muted" style="font-size:13px">'+esc(r.no+' · '+pname(r.prop))+'</div></div><div style="display:flex;gap:12px;align-items:center"><span class="num muted" style="font-size:13px">'+esc(t.leaseEnd)+'</span>'+chip(t.daysLeft<=30?'warn':'neutral',t.daysLeft<0?'Ended':t.daysLeft+' days')+'</div></div>';}).join('');
var att=owing.slice().sort(function(a,b){return a.rank-b.rank;}).slice(0,5).map(function(r){return '<div class="row"><div><b>'+esc(r.name)+'</b><div class="muted num" style="font-size:13px">'+esc(r.room)+' · '+money(r.bal)+' owing</div></div><div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;align-items:center">'+chip(r.kind,r.label)+'<button class="btn-sm" type="button" data-act="remind" data-id="'+r.id+'"'+(r.reminded?' disabled':'')+'>'+(r.reminded?'Reminded':'Remind')+'</button></div></div>';}).join('');
var urg=high.map(function(i){return '<div class="row"><div><b>'+esc(i.title)+'</b><div class="muted" style="font-size:13px">'+esc(locOf(i))+'</div></div>'+chip(ST_ISSUE[i.status].k,ST_ISSUE[i.status].l)+'</div>';}).join('');
var pend=pendingCount();
return head('Overview',LONGDATE+' · '+plural(D.props.length,'property','properties')+' · '+plural(RM.length,'room'),remindBtn(rows))+
(pend?'<div class="card pad row" style="padding:14px 20px"><span><b>'+plural(pend,'student application')+'</b> waiting for a decision</span><button class="btn-sm" type="button" data-act="nav" data-v="applications">Review</button></div>':'')+
'<div class="grid4">'+kpi('Occupancy',occP+'%',occ+' of '+plural(RM.length,'room')+' occupied',occP)+kpi('Rent collected',money(col),'of '+money(exp)+' due in '+MONTH,colP)+kpi('Outstanding rent',money(exp-col),plural(owing.length,'tenant')+' with a balance',null)+kpi('Open repairs',String(openI.length),high.length+' high priority',null)+'</div>'+
'<div class="cols"><div class="c3 stack"><section class="card pad"><h2 class="h2">Occupancy by property</h2>'+stats+'</section><section class="card pad"><h2 class="h2">Leases ending in the next 90 days</h2>'+(ending||'<p class="muted" style="margin-top:12px">No leases are ending soon.</p>')+'</section></div>'+
'<div class="c2 stack"><section class="card pad"><h2 class="h2">Rent needing attention</h2>'+(att||'<p class="muted" style="margin-top:12px">Nobody owes rent right now.</p>')+'</section><section class="card pad"><h2 class="h2">High-priority repairs</h2>'+(urg||'<p class="muted" style="margin-top:12px">No urgent repairs open.</p>')+'</section></div></div>';}

function vProperties(){
var out=head('Properties and rooms','Add properties and rooms, then select a room to see its tenant and inventory.');
out+='<form class="card form" data-form="addProp"><span class="formtitle">Add a property</span><label class="lbl grow">Property name<input class="field" id="f-prop" name="name" placeholder="e.g. Belhar House" required></label><button class="btn" type="submit">Add property</button></form>';
if(!D.props.length)return out;
var cur=propById(S.prop)||D.props[0];
var tabs=D.props.map(function(p){var rs=D.rooms.filter(function(r){return r.prop===p.id;}),o=rs.filter(function(r){return r.status==='occupied';}).length;return pill('pickProp','data-id="'+p.id+'"',p.name+' ('+o+'/'+rs.length+')',p.id===cur.id);}).join('');
out+='<div style="display:flex;flex-wrap:wrap;gap:8px">'+tabs+'</div>';
out+='<form class="card form" data-form="addRoom"><span class="formtitle">Add a room to '+esc(cur.name)+'</span><label class="lbl" style="width:130px">Room no.<input class="field" id="f-rno" name="no" required></label><label class="lbl">Type<select class="field" id="f-rtype" name="type">'+opts([['Single','Single'],['En-suite','En-suite'],['Studio','Studio'],['Shared','Shared']],'Single')+'</select></label><label class="lbl" style="width:170px">Rent a month (R)<input class="field" id="f-rrent" name="rent" inputmode="numeric"></label><div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap"><div id="rphotoPrev" class="ph" style="width:140px">'+svg(ICON.image,24)+'<span>Room photo</span></div><label class="lbl">Photo (optional)<input class="field" type="file" id="f-rphoto" name="photo" accept="image/*" style="padding:8px 10px"></label></div><button class="btn" type="submit">Add room</button></form>';
var pr=D.rooms.filter(function(r){return r.prop===cur.id;});
var fd=[['all','All'],['occupied','Occupied'],['vacant','Vacant'],['maintenance','Maintenance']];
out+='<div style="display:flex;flex-wrap:wrap;gap:8px">'+fd.map(function(f){var n=f[0]==='all'?pr.length:pr.filter(function(r){return r.status===f[0];}).length;return pill('roomFilter','data-v="'+f[0]+'"',f[1]+' '+n,S.roomFilter===f[0]);}).join('')+'</div>';
var shown=pr.filter(function(r){return S.roomFilter==='all'||r.status===S.roomFilter;});
var sel=pr.filter(function(r){return r.id===S.room;})[0]||pr[0]||null;
var tiles=shown.map(function(r){var t=D.tenants.filter(function(x){return x.id===r.tenant;})[0];return '<button type="button" class="room'+(sel&&sel.id===r.id?' sel':'')+'" data-act="selRoom" data-id="'+r.id+'" aria-pressed="'+(sel&&sel.id===r.id)+'">'+photoBox(r)+'<span class="row" style="padding:0;border:0;width:100%"><b style="font-size:16px">'+esc(r.no)+'</b>'+chip(ST_ROOM[r.status].k,ST_ROOM[r.status].l)+'</span><span style="font-weight:500">'+esc(t?t.name:(r.status==='vacant'?(D.listed[r.id]?'Vacant, listed':'Vacant'):'Under repair'))+'</span><span class="muted num" style="font-size:12px">'+esc(r.type)+' · '+money(r.rent)+'</span></button>';}).join('');
out+='<div class="cols"><section class="card pad c3"><h2 class="h2" style="margin-bottom:14px">'+esc(cur.name)+' · '+plural(shown.length,'room')+'</h2>'+(shown.length?'<div class="rooms">'+tiles+'</div>':'<p class="muted">No rooms to show yet. Add the first room above.</p>')+'</section>';
if(sel){var t=D.tenants.filter(function(x){return x.id===sel.tenant;})[0],row=t?rentRow(t):null,listed=!!D.listed[sel.id];
var body='';
if(sel.status==='occupied'&&t)body='<div class="well"><b style="font-size:15px">'+esc(t.name)+'</b><span class="muted" style="font-size:13px">'+esc(t.funding)+' · lease ends '+esc(t.leaseEnd)+'</span><div style="display:flex;gap:8px;flex-wrap:wrap">'+chip(row.kind,'Rent: '+row.label)+DOCS.map(function(d){var on=!!docInfo(t)[d[0]];var m=docInfo(t)[d[0]];return chip(on?'ok':'warn',d[1]+(on?'':' missing'))+(m?'<a style="font-size:12px" href="/api/documents/'+m.id+'" target="_blank" rel="noopener">open</a>':'');}).join('')+'</div><button class="btn-sm" style="align-self:flex-start" type="button" data-act="moveOut" data-id="'+t.id+'">Move tenant out</button></div>';
else if(sel.status==='vacant')body='<div class="well"><b>Ready for a new tenant</b><span class="muted" style="font-size:13px">'+(listed?'Students can see this room under Find a room.':'List it so students can find it and apply.')+'</span><button class="btn'+(listed?' grey':'')+'" type="button" data-act="toggleList" data-id="'+sel.id+'">'+(listed?'Remove from vacancy board':'List on vacancy board')+'</button><button class="btn-sm" type="button" data-act="delRoom" data-id="'+sel.id+'">Delete this room</button></div>';
else body='<div class="well warn">Not available to let while repairs are open.</div>';
var items=ROOM_ITEMS.map(function(n,i){var key=sel.id+':'+i,c=D.cond[key]||OVERRIDE[key]||'Good';return '<div class="row"><span>'+n+'</span><button class="btn-sm" type="button" data-act="cycleItem" data-key="'+key+'" data-cond="'+c+'" aria-label="'+n+' condition '+c+', change">'+chip(COND_KIND[c],c)+'</button></div>';}).join('');
out+='<section class="card pad c2 stack">'+photoBox(sel)+'<div style="display:flex;gap:8px;flex-wrap:wrap"><label class="btn-sm filebtn">'+(sel.photo?'Change photo':'Add photo')+'<input class="vh" type="file" accept="image/*" id="f-photo-'+sel.id+'" data-photo="'+sel.id+'"></label>'+(sel.photo?'<button class="btn-sm" type="button" data-act="delPhoto" data-id="'+sel.id+'">Remove photo</button>':'')+'</div><div class="row" style="align-items:flex-start;padding:0;border:0"><div><h2 class="h2" style="font-size:18px">Room '+esc(sel.no)+'</h2><span class="muted" style="font-size:13px">'+esc(pname(sel.prop))+' · '+esc(sel.type)+' · '+money(sel.rent)+' a month</span></div>'+chip(ST_ROOM[sel.status].k,ST_ROOM[sel.status].l)+'</div>'+body+'<div><h3 class="h2" style="font-size:14px">Room inventory</h3>'+items+'<p class="muted" style="font-size:12px;margin-top:10px">Tap a condition to update it during a move-in or move-out check.</p></div></section>';}
return out+'</div>';}

function vApplications(){
var list=D.applications.slice().sort(function(a,b){return (a.status==='pending'?0:1)-(b.status==='pending'?0:1);});
var out=head('Applications',plural(pendingCount(),'application')+' waiting for a decision');
if(!list.length)return out+'<section class="card">'+empty('No applications yet. List a vacant room on the vacancy board and students can apply for it.')+'</section>';
return out+'<div class="stack">'+list.map(function(a){var r=roomById(a.roomId),vac=r&&r.status==='vacant';
var st=a.status==='pending'?chip('warn','Pending'):a.status==='approved'?chip('ok','Approved'):chip('neutral','Declined');
var actions=a.status==='pending'?'<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" type="button" data-act="approve" data-id="'+a.id+'"'+(vac?'':' disabled')+'>Approve and add as tenant</button><button class="btn-sm" type="button" data-act="decline" data-id="'+a.id+'">Decline</button></div>'+(vac?'':'<p class="muted" style="font-size:13px">This room is no longer vacant.</p>'):(a.note?'<p class="muted" style="font-size:13px">'+esc(a.note)+'</p>':'');
return '<article class="card pad stack" style="gap:12px"><div class="row" style="padding:0;border:0;align-items:flex-start"><div style="display:flex;gap:12px;align-items:center"><span class="avatar">'+esc(initials(a.name))+'</span><div><b>'+esc(a.name)+'</b><div class="muted" style="font-size:13px">Room '+esc(r?r.no:'?')+' · '+esc(r?pname(r.prop):'')+' · applied '+esc(a.date)+'</div></div></div>'+st+'</div><div class="muted" style="font-size:13px">'+esc(a.funding)+(a.moveIn?' · wants to move in '+esc(a.moveIn):'')+(a.phone?' · '+esc(a.phone):'')+'</div>'+(a.message?'<p style="max-width:70ch">'+esc(a.message)+'</p>':'')+actions+'</article>';}).join('')+'</div>';}

function vTenants(){
var tr=tenantRows(),q=S.query.trim().toLowerCase();
var vac=D.rooms.filter(function(r){return r.status==='vacant';});
var out=head('Tenants',plural(tr.length,'active lease'));
if(vac.length)out+='<form class="card form" data-form="addTenant"><span class="formtitle">Add a tenant</span><label class="lbl grow">Full name<input class="field" id="f-tname" name="name" required></label><label class="lbl">Room<select class="field" id="f-troom" name="room">'+opts(vac.map(function(r){return [r.id,r.no+' · '+pname(r.prop)];}),'')+'</select></label><label class="lbl">Who pays<select class="field" id="f-tfund" name="funding">'+opts([['Parent-paid','Parent-paid'],['NSFAS','NSFAS'],['Bursary','Bursary'],['Self-paid','Self-paid']],'Parent-paid')+'</select></label><label class="lbl">Lease ends<input class="field" type="date" id="f-tlease" name="lease"></label><button class="btn" type="submit">Add tenant</button></form>';
else out+='<section class="card msg">To add a tenant directly you need a vacant room. Add one under Properties, or approve a student application.</section>';
var rows=tr.filter(function(t){var r=roomById(t.room);return !q||(t.name+' '+r.no+' '+t.funding+' '+pname(r.prop)).toLowerCase().indexOf(q)>-1;});
out+='<div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center"><input class="field" type="search" id="f-q" data-bind="query" value="'+esc(S.query)+'" placeholder="Search by name, room or funding" aria-label="Search tenants" style="flex:1 1 280px;max-width:420px"><span class="muted num">'+rows.length+' of '+tr.length+' shown</span></div>';
out+='<section class="card tw"><table class="tbl"><thead><tr><th>Tenant</th><th>Room</th><th>Funding</th><th>Lease ends</th><th>Documents</th><th>Rent</th></tr></thead><tbody>'+rows.map(function(t){var r=roomById(t.room),rr=rentRow(t);return '<tr><td><div style="display:flex;align-items:center;gap:12px"><span class="avatar">'+esc(initials(t.name))+'</span><b>'+esc(t.name)+'</b></div></td><td><b>'+esc(r.no)+'</b><br><span class="muted" style="font-size:12px">'+esc(pname(r.prop))+'</span></td><td>'+esc(t.funding)+'</td><td class="num">'+esc(t.leaseEnd)+'</td><td>'+chip(t.docs===3?'ok':'warn',t.docs+'/3 on file')+DOCS.map(function(d){var m=t.documents[d[0]];return m?'<div style="font-size:12px"><a href="/api/documents/'+m.id+'" target="_blank" rel="noopener">'+esc(d[1])+'</a></div>':'';}).join('')+'</td><td>'+chip(rr.kind,rr.label)+'</td></tr>';}).join('')+'</tbody></table>'+(rows.length?'':empty('No tenants to show.'))+'</section>';
return out;}

function vRent(){
var rows=tenantRows().map(rentRow),exp=rows.reduce(function(a,r){return a+r.amt;},0),col=rows.reduce(function(a,r){return a+r.paid;},0),owing=rows.filter(function(r){return r.bal>0;});
function k(l,v,s){return '<div class="card kpi"><span class="muted" style="font-size:13px;font-weight:500">'+l+'</span><span class="v num" style="font-size:26px">'+v+'</span><span class="muted" style="font-size:13px">'+s+'</span></div>';}
var shown=rows.filter(function(r){return S.rentFilter==='all'||(S.rentFilter==='paid'?r.bal===0:r.bal>0);});
var fl=[['all','All tenants '+rows.length],['outstanding','Outstanding '+owing.length],['paid','Paid '+(rows.length-owing.length)]];
return head('Rent',MONTH+' '+NOW.getFullYear()+' · due on the 1st of the month (or the lease start date)',remindBtn(rows))+
'<div class="grid4">'+k('Expected for '+MONTH,money(exp),plural(rows.length,'active lease'))+k('Collected so far',money(col),(exp?Math.round(col/exp*100):0)+'% of expected rent')+k('Still to collect',money(exp-col),plural(owing.length,'tenant')+', '+owing.filter(function(r){return r.status==='nsfas';}).length+' waiting on NSFAS')+'</div>'+
'<div style="display:flex;flex-wrap:wrap;gap:8px">'+fl.map(function(f){return pill('rentFilter','data-v="'+f[0]+'"',f[1],S.rentFilter===f[0]);}).join('')+'</div>'+
'<section class="card tw"><table class="tbl" style="min-width:820px"><thead><tr><th>Tenant</th><th>Room</th><th>Rent</th><th>Paid</th><th>Balance</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+shown.map(function(r){return '<tr><td><b>'+esc(r.name)+'</b></td><td>'+esc(r.room)+'</td><td class="num">'+money(r.amt)+'</td><td class="num">'+money(r.paid)+'</td><td class="num"><b>'+money(r.bal)+'</b></td><td>'+chip(r.kind,r.label)+'</td><td>'+(r.bal>0?'<div style="display:flex;gap:8px"><button class="btn-sm" type="button" data-act="remind" data-id="'+r.id+'"'+(r.reminded?' disabled':'')+'>'+(r.reminded?'Reminded':'Remind')+'</button><button class="btn-sm" type="button" data-act="markPaid" data-id="'+r.id+'">Mark paid</button></div>':'')+'</td></tr>';}).join('')+'</tbody></table>'+(shown.length?'':empty('No rent to show yet. Rent appears once you add tenants.'))+'</section>';}

function vMaintenance(){
var lo=[['','Location not set']].concat(D.props.map(function(p){return ['prop:'+p.id,'Shared · '+p.name];})).concat(D.rooms.map(function(r){return ['room:'+r.id,r.no+' · '+pname(r.prop)];}));
var open=D.issues.filter(function(i){return i.status!=='done';});
var out=head('Maintenance',plural(open.length,'open request')+' · '+open.filter(function(i){return i.priority==='High';}).length+' high priority');
out+='<form class="card form" data-form="addIssue"><span class="formtitle">Log a request</span><label class="lbl grow">What needs fixing?<input class="field" id="f-ititle" name="title" required></label><label class="lbl">Location<select class="field" id="f-iloc" name="loc">'+opts(lo,'')+'</select></label><label class="lbl">Priority<select class="field" id="f-iprio" name="priority">'+opts([['Low','Low'],['Medium','Medium'],['High','High']],'Medium')+'</select></label><button class="btn" type="submit">Add request</button></form>';
out+='<div class="grid4" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr));align-items:flex-start">'+[['new','Reported'],['progress','In progress'],['done','Resolved']].map(function(c){var its=D.issues.filter(function(i){return i.status===c[0];});
return '<section class="board"><div class="row" style="padding:0 4px;border:0"><h2 class="h2">'+c[1]+'</h2><b class="num muted">'+its.length+'</b></div>'+its.map(function(i){return '<article class="card" style="padding:14px;display:flex;flex-direction:column;gap:10px"><div class="row" style="padding:0;border:0;align-items:flex-start"><b style="line-height:1.4">'+esc(i.title)+'</b>'+chip(PRIO_KIND[i.priority],i.priority+' priority')+'</div><span class="muted" style="font-size:13px">'+esc(locOf(i))+' · '+esc(i.date)+(i.reporter?' · reported by '+esc(i.reporter):'')+'</span>'+(i.details?'<p style="font-size:13px">'+esc(i.details)+'</p>':'')+(i.status!=='done'?'<button class="btn-sm" type="button" data-act="advance" data-id="'+i.id+'">'+(i.status==='new'?'Start work':'Mark resolved')+'</button>':'')+'</article>';}).join('')+(its.length?'':'<p class="muted" style="padding:8px 4px;font-size:13px">Nothing here.</p>')+'</section>';}).join('')+'</div>';
return out;}

function vInventory(){
var assets=D.assets.filter(function(a){return (S.invProp==='all'||a.prop===S.invProp)&&(!S.invAttention||a.cond!=='Good');});
var stock=D.stock.filter(function(x){return S.invProp==='all'||x.where===pname(S.invProp)||x.where==='All properties';});
var tabs=[['all','All properties']].concat(D.props.map(function(p){return [p.id,p.name];})).map(function(p){return pill('invProp','data-v="'+p[0]+'"',p[1],S.invProp===p[0]);}).join('');
var out=head('Inventory','Shared assets and consumables across your properties');
out+='<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">'+tabs+pill('invAttention','','Needs attention only',S.invAttention)+'</div>';
out+='<section class="card"><div class="pad" style="padding-bottom:12px"><h2 class="h2">Shared assets</h2></div>'+(D.props.length?'<form class="form" data-form="addAsset" style="padding-top:0"><label class="lbl grow">Asset<input class="field" id="f-aname" name="name" placeholder="e.g. Washing machine" required></label><label class="lbl">Property<select class="field" id="f-aprop" name="prop">'+opts(D.props.map(function(p){return [p.id,p.name];}),S.invProp==='all'?'':S.invProp)+'</select></label><label class="lbl">Category<select class="field" id="f-acat" name="cat">'+opts(['Kitchen','Plumbing','Laundry','Security','Safety','Internet','Furniture','Other'].map(function(c){return [c,c];}),'Kitchen')+'</select></label><button class="btn" type="submit">Add asset</button></form>':'')+
'<div class="tw"><table class="tbl"><thead><tr><th>Asset</th><th>Property</th><th>Category</th><th>Condition</th><th>Last checked</th><th></th></tr></thead><tbody>'+assets.map(function(a){return '<tr><td><b>'+esc(a.name)+'</b></td><td>'+esc(pname(a.prop))+'</td><td>'+esc(a.category)+'</td><td><button class="btn-sm" type="button" data-act="cycleAsset" data-id="'+a.id+'" aria-label="'+esc(a.name)+' condition '+a.cond+', change">'+chip(COND_KIND[a.cond],a.cond)+'</button></td><td class="num muted">'+esc(a.checked)+'</td><td><button class="btn-sm" type="button" data-act="delAsset" data-id="'+a.id+'" aria-label="Remove '+esc(a.name)+'">Remove</button></td></tr>';}).join('')+'</tbody></table></div>'+(assets.length?'':empty('No assets to show.'))+'</section>';
out+='<section class="card"><div class="pad" style="padding-bottom:12px"><h2 class="h2">Consumables and spares</h2></div><form class="form" data-form="addStock" style="padding-top:0"><label class="lbl grow">Item<input class="field" id="f-sname" name="name" placeholder="e.g. Gas bottles" required></label><label class="lbl" style="width:120px">In stock<input class="field" id="f-sqty" name="qty" inputmode="numeric"></label><label class="lbl" style="width:120px">Minimum<input class="field" id="f-smin" name="min" inputmode="numeric"></label><button class="btn" type="submit">Add item</button></form>'+
'<div class="tw"><table class="tbl"><thead><tr><th>Item</th><th>Location</th><th>In stock</th><th>Minimum</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+stock.map(function(x){var low=x.qty<x.min;return '<tr><td><b>'+esc(x.name)+'</b></td><td>'+esc(x.where)+'</td><td class="num">'+x.qty+'</td><td class="num muted">'+x.min+'</td><td>'+chip(low?'bad':'ok',low?'Low stock':'OK')+'</td><td><div style="display:flex;gap:8px">'+(low?'<button class="btn-sm" type="button" data-act="restock" data-id="'+x.id+'">Restock</button>':'')+'<button class="btn-sm" type="button" data-act="delStock" data-id="'+x.id+'" aria-label="Remove '+esc(x.name)+'">Remove</button></div></td></tr>';}).join('')+'</tbody></table></div>'+(stock.length?'':empty('No consumables tracked yet.'))+'</section>';
return out;}

/* ================= STUDENT ================= */
var H1='font-size:26px;font-weight:650;letter-spacing:-.02em';
function myLease(){return ST.home&&ST.home.lease?ST.home.lease:null;}
function studentShell(content){
var mine=ST.apps.length;
var tabs=[['find','Find a room'],['applications','My applications'+(mine?' ('+mine+')':'')],['room','My room'],['rent','Rent'],['faults','Report a fault']];
return '<div class="sapp"><div class="stop"><div class="brand"><div class="logo">'+svg(ICON.home,20)+'</div><div><div style="font-size:16px;font-weight:700">StayDesk</div><div class="muted" style="font-size:12px">Student · '+esc(ME.name)+'</div></div></div><button class="btn-sm" type="button" data-act="signOut">Sign out</button></div>'+
'<nav class="tabs" aria-label="Student">'+tabs.map(function(t){return '<button type="button" data-act="nav" data-v="'+t[0]+'"'+(S.view===t[0]?' aria-current="page"':'')+'>'+esc(t[1])+'</button>';}).join('')+'</nav>'+content+'</div>';}

function sNoRoom(){return '<section class="card pad stack" style="align-items:flex-start"><h2 class="h2" style="font-size:18px">You don\'t have a room yet</h2><p class="muted" style="max-width:52ch">Once a landlord approves your application, your room, rent and repairs show up here.</p><button class="btn" type="button" data-act="nav" data-v="find">Find a room</button></section>';}
function listRooms(){return ST.listings.map(function(l){return {id:String(l.id),no:l.no,type:l.type,rent:l.rent,photo:l.photoUrl,prop:String(l.property.id),propName:l.property.name,area:l.property.area||'',includes:l.includes||[]};});}

function sFind(){
var listed=listRooms();
var types=[],props=[];listed.forEach(function(r){if(types.indexOf(r.type)<0)types.push(r.type);if(!props.some(function(p){return p[0]===r.prop;}))props.push([r.prop,r.propName]);});
var max=parseInt(S.fMax,10)||0;
var shown=listed.filter(function(r){return (!S.fType||r.type===S.fType)&&(!S.fProp||r.prop===S.fProp)&&(!max||r.rent<=max);});
var out='<div><h1 style="'+H1+'">Find a room</h1><p class="muted" style="margin-top:4px">'+plural(shown.length,'room')+' available now</p></div>';
out+='<div style="display:flex;flex-wrap:wrap;gap:12px"><label class="lbl">Property<select class="field" id="f-fprop" data-bind="fProp">'+opts([['','Any property']].concat(props),S.fProp)+'</select></label><label class="lbl">Room type<select class="field" id="f-ftype" data-bind="fType">'+opts([['','Any type']].concat(types.map(function(t){return [t,t];})),S.fType)+'</select></label><label class="lbl">Max rent (R)<input class="field" id="f-fmax" data-bind="fMax" inputmode="numeric" value="'+esc(S.fMax)+'" placeholder="e.g. 3500" style="width:150px"></label></div>';
if(!shown.length)return out+'<section class="card">'+empty(listed.length?'No rooms match those filters.':'No rooms are listed right now. Check back soon, landlords list new rooms here.')+'</section>';
out+='<div class="lgrid">'+shown.map(function(r){var applied=ST.apps.some(function(a){return String(a.roomId)===r.id&&a.status==='pending';});
return '<article class="card listing">'+photoBox(r)+'<div><h2 class="h2" style="font-size:17px">'+esc(r.propName)+'</h2><span class="muted" style="font-size:13px">'+esc(r.area?r.area+' · ':'')+'Room '+esc(r.no)+'</span></div><div class="price num">'+money(r.rent)+'<small> a month</small></div><div style="display:flex;gap:8px;flex-wrap:wrap">'+chip('neutral',r.type)+chip('ok','Available')+'</div><p class="muted" style="font-size:13px">Includes '+esc(r.includes.join(', ').toLowerCase())+'.</p>'+(applied?'<button class="btn-sm" type="button" disabled>Application sent</button>':'<button class="btn" type="button" data-act="openApply" data-id="'+r.id+'">Apply for this room</button>')+'</article>';}).join('')+'</div>';
return out;}

function sApply(){
var r=listRooms().filter(function(x){return x.id===S.applyRoom;})[0];if(!r)return '';
return '<div class="overlay" data-act="closeApply" data-overlay="1"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="applyTitle"><div><h2 id="applyTitle" style="font-size:20px;font-weight:650">Apply for room '+esc(r.no)+'</h2><p class="muted">'+esc(r.propName)+' · '+esc(r.type)+' · '+money(r.rent)+' a month</p></div>'+
'<form class="stack" style="gap:12px" data-form="apply"><label class="lbl">Cellphone number<input class="field" id="f-phone" name="phone" inputmode="tel" value="'+esc(ME.phone||'')+'"></label><label class="lbl">Who pays your rent?<select class="field" id="f-fund" name="funding">'+opts([['Parent-paid','Parent or guardian'],['NSFAS','NSFAS'],['Bursary','Bursary'],['Self-paid','I pay it myself']],'Parent-paid')+'</select></label><label class="lbl">Move-in date<input class="field" type="date" id="f-move" name="moveIn"></label><label class="lbl">A few words about you<textarea class="field" id="f-msg" name="message" placeholder="Course, year of study, anything the landlord should know"></textarea></label><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" type="submit">Send application</button><button class="btn-sm" type="button" data-act="closeApply">Cancel</button></div></form></div></div>';}

function sApplications(){
var mine=ST.apps;
var out='<div><h1 style="'+H1+'">My applications</h1><p class="muted" style="margin-top:4px">Landlords reply here.</p></div>';
if(!mine.length)return out+'<section class="card pad stack" style="align-items:flex-start"><p class="muted">You haven\'t applied for a room yet.</p><button class="btn" type="button" data-act="nav" data-v="find">Find a room</button></section>';
return out+mine.map(function(a){
var st=a.status==='pending'?chip('warn','Waiting for the landlord'):a.status==='approved'?chip('ok','Approved'):chip('neutral','Declined');
return '<article class="card pad stack" style="gap:10px"><div class="row" style="padding:0;border:0;align-items:flex-start"><div><b>Room '+esc(a.roomNo)+' · '+esc(a.propertyName)+'</b><div class="muted" style="font-size:13px">Applied '+esc(shortISO(a.createdAt))+' · '+money(a.roomRent)+' a month</div></div>'+st+'</div>'+
(a.status==='approved'?'<p>Your room is confirmed. Open My room to see your lease and inventory.</p><div><button class="btn" type="button" data-act="nav" data-v="room">Go to My room</button></div>':'')+(a.note?'<p class="muted">'+esc(a.note)+'</p>':'')+
(a.status==='pending'?'<div><button class="btn-sm" type="button" data-act="withdraw" data-id="'+a.id+'">Withdraw application</button></div>':'')+'</article>';}).join('');}

function sDocs(){var docs={};ST.home.documents.forEach(function(d){docs[d.kind]=d;});
return '<section class="card pad stack" style="gap:12px"><div><h2 class="h2">My documents</h2><p class="muted" style="font-size:13px;margin-top:4px">Your landlord needs these three. PDF, JPG or PNG, up to 10 MB. Only you and your landlord can open them.</p></div>'+
DOCS.map(function(d){var m=docs[d[0]],on=m&&m.uploaded;
return '<div class="doc'+(on?' on':'')+'"><span class="avatar">'+svg(ICON.file,16)+'</span><div style="flex:1 1 180px;min-width:0"><b>'+d[1]+'</b><div class="muted" style="font-size:13px;overflow-wrap:anywhere">'+(on?'<a href="/api/documents/'+m.id+'" target="_blank" rel="noopener">'+esc(m.fileName)+'</a> · added '+esc(shortISO(m.uploadedAt)):d[2])+'</div></div>'+chip(on?'ok':'warn',on?'On file':'Missing')+'<label class="btn-sm filebtn">'+(on?'Replace':'Upload')+'<input class="vh" type="file" id="f-doc-'+d[0]+'" data-doc="'+d[0]+'" accept="application/pdf,image/jpeg,image/png"></label></div>';}).join('')+'</section>';}

function sRoom(){
var l=myLease();if(!l)return sNoRoom();
var r=l.room,items=r.items.map(function(it){return '<div class="row"><span>'+esc(it.name)+'</span>'+chip(COND_KIND[it.cond],it.cond)+'</div>';}).join('');
return '<div><h1 style="'+H1+'">My room</h1><p class="muted" style="margin-top:4px">'+esc(l.property.name)+'</p></div>'+
'<section class="card pad stack" style="gap:12px">'+photoBox({no:r.no,photo:r.photoUrl})+'<div class="row" style="padding:0;border:0;align-items:flex-start"><div><h2 class="h2" style="font-size:20px">Room '+esc(r.no)+'</h2><span class="muted">'+esc(r.type)+'</span></div><div class="num" style="font-size:22px;font-weight:650">'+money(r.rent)+'<span class="muted" style="font-size:13px;font-weight:500"> a month</span></div></div>'+
'<div class="row"><span class="muted">Lease ends</span><b class="num">'+esc(l.endDate?fmtISO(l.endDate):'Not set')+'</b></div><div class="row"><span class="muted">Rent paid by</span><b>'+esc(l.funding)+'</b></div></section>'+sDocs()+
'<section class="card pad"><h2 class="h2">Room condition</h2><p class="muted" style="font-size:13px;margin:4px 0 8px">As recorded by your landlord. Check it on move-in and tell them about anything wrong.</p>'+items+'</section>';}

function sRent(){
var l=myLease();if(!l)return sNoRoom();
var p=ST.home.payment;if(!p)return '<div><h1 style="'+H1+'">Rent</h1></div><section class="card pad"><p class="muted">Your first rent line appears when your lease starts.</p></section>';
var st=RS_MAP[p.displayStatus]||'due',meta=RENT_META[st]||RENT_META.due,bal=p.amountDue-p.amountPaid,nsfas=l.funding==='NSFAS';
return '<div><h1 style="'+H1+'">Rent</h1><p class="muted" style="margin-top:4px">'+MONTH+' '+NOW.getFullYear()+' · due '+esc(fmtISO(p.dueDate))+'</p></div>'+
'<section class="card pad stack" style="gap:12px"><div class="row" style="padding:0;border:0"><div><span class="muted">Amount for '+MONTH+'</span><div class="num" style="font-size:30px;font-weight:650;letter-spacing:-.02em">'+money(p.amountDue)+'</div></div>'+chip(meta.k,meta.l)+'</div>'+
(bal>0&&bal<p.amountDue?'<div class="row"><span class="muted">Still to pay</span><b class="num">'+money(bal)+'</b></div>':'')+
'<div class="row"><span class="muted">Payment reference</span><b>'+esc(p.reference)+'</b></div>'+
(nsfas?'<p class="muted">Your rent is funded by NSFAS, so payments follow the NSFAS schedule. Your landlord marks it paid once the money arrives.</p>':'<p class="muted">Pay your landlord using the reference above. Ask them for their banking details if you don\'t have them yet.</p>')+
(p.status==='paid'?'<p style="font-weight:600">Nothing to pay. Thank you.</p>':p.status==='reported'?'<p class="muted">You told your landlord you\'ve paid. They\'ll confirm it once they see the payment.</p>':'<div><button class="btn" type="button" data-act="reportPaid">I\'ve paid this month\'s rent</button></div>')+'</section>';}

function sFaults(){
var l=myLease();if(!l)return sNoRoom();
var mine=ST.home.issues;
return '<div><h1 style="'+H1+'">Report a fault</h1><p class="muted" style="margin-top:4px">Room '+esc(l.room.no)+' · '+esc(l.property.name)+'</p></div>'+
'<form class="card pad stack" style="gap:12px" data-form="fault"><label class="lbl">What\'s wrong?<input class="field" id="f-ft" name="title" required placeholder="e.g. No hot water"></label><label class="lbl">How urgent is it?<select class="field" id="f-fp" name="priority">'+opts([['Low','Can wait'],['Medium','Needs fixing soon'],['High','Urgent: safety, water or power']],'Medium')+'</select></label><label class="lbl">Details<textarea class="field" id="f-fd" name="details" placeholder="Where exactly, and since when?"></textarea></label><div><button class="btn" type="submit">Send to my landlord</button></div></form>'+
'<section class="card pad"><h2 class="h2">Your reports</h2>'+(mine.length?mine.map(function(i){return '<div class="row"><div><b>'+esc(i.title)+'</b><div class="muted" style="font-size:13px">Reported '+esc(shortISO(i.createdAt))+'</div></div>'+chip(ST_ISSUE[i.status].k,ST_ISSUE[i.status].l)+'</div>';}).join(''):'<p class="muted" style="margin-top:8px">No reports yet.</p>')+'</section>';}

/* ================= render ================= */
function render(){
var ae=document.activeElement,fid=ae&&ae.id,ss=null,se=null;
try{if(ae&&ae.selectionStart!=null){ss=ae.selectionStart;se=ae.selectionEnd;}}catch(x){}
var html;
if(!BOOT)html='<div class="landing"><p class="muted">Loading…</p></div>';
else if(!ME)html=authScreen();
else if(ME.role==='landlord'){var V={overview:vOverview,properties:vProperties,applications:vApplications,tenants:vTenants,rent:vRent,maintenance:vMaintenance,inventory:vInventory};html=landlordShell((V[S.view]||vOverview)());}
else{var W={find:sFind,applications:sApplications,room:sRoom,rent:sRent,faults:sFaults};html=studentShell((W[S.view]||sFind)())+(S.applyRoom?sApply():'');}
document.getElementById('app').innerHTML=html;
if(fid){var el=document.getElementById(fid);if(el){el.focus();try{if(ss!=null)el.setSelectionRange(ss,se);}catch(x){}}}
if(S.applyRoom){var ov=document.querySelector('.modal');if(ov&&!ov.contains(document.activeElement)){var f=ov.querySelector('input,select,textarea');if(f)f.focus();}}
}

/* ================= actions (every one is saved to the database) ================= */
var LL='/api/landlord/',SS='/api/student/';
function num(s){return Number(s);}
function tenantById(id){return D.tenants.filter(function(t){return t.id===id;})[0];}
var ACT={
nav:function(el){S.view=el.dataset.v;window.scrollTo(0,0);if(ME&&ME.role==='student')reload();else render();},
authMode:function(el){AUTH.mode=el.dataset.v;AUTH.err='';render();},
authRole:function(el){AUTH.role=el.dataset.v;render();},
signOut:function(){api('POST','/api/auth/logout').catch(function(){}).then(function(){ME=null;D=emptyData();ST=emptyStudent();S.view='';S.applyRoom='';AUTH.err='';render();});},
pickProp:function(el){S.prop=el.dataset.id;S.room='';render();},
roomFilter:function(el){S.roomFilter=el.dataset.v;render();},
selRoom:function(el){S.room=el.dataset.id;render();},
rentFilter:function(el){S.rentFilter=el.dataset.v;render();},
invProp:function(el){S.invProp=el.dataset.v;render();},
invAttention:function(){S.invAttention=!S.invAttention;render();},
toggleList:function(el){var id=el.dataset.id,on=!D.listed[id];run(api('PATCH',LL+'rooms/'+num(id),{listed:on}),on?'Room listed. Students can now see and apply for it.':'Room removed from the vacancy board.');},
delRoom:function(el){var r=roomById(el.dataset.id);S.room='';run(api('DELETE',LL+'rooms/'+num(el.dataset.id)),'Room '+(r?r.no:'')+' deleted.');},
moveOut:function(el){var t=tenantById(el.dataset.id);run(api('DELETE',LL+'leases/'+num(el.dataset.id)),(t?t.name:'Tenant')+' moved out.');},
delPhoto:function(el){run(api('DELETE',LL+'rooms/'+num(el.dataset.id)+'/photo'),'Photo removed.');},
cycleItem:function(el){var k=el.dataset.key.split(':');run(api('PUT',LL+'rooms/'+num(k[0])+'/items/'+num(k[1]),{cond:COND_NEXT[el.dataset.cond]}));},
cycleAsset:function(el){var a=D.assets.filter(function(x){return x.id===el.dataset.id;})[0];if(a)run(api('PATCH',LL+'assets/'+num(a.id),{cond:COND_NEXT[a.cond]}));},
delAsset:function(el){run(api('DELETE',LL+'assets/'+num(el.dataset.id)),'Asset removed.');},
delStock:function(el){run(api('DELETE',LL+'stock/'+num(el.dataset.id)),'Item removed.');},
restock:function(el){var x=D.stock.filter(function(y){return y.id===el.dataset.id;})[0];if(x)run(api('PATCH',LL+'stock/'+num(x.id),{qty:Math.max(x.min*2,x.qty)}),x.name+' restocked.');},
advance:function(el){var i=D.issues.filter(function(x){return x.id===el.dataset.id;})[0];if(i)run(api('PATCH',LL+'issues/'+num(i.id),{status:i.status==='new'?'progress':'done'}));},
remind:function(el){var rr=tenantRows().map(rentRow).filter(function(r){return r.id===el.dataset.id;})[0];if(!rr||!rr.payId)return;run(api('POST',LL+'payments/'+rr.payId+'/remind'),'Reminder recorded for '+rr.name+' (not sent yet: WhatsApp is not connected).');},
remindAll:function(){var rows=tenantRows().map(rentRow).filter(function(r){return r.bal>0&&!r.reminded&&r.payId;});if(!rows.length)return;
Promise.all(rows.map(function(r){return api('POST',LL+'payments/'+r.payId+'/remind');})).then(function(){return reload(rows.length+' reminders recorded (not sent yet: WhatsApp is not connected).');}).catch(fail);},
markPaid:function(el){var rr=tenantRows().map(rentRow).filter(function(r){return r.id===el.dataset.id;})[0];if(rr&&rr.payId)run(api('POST',LL+'payments/'+rr.payId+'/paid',{}),rr.name+' marked as paid for '+MONTH+'.');},
approve:function(el){run(api('POST',LL+'applications/'+num(el.dataset.id)+'/approve',{}),'Application approved. The student now has a lease.');},
decline:function(el){run(api('POST',LL+'applications/'+num(el.dataset.id)+'/decline',{}),'Application declined.');},
openApply:function(el){S.applyRoom=el.dataset.id;render();},
closeApply:function(el,ev){if(el.dataset.overlay&&ev.target!==el)return;S.applyRoom='';render();},
withdraw:function(el){run(api('DELETE',SS+'applications/'+num(el.dataset.id)),'Application withdrawn.');},
reportPaid:function(){run(api('POST',SS+'rent/report-paid',{}),'Your landlord has been told. They\'ll confirm once they see the payment.');}
};
function uploadPhoto(roomId,file,msg){shrinkPhoto(file,function(blob){if(!blob){toast('That file could not be read as an image.');return;}var fd=new FormData();fd.append('photo',blob,'room.jpg');run(api('POST',LL+'rooms/'+num(roomId)+'/photo',fd),msg||'Photo saved.');});}
var FORM={
auth:function(f){var reg=AUTH.mode==='register',body={email:f.get('email').trim(),password:f.get('password')};
if(reg){body.role=AUTH.role;body.name=f.get('name').trim();body.phone=(f.get('phone')||'').trim();}
S.busy=true;AUTH.err='';
api('POST','/api/auth/'+(reg?'register':'login'),body).then(function(r){ME=r.user;S.view=ME.role==='student'?'find':'overview';return loadAll();}).then(function(){S.busy=false;render();}).catch(function(e){S.busy=false;ME=null;AUTH.err=e.message||'Could not sign in.';render();});},
addProp:function(f){var n=f.get('name').trim();if(!n)return;api('POST',LL+'properties',{name:n}).then(function(p){S.prop=String(p.id);S.room='';return reload(n+' added. Now add its rooms.');}).catch(fail);},
addRoom:function(f){var cur=propById(S.prop)||D.props[0],no=f.get('no').trim();if(!cur||!no)return;var type=f.get('type'),rentTxt=String(f.get('rent')).replace(/\D/g,''),body={no:no,type:type};if(rentTxt)body.rent=parseInt(rentTxt,10);
var file=f.get('photo'),msg='Room '+no+' added to '+cur.name+'.';
api('POST',LL+'properties/'+num(cur.id)+'/rooms',body).then(function(room){S.room=String(room.id);
if(file&&file.size){shrinkPhoto(file,function(blob){if(!blob){reload(msg+' The photo could not be read.');return;}var fd=new FormData();fd.append('photo',blob,'room.jpg');api('POST',LL+'rooms/'+room.id+'/photo',fd).then(function(){return reload(msg);}).catch(function(e){reload().then(function(){toast(msg+' Photo not saved: '+e.message);});});});}
else return reload(msg);}).catch(fail);},
addTenant:function(f){var name=f.get('name').trim(),rid=f.get('room');if(!name||!rid)return;var body={name:name,funding:f.get('funding')};if(f.get('lease'))body.leaseEnd=f.get('lease');run(api('POST',LL+'rooms/'+num(rid)+'/tenant',body),name+' added.');},
addIssue:function(f){var title=f.get('title').trim();if(!title)return;var loc=f.get('loc'),body={title:title,priority:f.get('priority')};if(loc.indexOf('room:')===0)body.roomId=num(loc.slice(5));else if(loc.indexOf('prop:')===0)body.propertyId=num(loc.slice(5));else if(D.props[0])body.propertyId=num(D.props[0].id);
run(api('POST',LL+'issues',body),'Request logged.');},
addAsset:function(f){var n=f.get('name').trim(),p=f.get('prop');if(!n||!p)return;run(api('POST',LL+'assets',{propertyId:num(p),name:n,category:f.get('cat')}),n+' added to '+pname(p)+'.');},
addStock:function(f){var n=f.get('name').trim();if(!n)return;var body={name:n,qty:parseInt(f.get('qty'),10)||0,minQty:parseInt(f.get('min'),10)||0};if(S.invProp!=='all')body.propertyId=num(S.invProp);run(api('POST',LL+'stock',body),n+' added.');},
apply:function(f){var rid=S.applyRoom;if(!rid)return;var body={roomId:num(rid),phone:f.get('phone').trim(),funding:f.get('funding'),message:f.get('message').trim()};if(f.get('moveIn'))body.moveIn=f.get('moveIn');
api('POST',SS+'applications',body).then(function(){if(body.phone)ME.phone=body.phone;S.applyRoom='';S.view='applications';return reload('Application sent to the landlord.');}).catch(fail);},
fault:function(f){var title=f.get('title').trim();if(!title)return;run(api('POST',SS+'issues',{title:title,priority:f.get('priority'),details:f.get('details').trim()}),'Sent to your landlord.');}
};

document.addEventListener('click',function(e){var el=e.target.closest('[data-act]');if(!el||el.disabled)return;var fn=ACT[el.dataset.act];if(fn)fn(el,e);});
document.addEventListener('submit',function(e){var f=e.target.closest('form[data-form]');if(!f)return;e.preventDefault();var fn=FORM[f.dataset.form];if(fn)fn(new FormData(f));});
document.addEventListener('input',function(e){var el=e.target;if(el.dataset&&el.dataset.bind){S[el.dataset.bind]=el.value;render();}});
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&S.applyRoom){S.applyRoom='';render();}});
document.addEventListener('change',function(e){var el=e.target;if(!el||el.type!=='file')return;var file=el.files&&el.files[0];if(!file)return;
if(el.id==='f-rphoto'){shrinkPhoto(file,function(blob){var p=document.getElementById('rphotoPrev');if(p&&blob)p.innerHTML='<img src="'+URL.createObjectURL(blob)+'" alt="Preview of the room photo">';});return;}
if(el.dataset.photo){uploadPhoto(el.dataset.photo,file);return;}
if(el.dataset.doc){var fd=new FormData();fd.append('file',file,file.name);run(api('PUT',SS+'documents/'+el.dataset.doc,fd),file.name+' saved.');}});

render();
api('GET','/api/auth/me').then(function(r){ME=r.user;S.view=ME.role==='student'?'find':'overview';return loadAll();}).catch(function(){ME=null;}).then(function(){BOOT=true;render();});
})();
