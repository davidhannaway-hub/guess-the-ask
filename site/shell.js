/* The bottom menu and the Editions, Leagues and Stats tabs. The game itself lives in index.html. */
(function(){
const app=document.getElementById('app');
if(!app)return;
const $=id=>document.getElementById(id);
const html=document.documentElement;
const api=()=>window.GTA_API;
const track=(e,p)=>{try{api().track(e,p)}catch(x){}};
const ls=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v)}catch(e){return null}};
const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e};
const img=(src,cls,alt)=>{const i=el('img',cls);i.src=src;i.alt=alt||'';return i};
const btn=(cls,txt,fn)=>{const b=el('button',cls,txt);b.type='button';if(fn)b.onclick=fn;return b};
const P='/ed/';
const CITIES=[['us-nyc','New York','nyc'],['us-boston','Boston','boston'],['us-sf','San Francisco','sf'],['us-chicago','Chicago','chicago'],['us-seattle','Seattle','us']];
const HOLIDAY={tall:P+'holiday_tall.jpg',wide:P+'holiday_wide.jpg'},EXTRA={tall:P+'extra_tall.jpg',wide:P+'extra_wide.jpg'};

/* ---------- which game is on screen ---------- */
const now=()=>GTA_MODE==='rent'?RENT_KEY[GTA_RC]:GTA_CITY?CITY[GTA_CITY].k:api().ctry();
const gameDay=k=>gtaDate(k==='ier'?'ie':k==='ukr'?'uk':/^usc-/.test(k)?'us':k);
const saved=k=>{const rent=k==='ier'||k==='ukr',key=/^usc-/.test(k)?'gta-day-'+k+'-'+gameDay(k):'gta-day-'+(rent?'rent-'+(k==='ier'?'ie':'uk'):k)+'-'+gameDay(k);
 try{return JSON.parse(localStorage.getItem(key)||'null')}catch(e){return null}};
const cityKey=h=>CITY[h].k;

/* switch edition: the game picks its country and mode from the address when it loads.
   Either way the player goes straight into the game (or to their results if already played). */
const flag=()=>{try{sessionStorage.setItem('gta-open','1')}catch(e){}};
function openGame(k,city){
 const key=city?cityKey(city):k;
 track('edition_chosen',{to:key});
 if(key===now()&&!(api().ctry()==='us'&&window.GTA_NOCITY)){
  hidePage();
  if(!$('start').hidden){$('knock').click();return}
  if(window.GTA_DONE||!$('end').hidden&&saved(key)&&saved(key).done)return;
  flag();location.reload();return}
 const rent=k==='ier'||k==='ukr',c=rent?(k==='ier'?'ie':'uk'):city?'us':k;
 ls('gta-chosen','1');ls('gta-country',c);ls('gta-mode',rent?'rent':'buy');
 flag();
 history.replaceState(null,'',location.pathname+'#'+(rent?RENT_HASH[c]:city||c));
 location.reload();
}

/* ---------- Editions ---------- */
let mode=GTA_MODE==='rent'?'rent':'sale';
const state=k=>{const s=saved(k);return s&&s.done?['done','Completed']:s&&s.g&&s.g.length?['going','Carry on: '+s.g.length+' of 7 played']:['new','Ready to play']};
/* the USA is five games: it only counts as completed once all five cities are played */
const usDone=()=>CITIES.filter(c=>state(cityKey(c[0]))[0]==='done').length;
const usState=()=>{const n=usDone();return n===CITIES.length?['done','Completed']:n?['going',n+' of '+CITIES.length+' cities played']:CITIES.some(c=>state(cityKey(c[0]))[0]==='going')?['going','Carry on']:['new','Pick your city']};
function editions(page){
 const rows=mode==='sale'?
  [['ie','Ireland','7 new homes daily','ie',state('ie')],['uk','United Kingdom','7 new homes daily','uk',state('uk')],['us','USA','Five cities','us',usState()]]:
  [['ier','Ireland to let','Guess the monthly rent','ier',state('ier')],['ukr','UK to let','Guess the monthly rent','ukr',state('ukr')]];
 const head=el('div','phead');head.append(el('h1',null,'Your daily line-up'),el('span',null,rows.reduce((n,r)=>n+(r[0]==='us'?usDone():r[4][0]==='done'?1:0),0)+' of '+rows.reduce((n,r)=>n+(r[0]==='us'?CITIES.length:1),0)+' played'));
 const seg=el('div','seg');[['sale','For sale'],['rent','To let']].forEach(([k,t])=>{const b=btn(null,t,()=>{mode=k;show('editions')});b.setAttribute('aria-pressed',mode===k);seg.appendChild(b)});
 const list=el('div','erows');
 rows.forEach(([k,name,sub,photo,st])=>{const b=btn('erow '+st[0],null,()=>sheet(k));const tx=el('span','tx');tx.append(el('b',null,name),el('span',null,sub),el('em',null,st[1]));
  b.append(img(P+photo+'.jpg'),tx,el('span','dot',st[0]==='done'?'✓':'▶︎'));list.appendChild(b)});
 const grid=el('div','specials');
 [['holiday','Holiday Homes','Coming soon',HOLIDAY.tall,'White farmhouse at the end of a stone-walled lane'],['extra','Extraordinary','Seven a day',EXTRA.tall,'Grand house lit up at dusk behind a hedge']].forEach(([k,name,sub,src,alt])=>{
  const b=btn('special',null,()=>sheet(k)),tx=el('span','tx');tx.append(el('b',null,name),el('i',null,sub));b.append(img(src,null,alt),el('span','shade'),el('span','rim'),tx);grid.appendChild(b)});
 const fit=el('div','efit');fit.append(head,seg,list,el('h2',null,'Something special'),grid);page.append(fit);
}
let city=window.GTA_CITY||null;
function sheet(k){
 const box=$('psheet');box.innerHTML='';box.hidden=false;
 const sec=el('section'),inn=el('div','in');let src,title,line,cta;
 const playLabel=key=>{const s=state(key)[0];return s==='done'?'See your results':s==='going'?'Carry on':'Play'};
 if(k==='extra'){src=EXTRA.wide;title='Extraordinary';line='Seven houses you will never own. Go on, guess anyway.';cta=el('a','cta','Step inside');cta.href='/extraordinary';cta.onclick=()=>track('edition_chosen',{to:'extraordinary'})}
 else if(k==='holiday'){src=HOLIDAY.wide;title='Holiday Homes';line='Your next escape. Coming soon.';const noted=ls('gta-holiday')==='1';cta=btn('cta',noted?'Noted ✓':'I want this',()=>{ls('gta-holiday','1');track('holiday_interest');cta.textContent='Noted ✓';cta.disabled=true});cta.disabled=noted}
 else if(k==='us'){const c=CITIES.find(x=>x[0]===city);src=P+(c?c[2]:'us')+'.jpg';title=c?c[1]:'USA';line=c?'7 homes, 30 seconds each.':'Pick your city.';
  cta=btn('cta',c?playLabel(cityKey(city))+' '+c[1]:'Pick a city',()=>openGame('us',city));cta.disabled=!c}
 else{src=P+k+'.jpg';const rent=k==='ier'||k==='ukr';title={ie:'Ireland',uk:'United Kingdom',ier:'Ireland to let',ukr:'UK to let'}[k];line=rent?'7 rentals. Guess the monthly rent.':'7 homes, 30 seconds each.';cta=btn('cta',playLabel(k),()=>openGame(k))}
 inn.append(el('strong',null,title),el('p',null,line));
 if(k==='us'){const row=el('div','cities');CITIES.forEach(([h,n,ph])=>{const b=btn(null,null,()=>{city=h;sheet('us')});b.setAttribute('aria-pressed',city===h);b.append(img(P+ph+'.jpg'),document.createTextNode((state(cityKey(h))[0]==='done'?'✓ ':'')+(n==='San Francisco'?'San Fran':n)));row.appendChild(b)});inn.appendChild(row)}
 inn.appendChild(cta);sec.append(img(src,'hero',title),inn);box.appendChild(sec);
 track('edition_previewed',{edition:k});
}

/* ---------- Leagues: the game's own league cards, shown on their own tab ---------- */
let lgHome=null;
function leagues(page){
 page.appendChild(el('h1',null,'Your leagues'));
 if(!api().leagues().length&&!api().pending()){const e=el('div','empty');e.append(el('p',null,'Start a league, send the link to your group chat, and see who really knows house prices. Daily and weekly tables.'),btn('cta','Start a league',()=>api().openLg('create',null,'tab')));page.appendChild(e);return}
 const lg=$('lg');if(!lgHome)lgHome={p:lg.parentNode,n:lg.nextSibling};page.appendChild(lg);lg.hidden=false;api().loadLeagues();
}
function putLeaguesBack(){const lg=$('lg');if(lgHome&&lg&&lg.parentNode!==lgHome.p){lgHome.p.insertBefore(lg,lgHome.n)}}

/* ---------- Stats ---------- */
function shareStats(b,[streak,played,avg,best],week){
 track('stats_shared',{streak,played});
 const text=`My Guess the Ask stats\n\u{1F525} Streak ${streak} \u00b7 Played ${played}\nAverage ${avg}/700 \u00b7 Best ${best}/700\n${week}\nCan you beat that? guesstheask.com/?s=stats`;
 const copy=()=>{const ok=()=>{b.textContent='Copied. Paste it in the group chat.'};try{navigator.clipboard.writeText(text).then(ok,()=>{b.textContent="Couldn't copy"})}catch(e){b.textContent="Couldn't copy"}};
 if(navigator.share)navigator.share({text}).catch(e=>{if(!e||e.name!=='AbortError')copy()});else copy();
}
function stats(page){
 let s={};try{s=JSON.parse(localStorage.getItem('gta-streak')||'{}')}catch(e){}
 const iso=k=>new Date(Date.now()-k*864e5).toISOString().slice(0,10),alive=s.last===iso(0)||s.last===iso(1);
 page.appendChild(el('h1',null,'Your stats'));
 if(!s.played){const e=el('div','empty');e.append(el('p',null,'Play your first seven houses and your scores and streak show up here.'),btn('cta','Play now',()=>show('play')));page.appendChild(e)}
 else{const g=el('div','nums');[['Streak',alive?s.n:0,'#F4C300'],['Played',s.played,'#8CD3FF'],['Average',Math.round((s.sum||0)/s.played),'#FFB26B'],['Best',s.best||0,'#7BE0A5']].forEach(([k,v,c])=>{const d=el('div');d.style.background=c;d.append(el('b',null,String(v)),el('span',null,k));g.appendChild(d)});
  const w=el('div','days');for(let i=6;i>=0;i--){const d=new Date(Date.now()-i*864e5);w.appendChild(el('div',(s.days||[]).includes(iso(i))?'on':null,'SMTWTFS'[d.getDay()]))}
  const sh=btn('cta sharestats','Share my stats',()=>shareStats(sh,[alive?s.n:0,s.played,Math.round((s.sum||0)/s.played),s.best||0],[6,5,4,3,2,1,0].map(i=>(s.days||[]).includes(iso(i))?'\u{1F7E9}':'\u2B1C').join('')));
  page.append(g,el('h2',null,'Last seven days'),w,sh)}
 const a=el('a','ixcard');a.href='/ask-index';a.append(el('b',null,'The Ask Index →'),el('span',null,'Your guesses v their asking prices.'));a.onclick=()=>track('ask_index_clicked',{from:'stats'});
 const l=el('p','plinks');l.innerHTML='<a href="/privacy.html">Privacy</a> · <a href="/contact.html">Contact</a>';page.append(a,l);
}

/* ---------- the Hall of Fame tab: the public page, embedded so the menu stays ---------- */
function fame(page){page.classList.add('famepage');const f=el('iframe');f.title='Hall of Fame';f.setAttribute('allow','web-share; clipboard-write');f.src='/hall-of-fame?embed=1#'+(typeof DK==='function'?DK():'ie').replace(/^ier$/,'ie').replace(/^ukr$/,'uk');page.appendChild(f)}
/* ---------- the menu ---------- */
const ICON={play:'<path d="M3 11l9-7 9 7M5 10v10h14V10"/>',editions:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
 leagues:'<path d="M8 4h8v5a4 4 0 01-8 0zM8 6H4c0 3 2 4 4 4M16 6h4c0 3-2 4-4 4M12 13v4M8 20h8"/>',stats:'<path d="M5 20v-7M12 20V5M19 20v-10"/>',fame:'<path d="M4 18L2.5 7l5.5 4L12 4l4 7 5.5-4L20 18zM4 21h16"/>'};
const nav=el('nav');nav.id='tabs';nav.setAttribute('aria-label','Main');
[['play','Play'],['editions','Editions'],['leagues','Leagues'],['fame','Fame'],['stats','Stats']].forEach(([k,t])=>{const b=btn(null,null,()=>{track('tab_tapped',{tab:k});show(k)});b.dataset.t=k;b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+ICON[k]+'</svg>'+t;nav.appendChild(b)});
const page=el('div');page.id='page';page.hidden=true;
const ps=el('div');ps.id='psheet';ps.hidden=true;ps.onclick=e=>{if(e.target===ps)ps.hidden=true};
const strip=el('a');strip.id='istrip';strip.hidden=true;strip.innerHTML='<span>The Ask Index: your guesses v theirs</span><span aria-hidden="true">→</span>';
strip.onclick=()=>track('ask_index_clicked',{from:'start'});
app.append(strip,page,ps,nav);
/* bottom of every score page: a few houses from the other editions */
const toMore=from=>{track('other_houses_clicked',{from});show('editions')};
$('special').addEventListener('click',()=>toMore('results'));
function otherHouses(){const row=$('ohouses');if(!row||$('end').hidden)return;const here=now(),sig=here;if(row.dataset.s===sig)return;row.dataset.s=sig;row.innerHTML='';
 [['extra','Extraordinary',EXTRA.tall],['uk','United Kingdom',P+'uk.jpg'],['us','USA',P+'us.jpg'],['ie','Ireland',P+'ie.jpg']].filter(x=>x[0]!==here&&!(x[0]==='us'&&/^usc-/.test(here))).slice(0,3).forEach(([k,t,src])=>{
  const b=btn(null,null,()=>toMore('results_photo'));b.append(img(src,null,'A house from the '+t+' edition'),el('span',null,t));row.appendChild(b)})}
new MutationObserver(otherHouses).observe($('end'),{attributes:true,attributeFilter:['hidden']});
setTimeout(otherHouses,0);
const mark=k=>[...nav.children].forEach(b=>{if(b.dataset.t===k)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
let tab='play';
function hidePage(){putLeaguesBack();page.hidden=true;ps.hidden=true;tab='play';mark('play');sync()}
function show(k){
 if(k==='play'){const again=tab==='play';hidePage();if(again&&$('start').hidden&&!$('end').hidden)location.reload();return}
 putLeaguesBack();tab=k;mark(k);page.innerHTML='';ps.hidden=true;page.hidden=false;page.scrollTop=0;
 page.classList.remove('famepage');({editions,leagues,stats,fame})[k](page);sync();
}
mark('play');
/* after joining or creating a league from the tab, redraw it */
new MutationObserver(()=>{if($('lgs').hidden&&tab==='leagues')show('leagues')}).observe($('lgs'),{attributes:true,attributeFilter:['hidden']});

/* the menu goes away only while a game is on; the Ask Index strip is for the home screen */
function sync(){
 const playing=!$('play').hidden;html.classList.toggle('playing',playing);
 if(playing&&tab!=='play'){putLeaguesBack();page.hidden=true;ps.hidden=true;tab='play';mark('play')}
 const a=$('aixs'),on=!playing&&!$('start').hidden&&tab==='play'&&a&&!a.hidden;
 if(on)strip.href=a.getAttribute('href');
 if(strip.hidden===on){strip.hidden=!on;html.classList.toggle('strip',on);if(!$('start').hidden&&!playing)window.dispatchEvent(new Event('resize'))}
}
['play','start','end','aixs','choose'].forEach(id=>{const n=$(id);if(n)new MutationObserver(sync).observe(n,{attributes:true,attributeFilter:['hidden','href']})});

/* ---------- US on the home screen: city chips instead of a dropdown ---------- */
function cityChips(){
 if(GTA_MODE!=='buy'||api().ctry()!=='us'||!$('choose').hidden)return;
 const w=$('hcities');w.innerHTML='';w.hidden=false;
 CITIES.forEach(([h,n])=>{const b=btn(null,n==='San Francisco'?'SF':n,()=>openGame('us',h));b.setAttribute('aria-pressed',window.GTA_CITY===h);w.appendChild(b)});
 if(!window.GTA_CITY){app.classList.add('locked');$('knock').hidden=true;$('lede').textContent='Pick your city to play.';$('hcard').addEventListener('click',()=>openGame('us','us-boston'))}
}
cityChips();
sync();
/* links from other pages: /?tab=editions and friends; and "see your results" after switching edition */
(function(){let want=null;try{const q=new URLSearchParams(location.search);want=q.get('tab');if(want){q.delete('tab');history.replaceState(null,'',location.pathname+(q.toString()?'?'+q:'')+location.hash)}}catch(e){}
 if(['editions','leagues','stats'].includes(want))show(want);
 let open=false;try{open=sessionStorage.getItem('gta-open')==='1';sessionStorage.removeItem('gta-open')}catch(e){}
 if(open){let n=0;const t=setInterval(()=>{if(app.classList.contains('ready')&&!window.GTA_NOCITY){clearInterval(t);setTimeout(()=>{if(!$('start').hidden&&tab==='play')$('knock').click()},350)}else if(++n>100)clearInterval(t)},100)}
})();
})();
