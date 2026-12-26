// Monthly work page: minutes per month, who we work for most, nothing counted twice. Names and amounts are invented.
const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''),app=fs.readFileSync('app.js','utf8');
(async()=>{
 const dom=new JSDOM(html,{url:'http://monthly-work.local',runScripts:'dangerously',pretendToBeVisual:true});
 const w=dom.window,d=w.document;w.alert=()=>{};w.console.warn=()=>{};w.console.error=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};
 const s=d.createElement('script');s.textContent=app;d.body.append(s);await new Promise(r=>setTimeout(r,400));
 const $=id=>d.getElementById(id),text=id=>$(id).textContent.replace(/\s+/g,' ').trim(),plain=x=>JSON.parse(JSON.stringify(x));
 const now=new Date(),tr=x=>`${String(x.getDate()).padStart(2,'0')}.${String(x.getMonth()+1).padStart(2,'0')}.${x.getFullYear()}`;
 const today=tr(now),last=new Date(now.getFullYear(),now.getMonth()-1,15),before=tr(last),key=x=>`${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}`;
 const job=(id,cari,name,minutes,rate,extra={})=>({id,orderNo:`EMR-${id}`,customerId:String(cari),customerName:name,description:'Kesim',tarih:before,durum:'Teslim Edildi',teslimTarihi:today,islemTipi:'lazer',minutes,rate,operationCost:minutes*rate,materialCost:0,subTotalBeforeDiscount:minutes*rate,subTotal:minutes*rate,taxRate:20,tax:minutes*rate*.2,total:minutes*rate*1.2,...extra});
 const invoice=(id,cari,name,date,items,extra={})=>({id,faturaNo:`F-${id}`,tur:'kesilen',cariId:cari,firma:name,faturaTarihi:date,tarih:date,kdvOrani:20,matrah:items.reduce((t,i)=>t+i.amount,0),tutar:items.reduce((t,i)=>t+i.amount,0)*1.2,documentSnapshot:{items},...extra});

 // Empty program: no error, clear text.
 w.eval('db=createEmptyDatabase()');w.renderWorkTime();
 assert(text('worktime-tbody').includes('biten iş yok'));assert.equal($('worktime-month').value,key(now));assert(text('worktime-summary').includes('0 dk'));

 w.eval("db.cariler=[{id:1,kodu:'C-1',adi:'IŞIK Çelik',bakiye:0},{id:2,kodu:'C-2',adi:'<b>Deneme</b>',bakiye:0}]");
 const db=w.eval('db');
 db.isEmirleri=[
  job(10,1,'Eski İsim',100,30),                                                   // renamed account: grouped under today's name
  job(11,1,'IŞIK Çelik',50,40,{gercekSureDk:80}),                                 // real time wins over the quoted one
  job(12,2,'<b>Deneme</b>',60,50,{durum:'Hazır',hazirTarihi:`${before} 10:00:00`,teslimTarihi:undefined}), // ready last month
  job(13,2,'<b>Deneme</b>',500,50,{durum:'Üretimde',teslimTarihi:undefined}),     // not finished
  job(14,2,'<b>Deneme</b>',500,50,{durum:'İptal Edildi'})                         // cancelled
 ];
 const minuteLine=(quantity,unitPrice)=>({title:'Lazer Kesim',quantity,unit:'dk',unitPrice,amount:quantity*unitPrice});
 db.faturalar=[
  invoice(20,1,'IŞIK Çelik',today,[minuteLine(100,30)],{orderId:10}),              // invoice of a counted job
  invoice(21,2,'<b>Deneme</b>',today,[minuteLine(200,25),{title:'Sac',quantity:10,unit:'KG',unitPrice:100,amount:1000}]),
  {...invoice(22,2,'<b>Deneme</b>',today,[minuteLine(900,25)]),tur:'alinan'}       // purchase
 ];
 const saved=JSON.stringify(db),rows=plain(w.getWorkRows());
 assert.equal(rows.length,4);assert.equal(rows.reduce((t,r)=>t+r.minutes,0),100+80+60+200);
 assert.deepEqual(rows.map(r=>r.month),[key(now),key(now),key(last),key(now)]);
 assert.deepEqual(rows.map(r=>r.estimated),[true,false,true,false]);

 w.renderWorkTime();
 const lines=()=>[...$('worktime-tbody').rows].map(r=>[...r.cells].map(c=>c.textContent.replace(/\s+/g,' ').trim()));
 assert.deepEqual(lines().map(r=>r.slice(0,2)),[['<b>Deneme</b>','1'],['IŞIK Çelik','2']]);assert.equal($('worktime-tbody').querySelector('b'),null,'names are escaped');
 assert(lines()[0][2].startsWith('200 dk')&&lines()[0][2].includes('3 saat 20 dk'));assert.equal(lines()[0][3],'%53');assert.equal(lines()[1][3],'%47');
 assert(text('worktime-summary').includes('380 dk')&&text('worktime-summary').includes('6 saat 20 dk'));
 // 100x30 + 50x40 + 200x25 = 10.000 for 350 priced minutes; sheet metal is left out.
 assert(text('worktime-summary').includes('28,57'));assert(text('worktime-total').includes('3 iş · 380 dk')&&text('worktime-total').includes('11.000,00'));
 assert(text('worktime-note').includes('1 işin gerçek süresi yazılmadığı'));

 // The order of the list follows the choice.
 db.faturalar[1].matrah=100;$('worktime-sort').value='sales';w.renderWorkTime();assert.equal(lines()[0][0],'IŞIK Çelik');assert(text('worktime-summary').includes('<b>Deneme</b>'),'busiest stays the busiest by time');
 $('worktime-sort').value='minutes';db.faturalar[1].matrah=6000;

 // Month table, choosing a month, all months.
 assert.deepEqual([...$('worktime-months-tbody').rows].map(r=>r.cells[2].textContent.trim()),['380 dk','60 dk']);
 $('worktime-months-tbody').rows[1].querySelector('button').click();
 assert.equal($('worktime-month').value,key(last));assert.equal(lines().length,1);assert(lines()[0][2].startsWith('60 dk'));
 $('worktime-month').value='all';w.renderWorkTime();assert(text('worktime-total').includes('4 iş · 440 dk'));
 // Invoice whose job is no longer in the program is not lost.
 db.isEmirleri=db.isEmirleri.filter(o=>o.id!==10);assert.equal(w.getWorkRows().length,4);
 db.isEmirleri=JSON.parse(saved).isEmirleri;assert.equal(JSON.stringify(db),saved,'the page changes nothing');

 // Reached from the menu.
 assert(d.querySelector('.nav-item[data-target="worktime"]'));w.switchView('worktime');await new Promise(r=>setTimeout(r,80));assert($('view-worktime').classList.contains('active'));
 console.log('Monthly work: minutes per month and customer, real time first, nothing counted twice, read only.');w.close();process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
