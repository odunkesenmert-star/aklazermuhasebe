// Regression tests for the full audit before daily use (v1.15.1). Names and amounts are invented.
const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''),app=fs.readFileSync('app.js','utf8');
(async()=>{
 const dom=new JSDOM(html,{url:'http://full-audit.local',runScripts:'dangerously',pretendToBeVisual:true});
 const w=dom.window,d=w.document,alerts=[];w.alert=m=>alerts.push(String(m));w.confirm=()=>true;w.console.warn=()=>{};w.console.error=()=>{};
 const s=d.createElement('script');s.textContent=app;d.body.append(s);await new Promise(r=>setTimeout(r,400));
 const $=id=>d.getElementById(id),db=()=>w.eval('db'),fire=(e,t)=>e.dispatchEvent(new w.Event(t,{bubbles:true}));
 const set=(id,v)=>{$(id).value=String(v);fire($(id),'change')};
 // Types like a person: one key at a time, then leaves the box.
 const type=(el,text)=>{el=typeof el==='string'?$(el):el;el.focus();fire(el,'focusin');el.value='';for(const ch of text){el.value+=ch;fire(el,'input')}fire(el,'change');el.blur();return el.value};
 const tr=(day,month,year)=>`${String(day).padStart(2,'0')}.${String(month).padStart(2,'0')}.${year}`;
 const today=new Date(),iso=x=>`${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`,ago=n=>{const x=new Date(today);x.setDate(x.getDate()-n);return x},trOf=x=>tr(x.getDate(),x.getMonth()+1,x.getFullYear());
 const reset=()=>{alerts.length=0;w.eval("db=createEmptyDatabase();db.cariler=[{id:1,kodu:'C-1',adi:'IŞIK Çelik',bakiye:0,ledgerOpeningBalance:0,vadeGun:30},{id:2,kodu:'C-2',adi:'Deneme Metal',bakiye:0,ledgerOpeningBalance:0}];renderAll()")};
 const sheet=(id,extra={})=>{const stock={id,kodu:`STK-3MM-0${id}`,cinsi:'ST37',mm:'3',en:1500,boy:3000,ebat:'1500x3000',miktar:2,kg:211.95,maliyet:40,costUnit:'kg',sahibiTipi:'biz',...extra};db().stoklar.push(stock);for(const alan of ['miktar','kg'])db().stokHareketleri.push({id:id*100+(alan==='kg'?1:0),stokId:id,tip:'Stok Girişi',alan,miktar:stock[alan],onceki:0,sonraki:stock[alan]});return db().stoklar.at(-1)};
 const clean=()=>assert.deepEqual([...w.buildAccountCheckReport().findings].filter(f=>f.severity==='error').map(f=>f.title),[]);

 // 1. Invoice amounts typed key by key, in either box.
 for(const [text,want] of [['1500,50',1500.5],['1.500,50',1500.5],['1500.50',1500.5],['1.500',1500],['0,50',.5],['30.000',30000]]){
  reset();w.openFaturaModal();set('input-fatura-firma',1);type('input-fatura-matrah',text);
  assert.equal(Number($('input-fatura-matrah').value),want,`KDV'siz ${text}`);assert.equal(Number($('input-fatura-tutar').value),Math.round(want*120)/100,`toplam ${text}`);
  w.saveFatura();assert.equal(db().faturalar[0].matrah,want);assert.equal(db().cariler[0].bakiye,Math.round(want*120)/100);clean();
  w.openFaturaModal();type('input-fatura-tutar',text);assert.equal(Number($('input-fatura-tutar').value),want,`Genel toplam ${text}`);
 }
 // 2. Manual cash movement, weights and sizes read 25.000 as twenty-five thousand.
 w.navigateTo?.('cashbank');w.openKasaHareketModal();assert.equal(type('input-kasa-hareket-tutar','25.000'),'25000');assert.equal(type('input-kasa-hareket-tutar','1.500,50'),'1500.5');
 for(const id of ['input-stok-kg','input-duzenle-stok-kg','sheet-purchase-weight','sheet-cut-weight','input-fire-kg','quote-kg-amount','quick-sale-quantity']){assert.equal(type(id,'1.500'),'1500',id);assert.equal(type(id,'75,6'),'75.6',id)}
 w.setQuoteItems($('quote-item-lines'),[{}]);const qty=d.querySelector('#quote-item-lines [data-field="quantity"]');
 for(const [text,want] of [['1.500',1500],['75,6',75.6],['0,333',.333],['1.500,5',1500.5]]){type(qty,text);fire(qty,'change');assert.equal(w.readQuoteItemRow(qty.closest('[data-item-line]')).quantity,want,text)}

 w.setQuoteMachineLines([{}]);type(d.querySelector('#quote-machine-lines [data-field="unitPrice"]'),'250.000');assert.equal(w.readQuoteMachineLines()[0].unitPrice,250000);
 // 3. Due date follows the invoice date until written by hand; a cancelled invoice leaves nothing behind.
 reset();w.openFaturaModal();set('input-fatura-firma',1);set('input-fatura-tarih','2026-11-20');assert.equal($('input-fatura-vade').value,'2026-12-20');
 set('input-fatura-vade','2027-01-05');set('input-fatura-tarih','2026-11-21');assert.equal($('input-fatura-vade').value,'2027-01-05');
 $('input-fatura-no').value='ELLE-5';type('input-fatura-matrah','777');w.closeModal('modal-fatura');w.openFaturaModal();
 assert.deepEqual(['no','firma','matrah','tutar'].map(n=>$(`input-fatura-${n}`).value),['','','','']);assert.equal($('input-fatura-tarih').value,iso(new Date()));

 // 4. Received invoice is on the account on its own date; an invoice from the customer form gets a due date.
 const past=ago(35);set('input-fatura-firma',2);set('input-fatura-tarih',iso(past));type('input-fatura-matrah','100');w.saveFatura();assert(db().islemler.at(-1).tarih.startsWith(trOf(past)));
 w.openIslemModal(1,'IŞIK Çelik');set('input-islem-tipi','fatura_kes');w.updateIslemTipiInfo();$('input-islem-fatura-no').value='EL-9';$('input-islem-tutar').value='100';set('input-islem-tarih',iso(past));w.saveIslem();
 const due=ago(5);assert.equal(db().faturalar.at(-1).vadeTarihi,trOf(due));

 // 5. Invoicing a delivered job later does not move its debt to another day of the statement.
 reset();w.eval(`db.cariler[0].bakiye=1000;db.isEmirleri=[{id:60,orderNo:'EMR-1',customerId:'1',customerName:'IŞIK Çelik',description:'Kesim',tarih:'${trOf(ago(12))}',durum:'Teslim Edildi',teslimTarihi:'${trOf(ago(10))}',subTotal:833.34,tax:166.66,taxRate:20,total:1000,bakiyeCariyeYansitildi:true,durumGecmisi:[]}];
  db.islemler=[{id:80,cariId:1,firma:'IŞIK Çelik',tarih:'${trOf(ago(10))}',tip:'İş Emri Teslimatı',tutar:1000,bakiyeDegisimi:1000,orderId:60,orderNo:'EMR-1'}]`);
 const lineDate=()=>w.getCariStatementLines(db().cariler[0]).find(l=>l.source==='order').tarih,before=lineDate();
 w.openFaturaModal();set('input-fatura-firma',1);w.populateInvoiceOrderOptions();$('input-fatura-order').value='60';w.applyInvoiceOrderSelection();
 assert.deepEqual(['matrah','kdv-tutari','tutar'].map(n=>Number($(`input-fatura-${n}`).value)),[833.34,166.66,1000]);assert.equal($('input-fatura-kdv-orani').readOnly,true);
 w.saveFatura();assert.equal(db().faturalar.length,1);assert.equal(lineDate(),before);assert.equal(db().cariler[0].bakiye,1000);clean();
 // 6. A collection without an invoice is taken off the suggested amount.
 w.openIslemModal(1,'IŞIK Çelik');$('input-islem-tutar').value='400';$('input-islem-kasa').value=String(db().kasaHesaplari[0].id);w.saveIslem();assert.equal(db().cariler[0].bakiye,600);
 w.openInvoicePayment(db().faturalar[0].id);assert.equal(Number($('input-islem-tutar').value),600);w.closeModal('modal-islem');
 $('invoices-search').value='isik';assert.equal(w.getFilteredInvoicesForReport().length,1);$('invoices-search').value='';

 // 7. The free plate can be used although one plate is 105,975 KG.
 reset();sheet(1);db().isEmirleri.push({id:9,orderNo:'EMR-9',customerId:'1',customerName:'IŞIK Çelik',durum:'Beklemede',islemTipi:'lazer',stokId:1,stokQty:1,total:0,durumGecmisi:[]});
 let r=await w.commitQuickSale({token:'a',description:'Plaka',total:100,cashId:db().kasaHesaplari[0].id,date:iso(today),tax:0,stockId:1,unit:'miktar',quantity:1,cut:null});assert.equal(r.success,true,r.error);
 assert.equal(db().stoklar[0].miktar,1);
 r=await w.commitQuickSale({token:'b',description:'Plaka',total:100,cashId:db().kasaHesaplari[0].id,date:iso(today),tax:0,stockId:1,unit:'miktar',quantity:1,cut:null});assert.equal(r.success,false,'Ayrılan plaka satılamaz');clean();
 // 8. The job costs only the sheet it used; the leftover goes back to stock with its value. Undo restores it.
 reset();sheet(1);w.startNewQuote();$('quote-customer').value='1';w.setQuoteItems($('quote-item-lines'),[{...w.buildStockQuoteItem(db().stoklar[0],1),stockQuantity:1,quantity:75.6,unitPrice:48}]);w.calculateQuote();w.approveQuoteAsOrder();
 const order=()=>db().isEmirleri[0];assert.equal(order().costMaterial,4239);const value=()=>db().stoklar.reduce((n,x)=>n+x.kg*x.maliyet,0),start=value();
 r=await w.commitSheetCut({token:'c',stockId:1,orderId:order().id,quantity:1,weight:105.98,scrapKg:0,pieces:[{en:1500,boy:860,quantity:1}]});assert.equal(r.success,true,r.error);
 assert(Math.abs(order().costMaterial-(start-value()))<1,`maliyet ${order().costMaterial} stok ${start-value()}`);assert(order().grossProfit>0);
 r=await w.commitSheetCut(null,r.cut.id);assert.equal(r.success,true,r.error);assert.equal(order().costMaterial,4239);

 // 9. Estimated purchase weight follows the plate count, a written one does not.
 reset();w.openIslemModal(2,'Deneme Metal');set('input-islem-tipi','sac_alimi');w.updateIslemTipiInfo();for(const [k,v] of [['material','ST37'],['mm','3'],['quantity','1'],['en','1500'],['boy','3000']])type(`sheet-purchase-${k}`,v);
 w.calculateSheetPurchaseWeight();assert.equal($('sheet-purchase-weight').value,'105.98');type('sheet-purchase-quantity','5');assert.equal(Number($('sheet-purchase-weight').value),529.88);
 type('sheet-purchase-weight','520');type('sheet-purchase-quantity','6');assert.equal($('sheet-purchase-weight').value,'520');w.closeModal('modal-islem');
 // 10. A new sheet starts as our own; used-up sheets with a warning level stay reachable; weight follows the count.
 w.openModal('modal-stok');$('input-stok-cinsi').value='YARIM';$('input-stok-sahibi').value='musteri';w.toggleStokCariSelect();$('input-stok-cari').value='1';w.closeModal('modal-stok');w.openModal('modal-stok');
 assert.equal($('input-stok-cinsi').value,'');assert.equal($('input-stok-sahibi').value,'biz');assert.equal($('stok-cari-container').style.display,'none');w.closeModal('modal-stok');
 sheet(1);sheet(2,{miktar:0,kg:0,kritikSeviye:2});sheet(3,{miktar:0,kg:0});assert.deepEqual([...w.getFilteredStoklarForReport()].map(x=>x.id),[1,2]);
 w.openStokDuzenleModal(1);type('input-duzenle-stok-miktar','4');assert.equal($('input-duzenle-stok-kg').value,'423.9');w.closeModal('modal-stok-duzenle');
 db().stoklar[0].purchaseMovementId=5;w.openStokDuzenleModal(1);$('input-duzenle-stok-kritik').value='2';w.updateStok();assert.equal(db().stoklar[0].kritikSeviye,2);w.openStokDuzenleModal(1);$('input-duzenle-stok-maliyet').value='1';w.updateStok();assert.equal(db().stoklar[0].maliyet,40);w.closeModal('modal-stok-duzenle');

 // 11. New cheque and plan have no account chosen for them; old errors are gone.
 reset();const bank=db().kasaHesaplari[1].id;db().cekSenetler.push({id:5,tip:'alinan_cek',cariId:1,firma:'IŞIK Çelik',belgeNo:'1',tutar:10,durum:'beklemede',vadeTarihi:'01.01.2027',kasaId:bank});
 w.openCekSenetModal(5);assert.equal($('input-ceksenet-kasa').value,String(bank));w.closeModal('modal-ceksenet');w.openCekSenetModal();assert.equal($('input-ceksenet-kasa').value,'');
 w.saveCekSenet();assert(d.querySelector('#modal-ceksenet .field-error'));w.closeModal('modal-ceksenet');w.openCekSenetModal();assert(!d.querySelector('#modal-ceksenet .field-error, #modal-ceksenet .form-error-summary'));w.closeModal('modal-ceksenet');
 // 12. Salaries of earlier months stay in the waiting total; a deleted tick does not block printing; export keeps the screen order.
 db().personelPuantajlari.push({id:1,donem:'2020-01',netMaas:300,odendi:false});w.renderPersonnelStats();assert.equal($('personnel-stat-pending').textContent,'₺300,00');
 db().giderler.push(...[100,10000,999].map((tutar,i)=>({id:i+1,tarih:'01.12.2026',kategori:'Kira',tutar})));w.toggleReportSelection('expenses','77',true);alerts.length=0;w.printList('expenses');assert.equal(alerts.length,0);d.getElementById('print-preview-overlay')?.closePreview?.();w.clearReportSelection('expenses');
 w.eval("LIST_SORT_STATE.expenses={key:'amount',direction:'asc'}");w.renderExpenses();assert.deepEqual([...w.getListReport('expenses').rows].map(x=>x.id),['1','3','2']);

 // 13. A rejected quote can be opened again, and a finished job can be quoted again.
 reset();w.startNewQuote();$('quote-customer').value='1';w.setQuoteItems($('quote-item-lines'),[{name:'Kesim',quantity:1,unit:'adet',unitPrice:100}]);w.calculateQuote();w.saveQuote();const q=db().teklifler[0];
 w.setQuoteStatus(q.id,'Reddedildi');w.showQuoteDetail(q.id);const again=[...d.querySelectorAll('#modal-quote-detail button')].find(b=>b.textContent.includes('Yeniden Aç'));assert(again);again.click();assert.equal(q.durum,'Revize Edildi');
 w.approveSavedQuoteAsOrder(q.id);assert.equal(db().isEmirleri.length,1);w.showQuoteDetail(q.id);[...d.querySelectorAll('#modal-quote-detail button')].find(b=>b.textContent.includes('Aynısından Yeni Teklif')).click();
 w.approveQuoteAsOrder();assert.equal(db().teklifler.length,2);assert.equal(db().isEmirleri.length,2);
 db().cariler[0].isPasif=true;w.loadQuoteAsNew(q.id);w.approveQuoteAsOrder();assert.equal(db().isEmirleri.length,2,'Pasif cariye iş açılmaz');clean();

 // 13b. Prices a line quote does not use must not reach the next one-type quote; opening as lines keeps the total.
 reset();sheet(1);w.startNewQuote();$('quote-customer').value='1';w.setQuoteItems($('quote-item-lines'),[{name:'Kesim',quantity:1,unit:'adet',unitPrice:100}]);w.calculateQuote();w.saveQuote();w.loadQuote(db().teklifler[0].id);
 assert.deepEqual([$('quote-rate').value,$('quote-kg-price').value],['120','50']);$('quote-rate').value='0';w.startNewQuote();assert.equal($('quote-rate').value,'120');
 $('quote-customer').value='1';$('quote-type').value='lazer';w.updateQuoteTypeUI();$('quote-material').value='1';$('quote-material').dispatchEvent(new w.Event('change',{bubbles:true}));$('quote-material-qty').value='2';$('quote-minutes').value='100';$('quote-rate').value='20';$('quote-material-price').value='0';fire($('quote-material-price'),'input');w.calculateQuote();w.saveQuote();
 const free=db().teklifler.at(-1);assert.equal(free.total,2400);w.loadQuoteAsItems(free.id);w.calculateQuote();w.saveQuote();const opened=db().teklifler.find(x=>x.islemTipi==='kalemli'&&x.id===free.id)||db().teklifler.at(-1);assert.equal(opened.islemTipi,'kalemli');assert.equal(opened.total,2400);
 // 13c. Three decimals on a delivery slip survive opening and saving.
 db().isEmirleri.push({id:77,orderNo:'EMR-77',customerId:'1',customerName:'IŞIK Çelik',durum:'Hazır',islemTipi:'kalemli',total:0,durumGecmisi:[],teslimFisi:{tarih:'26.12.2026',satirlar:[{ad:'Boru',miktar:12.345,birim:'KG'},{ad:'Levha',miktar:.125,birim:'KG'}]}});
 w.openDeliverySlip(77);const slip=d.querySelector('#delivery-slip-lines [data-field="miktar"]');assert.equal(slip.value,'12,345');fire(slip,'change');assert.equal($('delivery-slip-total').textContent,'12,47 KG');
 type(slip,'0,125');w.saveDeliverySlip();assert.deepEqual([...db().isEmirleri.at(-1).teslimFisi.satirlar].map(x=>x.miktar),[.125,.125]);

 // 14. A file that is not a backup is refused before anything is replaced.
 for(const bad of ['{}','{"name":"x","version":"1.0.0"}','{"schemaVersion":3}'])assert.throws(()=>w.validateAndNormalizeDB(bad,true),/tanınan/);
 w.validateAndNormalizeDB(JSON.stringify(db()),true);
 dom.window.close();console.log('Full audit: typed amounts, dates, stock use, real job cost, leftovers of cancelled forms and backup checks passed.');
})().catch(error=>{console.error(error);process.exit(1)});
