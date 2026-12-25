const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const source=fs.readFileSync('index.html','utf8'),app=fs.readFileSync('app.js','utf8');
const html=source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
(async()=>{
 const dom=new JSDOM(html,{url:'http://simple-ui.local',runScripts:'dangerously',pretendToBeVisual:true});
 const w=dom.window,d=w.document;w.alert=m=>{throw Error(String(m))};w.confirm=()=>true;w.console.warn=()=>{};
 const s=d.createElement('script');s.textContent=app;d.body.append(s);await new Promise(r=>setTimeout(r,400));

 // Visible text uses the plain words agreed with the shop.
 s.remove();const text=d.body.textContent;
 ['Gösterge Paneli','Operasyon','Denetim','Puantaj','Matrah','Brüt Kâr','Marj','Doğrudan Maliyet','Fason','Geri Kazanım','Kesinleştir','Keşideci','Lehtar','Kayıt Zinciri','Tutarsız'].forEach(word=>assert(!text.includes(word),`Eski kelime ekranda kalmış: ${word}`));
 // Each page carries the name of its menu entry.
 const pages=w.eval('INNER_PAGE_LAYOUTS');
 for(const [page,meta] of Object.entries(pages)){const label=d.querySelector(`.nav-item[data-target="${page}"] span`)?.textContent.trim();if(label)assert.equal(meta.title,label,`Sayfa adı menüden farklı: ${page}`);}
 // An older log line keeps its colour after the wording change.
 assert.deepEqual({...w.getAuditActionPresentation('Maliyet onaylandı')},{...w.getAuditActionPresentation('Kesinleştirildi')});

 // One date button beside every list search, opening its own panel outside the search row.
 const panels=[...d.querySelectorAll('.report-date-panel, .account-date-panel-main')];assert.equal(panels.length,11);
 for(const panel of panels){
  const toggles=d.querySelectorAll(`.filter-panel-toggle[aria-controls="${panel.id}"]`);assert.equal(toggles.length,1,panel.id);
  const button=toggles[0];assert(button.previousElementSibling?.matches('.search-box'),`${panel.id} düğmesi aramanın yanında değil`);
  assert(!button.closest('.high-volume-list-toolbar, .workspace-list-row, .cheque-workspace-row, .profitability-filter-bar')?.contains(panel),`${panel.id} arama satırının içinde`);
  assert(panel.classList.contains('is-collapsed'));w.toggleFilterPanel(button);
  assert(!panel.classList.contains('is-collapsed')&&button.getAttribute('aria-expanded')==='true');
  w.toggleFilterPanel(button);assert(panel.classList.contains('is-collapsed'));
 }
 w.setReportDatePreset('orders','thisMonth');assert.equal(d.querySelector('[aria-controls="date-panel-orders"] .filter-panel-toggle-status').textContent,'Bu Ay');
 w.clearReportDateRange('orders');assert.equal(d.querySelector('[aria-controls="date-panel-orders"] .filter-panel-toggle-status').textContent,'Tümü');

 // The customer page opens the quote, job or invoice behind a line; a plain payment has nothing to open.
 w.eval(`db=createEmptyDatabase();db.cariler=[{id:1,kodu:'C-1',adi:'Test Müşteri',bakiye:300}];
  db.teklifler=[{id:50,teklifNo:'TEK-1',customerId:'1',customerName:'Test Müşteri',description:'Kesim',tarih:'01.12.2026',durum:'Onaylandı',total:300,orderId:60,orderNo:'EMR-1'}];
  db.isEmirleri=[{id:60,orderNo:'EMR-1',customerId:'1',customerName:'Test Müşteri',description:'Kesim',tarih:'01.12.2026',durum:'Teslim Edildi',total:300,quoteId:50,durumGecmisi:[]}];
  db.faturalar=[{id:70,faturaNo:'FTR-1',tur:'kesilen',cariId:1,firma:'Test Müşteri',tarih:'02.12.2026',tutar:100,aciklama:'Kesim'}];
  db.islemler=[{id:80,cariId:1,firma:'Test Müşteri',tarih:'01.12.2026',tip:'İş Emri Teslimatı',tutar:300,bakiyeDegisimi:300,orderId:60,orderNo:'EMR-1'},{id:81,cariId:1,firma:'Test Müşteri',tarih:'02.12.2026',tip:'Kesilen Fatura',tutar:100,bakiyeDegisimi:100,faturaId:70},{id:82,cariId:1,firma:'Test Müşteri',tarih:'03.12.2026',tip:'Tahsilat',tutar:100,bakiyeDegisimi:-100}];`);
 const before=JSON.stringify(w.eval('db'));
 for(const [title,wanted] of [['Teklifi aç','TEK-1'],['İşi aç','EMR-1'],['Faturayı aç','FTR-1']]){
  w.openCariDetay(1);const button=d.querySelector(`.cari-history-actions button[title="${title}"]`);assert(button,`${title} düğmesi yok`);
  button.click();const opened=[...d.querySelectorAll('.modal-overlay.active')].filter(m=>m.id!=='modal-cari-ekstre'&&m.textContent.includes(wanted));assert(opened.length,`${title} ilgili kaydı açmadı`);
  d.querySelectorAll('.modal-overlay.active').forEach(m=>m.classList.remove('active'));
 }
 assert.equal(d.querySelectorAll('.cari-history-actions button[title$="aç"]').length,3,'Bağlı kaydı olmayan satırda Aç düğmesi olmamalı');
 assert.equal(JSON.stringify(w.eval('db')),before,'Kayıt açmak veriyi değiştirmemeli');
 console.log('Simple UI words, date buttons and open links passed.');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
