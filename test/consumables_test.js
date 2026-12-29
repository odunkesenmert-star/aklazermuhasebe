// Consumables page: what was changed, how many minutes it lasted, what it cost. Nothing else moves. Names and amounts are invented.
const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''),app=fs.readFileSync('app.js','utf8');
(async()=>{
 const dom=new JSDOM(html,{url:'http://consumables.local',runScripts:'dangerously',pretendToBeVisual:true});
 const w=dom.window,d=w.document,alerts=[];let accept=true;w.alert=m=>alerts.push(m);w.confirm=()=>accept;w.console.warn=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};
 const s=d.createElement('script');s.textContent=app;d.body.append(s);await new Promise(r=>setTimeout(r,400));
 const $=id=>d.getElementById(id),text=id=>$(id).textContent.replace(/\s+/g,' ').trim(),plain=x=>JSON.parse(JSON.stringify(x)),set=(id,v)=>{$(`consumable-${id}`).value=v};
 const lines=id=>[...$(id).rows].map(r=>[...r.cells].map(c=>c.textContent.replace(/\s+/g,' ').trim()));
 const p=n=>String(n).padStart(2,'0'),now=new Date(),y=now.getFullYear()-1;                        // last year: never in the future
 const job=(id,minutes,done,extra={})=>({id,orderNo:`EMR-${id}`,customerName:'Deneme Makina',description:'Kesim',tarih:`01.03.${y}`,durum:'Hazır',hazirTarihi:done,islemTipi:'lazer',minutes,rate:30,subTotal:minutes*30,total:minutes*30,taxRate:0,...extra});
 const change=(id,tarih,extra={})=>({id,tarih,tur:'nozul',ad:'1.2',adet:1,birimFiyat:50,neden:'',not:'',...extra});
 w.eval('db=createEmptyDatabase()');const db=()=>w.eval('db');

 // Empty program.
 w.switchView('consumables');await new Promise(r=>setTimeout(r,80));assert($('view-consumables').classList.contains('active'));
 assert(text('consumable-status-tbody').includes('Henüz sarf kaydı yok'));assert(d.querySelector('.nav-item[data-target="consumables"]'));

 // Minutes between two changes; a job without an hour ends with its day; two pieces share the minutes.
 db().isEmirleri=[job(1,500,`01.03.${y} 08:00`),job(2,100,`02.03.${y} 12:00`),job(3,60,`03.03.${y} 09:00`,{gercekSureDk:80}),job(4,40,`03.03.${y}`),job(5,200,`10.03.${y} 10:00`),job(6,999,`04.03.${y} 10:00`,{durum:'İptal Edildi'})];
 db().sarflar=[change(13,`11.03.${y} 08:00`,{adet:2,neden:'carpma'}),change(11,`02.03.${y} 08:00`),change(12,`03.03.${y} 10:00`,{birimFiyat:60}),
  change(14,`05.03.${y} 08:00`,{tur:'diger',ad:'<b>Lens</b>',birimFiyat:0}),change(15,`06.03.${y} 08:00`,{tur:'diger',ad:'Filtre',birimFiyat:0})];
 const before=JSON.stringify(db()),groups=w.getConsumableGroups(),nozzle=groups[0];
 assert.deepEqual(plain(groups.map(g=>g.label)),['Nozul','<b>Lens</b>','Filtre'],'other things are followed by name');
 assert.deepEqual(plain([...nozzle.lives]),[[12,180],[13,120]]);assert.deepEqual([nozzle.count,nozzle.average,nozzle.minutesSince],[4,140,0]);assert.deepEqual([groups[1].average,groups[1].minutesSince],[0,200]);
 $('consumable-month').innerHTML+=`<option value="${y}-03">x</option>`;$('consumable-month').value=`${y}-03`;w.filterConsumables();
 assert.equal($('consumable-month').value,`${y}-03`);assert.equal(lines('consumable-tbody').length,5);assert.equal($('consumable-tbody').querySelector('b'),null,'names are escaped');
 assert.deepEqual(lines('consumable-tbody')[0].slice(1,5),['2 × Nozul1.2','Kafa saca değdi','120 dk','₺100,00']);
 assert.deepEqual(lines('consumable-status-tbody')[0].slice(2),['-','140 dk','4']);
 const summary=text('consumable-summary');assert(summary.includes('₺210,00')&&summary.includes('2 kaydın fiyatı yazılmamış')&&summary.includes('2 tanesi kafa saca değdiği için'));
 assert(summary.includes('₺0,23')&&summary.includes('920 dk'),'210 / 920 minutes of that month');
 $('consumable-month').value='all';w.filterConsumables();assert(text('consumable-summary').includes('420 dk'),'work before the first record is left out');
 assert.equal(JSON.stringify(db()),before,'showing the page changes nothing');

 // Saving: last size and price are ready, tube gets its own reason, wrong input is refused.
 w.openConsumableModal('nozul');assert.deepEqual([$('consumable-name').value,$('consumable-price').value,$('consumable-count').value,$('consumable-reason').value],['1.2','50','1','']);
 set('kind','oksijen');w.fillConsumableDefaults();assert.deepEqual([$('consumable-name').value,$('consumable-price').value,$('consumable-reason').value],['','','bitti']);
 set('kind','diger');w.fillConsumableDefaults();assert.equal(w.saveConsumable(),null,'other needs a name');
 set('name','Örnek kayış');set('count','0');assert.equal(w.saveConsumable(),null);set('count','1');set('price','abc');assert.equal(w.saveConsumable(),null);set('price','');
 set('date',`${now.getFullYear()+1}-01-01`);assert.equal(w.saveConsumable(),null,'no future change');assert.equal(db().sarflar.length,5);
 const others=()=>{const {sarflar,denetimKayitlari,ayarlar,...rest}=plain(db());return JSON.stringify(rest)},untouched=others();
 w.openConsumableModal('nozul');set('date',`${y}-03-20`);set('time','09:30');set('price','1.250,50');set('reason','curuf');set('note','yeni ayar');
 const saved=w.saveConsumable();assert(saved&&!$('modal-consumable').classList.contains('active'));
 assert.deepEqual([saved.tarih,saved.birimFiyat,saved.neden,saved.not,saved.adet],[`20.03.${y} 09:30`,1250.5,'curuf','yeni ayar',1]);assert.equal(others(),untouched,'cash, accounts, stock and expenses stay as they were');
 assert.equal(w.getConsumableGroups()[0].average,105,'420 minutes for four pieces');

 // The list jumps to the month of the saved record; editing keeps one record.
 w.openConsumableModal('altCam');set('price','300');const glass=w.saveConsumable(),key=`${now.getFullYear()}-${p(now.getMonth()+1)}`;
 $('consumable-month').value=key;w.filterConsumables();assert.equal(lines('consumable-tbody').length,1);
 w.openConsumableModal('',saved.id);assert.deepEqual([$('consumable-date').value,$('consumable-time').value,$('consumable-price').value,$('consumable-note').value],[`${y}-03-20`,'09:30','1250.5','yeni ayar']);
 set('count','2');w.saveConsumable();assert.equal(db().sarflar.length,7);assert.equal(db().sarflar.find(r=>r.id===saved.id).adet,2);assert.equal($('consumable-month').value,`${y}-03`);

 // Deleting asks first; backups keep the records and clean broken ones; an old backup without them opens.
 accept=false;w.deleteConsumable(glass.id);assert.equal(db().sarflar.length,7);accept=true;w.deleteConsumable(glass.id);assert.equal(db().sarflar.length,6);
 assert.deepEqual(plain(w.validateAndNormalizeDB(db()).sarflar),plain(db().sarflar));
 const old=plain(db());delete old.sarflar;assert.deepEqual(plain(w.validateAndNormalizeDB(old).sarflar),[]);
 const broken=plain(w.validateAndNormalizeDB({cariler:[],sarflar:[{id:1,tur:'toString',ad:{a:1},adet:-4,birimFiyat:-5,neden:'<x>',tarih:'bozuk',not:null}]}).sarflar[0]);
 assert.deepEqual(broken,{id:1,tur:'diger',ad:'',adet:1,birimFiyat:0,neden:'',tarih:'',not:''});
 db().sarflar.push(broken);w.renderConsumables();assert(lines('consumable-status-tbody').length);
 console.log('Consumables: life in minutes, cost per minute, defaults, checks, edit, delete, backup; other records untouched.');w.close();process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
