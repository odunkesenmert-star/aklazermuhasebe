const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
(async()=>{
 const dom=new JSDOM(fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''),{url:'http://machine-quote.local',runScripts:'dangerously',pretendToBeVisual:true});
 const w=dom.window,d=w.document;const alerts=[];w.alert=m=>alerts.push(String(m));w.confirm=message => !/revizyon, başka bir işse yeni teklif/.test(message);w.console.warn=()=>{};
 const script=d.createElement('script');script.textContent=fs.readFileSync('app.js','utf8');d.body.append(script);await new Promise(r=>setTimeout(r,100));
 const db=()=>w.eval('db'),set=(id,v)=>{const e=d.getElementById(id);e.value=String(v);return e;};
 const rows=()=>[...d.querySelectorAll('#quote-machine-lines [data-machine-line]')];
 const field=(row,name,value)=>{const e=row.querySelector(`[data-field="${name}"]`);if(value!==undefined){e.value=String(value);e.dispatchEvent(new w.Event(name==='mode'?'change':'input',{bubbles:true}));}return e;};
 const lastPrint=()=>new JSDOM([...d.querySelectorAll('.print-preview-frame')].at(-1).getAttribute('srcdoc')).window.document;
 const factKeys=doc=>[...doc.querySelectorAll('.facts dt')].map(e=>e.textContent);
 const plain=value=>JSON.parse(JSON.stringify(value)); // values built inside the page come from another realm
 w.eval(`db=createEmptyDatabase();db.ayarlar.karlilik.iscilikSaatMaliyeti=300;
  db.cariler=[{id:10,kodu:'CAR-1',adi:'Yapıser Ticaret',tip:'musteri',bakiye:0,ledgerOpeningBalance:0}];
  db.stoklar=[{id:5,kodu:'STK-3MM-01',cinsi:'ST37',mm:3,en:1500,boy:3000,ebat:'1500x3000',miktar:10,kg:1059.75,maliyet:37.5,sahibiTipi:'biz'}];
  db.stokHareketleri=[{id:1,stokId:5,tip:'Stok Girişi',alan:'miktar',miktar:10,onceki:0,sonraki:10},{id:2,stokId:5,tip:'Stok Girişi',alan:'kg',miktar:1059.75,onceki:0,sonraki:1059.75}];`);

 // A material picked on a laser quote must not leak into the machine quote.
 w.eval('activeQuoteId=null;activeQuoteFingerprint=""');set('quote-type','lazer');w.updateQuoteTypeUI();w.renderCariler();set('quote-customer',10);w.updateQuoteMaterials();set('quote-material',5);set('quote-material-qty',3);
 set('quote-type','makine');w.updateQuoteTypeUI();
 assert(d.getElementById('quote-material-group').hidden&&d.getElementById('quote-material-qty-row').hidden&&d.getElementById('quote-material-price-group').hidden,'Material fields are hidden');
 assert(!d.getElementById('quote-machine-fields').hidden);assert.equal(d.getElementById('quote-lazer-fields').style.display,'none');assert.equal(d.getElementById('quote-kg-fields').style.display,'none');
 assert.equal(rows().length,1,'One empty machine line to start');assert.equal(field(rows()[0],'laborRate').value,'300','Labour rate defaults to the profitability setting');
 assert.equal(d.getElementById('summary-cut-label').textContent,'Makine Bedeli:');assert.equal(d.getElementById('summary-mat-container').style.display,'none');

 // Name, a whole quantity and a positive price are required.
 alerts.length=0;assert.equal(w.getQuoteData(),null);assert(alerts.at(-1).includes('makine adını'));
 field(rows()[0],'name','Paketleme Makinesi');field(rows()[0],'quantity',0);alerts.length=0;assert.equal(w.getQuoteData(),null);assert(alerts.at(-1).includes('tam sayı'));
 field(rows()[0],'quantity',1.5);alerts.length=0;assert.equal(w.getQuoteData(),null);assert(alerts.at(-1).includes('tam sayı'));
 field(rows()[0],'quantity',2);alerts.length=0;assert.equal(w.getQuoteData(),null);assert(alerts.at(-1).includes('birim fiyat'));
 field(rows()[0],'unitPrice',-5);alerts.length=0;assert.equal(w.getQuoteData(),null);assert(alerts.at(-1).includes('sıfır veya daha büyük'));
 field(rows()[0],'unitPrice',10000);assert.equal(rows()[0].querySelector('[data-line-output]').textContent,`2 adet × ${w.formatCurrency(10000)} = ${w.formatCurrency(20000)}`);

 // Cost mode: (parts 5.000 + 10 h × 300) × 1,25 = 10.000 per machine.
 w.addQuoteMachineLine();assert.equal(rows().length,2);const second=rows()[1];
 field(second,'name','Konveyör Bandı');field(second,'mode','cost');
 assert(second.querySelector('[data-mode-panel="fixed"]').hidden&&!second.querySelector('[data-mode-panel="cost"]').hidden);
 field(second,'partsCost',5000);field(second,'laborHours',10);field(second,'marginPercent',25);
 const secondOutput=second.querySelector('[data-line-output]').textContent;assert(secondOutput.includes(`Birim maliyet ${w.formatCurrency(8000)}`)&&secondOutput.includes(`= ${w.formatCurrency(10000)}`));
 set('quote-discount',5);set('quote-tax-rate',20);w.calculateQuote();
 assert.equal(d.getElementById('summary-cut').textContent,w.formatCurrency(30000));assert.equal(d.getElementById('summary-sub').textContent,w.formatCurrency(28500));assert.equal(d.getElementById('summary-total').textContent,w.formatCurrency(34200));

 // Removing a line recalculates; removing the last one leaves an empty line.
 w.addQuoteMachineLine();assert.equal(rows().length,3);w.removeQuoteMachineLine(rows()[2].querySelector('.quote-machine-remove'));assert.equal(rows().length,2);
 assert.equal(d.getElementById('summary-cut').textContent,w.formatCurrency(30000));

 w.saveQuote();const quote=db().teklifler.at(-1);
 assert.equal(quote.islemTipi,'makine');assert.equal(quote.stokId,'0');assert.equal(quote.stokQty,0);assert.equal(quote.minutes,0);assert.equal(quote.rate,0);
 assert.equal(quote.operationCost,30000);assert.equal(quote.materialCost,0);assert.equal(quote.subTotal,28500);assert.equal(quote.tax,5700);assert.equal(quote.total,34200);
 assert.equal(quote.description,'Paketleme Makinesi (2 adet), Konveyör Bandı','An empty description is filled from the machine names');
 assert.deepEqual(plain(quote.machineLines.map(l=>[l.name,l.quantity,l.mode,l.unitPrice,l.amount])),[['Paketleme Makinesi',2,'fixed',10000,20000],['Konveyör Bandı',1,'cost',10000,10000]]);
 assert.equal(quote.costMaterial,5000);assert.equal(quote.costLaborHours,10);assert.equal(quote.costLaborRate,300);
 alerts.length=0;w.saveQuote();assert.equal(db().teklifler.length,1);assert(alerts.at(-1).includes('zaten kaydedildi'),'The same machine quote is not saved twice');

 // Customer document: one line per machine, no costs, no repeated subject.
 w.printQuoteById(quote.id);let pdoc=lastPrint();let lines=[...pdoc.querySelectorAll('.doc-lines tbody tr')];
 assert.deepEqual(lines.map(r=>r.querySelector('.line-title').textContent),['Paketleme Makinesi','Konveyör Bandı']);
 assert.equal(lines[0].querySelector('.line-qty').textContent.replace(/\s/g,''),'2adet');
 assert.deepEqual(lines.map(r=>r.querySelector('.line-amount').textContent),[w.formatCurrency(20000),w.formatCurrency(10000)]);
 assert(!pdoc.body.textContent.includes(w.formatCurrency(5000))&&!pdoc.body.textContent.includes(w.formatCurrency(8000)),'Costs stay off the customer document');
 assert(!factKeys(pdoc).includes('Konu'),'An auto-filled description is not printed as a subject');
 assert(w.getPrintLineItemsHTML(w.getWorkLineItems({islemTipi:'makine',machineLines:[{name:'<b>X</b>',quantity:1,unitPrice:5}],subTotalBeforeDiscount:5})).includes('&lt;b&gt;X&lt;/b&gt;'),'Machine names are escaped');

 // Detail modal lists the machines instead of a material amount.
 w.showQuoteDetail(quote.id);const modal=d.getElementById('modal-quote-detail').textContent;
 assert(modal.includes('Paketleme Makinesi')&&modal.includes(`2 adet × ${w.formatCurrency(10000)} = ${w.formatCurrency(20000)}`)&&modal.includes(`maliyet ${w.formatCurrency(8000)}`));assert(!modal.includes('Malzeme bedeli'));

 // Loading restores lines and modes; the auto description stays empty so it follows the names.
 w.setQuoteMachineLines([]);set('quote-type','lazer');w.updateQuoteTypeUI();set('quote-description','x');
 w.loadQuote(quote.id);assert.equal(d.getElementById('quote-type').value,'makine');assert.equal(rows().length,2);
 assert.equal(field(rows()[1],'mode').value,'cost');assert(!rows()[1].querySelector('[data-mode-panel="cost"]').hidden);
 assert.equal(field(rows()[1],'partsCost').value,'5000');assert.equal(field(rows()[0],'unitPrice').value,'10000');
 assert.equal(d.getElementById('quote-description').value,'');assert.equal(w.getQuoteData().total,quote.total);

 // A changed price is a new quote; a typed description is printed as the subject and kept on load.
 field(rows()[0],'unitPrice',12000);set('quote-description','Paketleme hattı, yerinde montaj dahil');w.saveQuote();assert.equal(db().teklifler.length,2,'A changed machine price is a new quote');
 const revised=db().teklifler.at(-1);assert.equal(revised.operationCost,34000);
 w.printQuoteById(revised.id);pdoc=lastPrint();assert(factKeys(pdoc).includes('Konu')&&pdoc.body.textContent.includes('Paketleme hattı, yerinde montaj dahil'));
 w.loadQuote(revised.id);assert.equal(d.getElementById('quote-description').value,'Paketleme hattı, yerinde montaj dahil');

 // Work order: machine lines carried over, no stock reserved, estimated profit from the known costs.
 w.approveSavedQuoteAsOrder(quote.id);const order=db().isEmirleri.at(-1);
 assert.equal(order.islemTipi,'makine');assert.equal(order.machineLines.length,2);assert.equal(order.stokRezerveMiktar,0,'Machines reserve no stock');
 assert.equal(order.costMaterial,5000);assert.equal(order.costLabor,3000);assert.equal(order.costTotal,8000);assert.equal(order.grossProfit,20500);
 assert.equal(db().stoklar[0].miktar,10,'Stock is untouched');
 w.printOrderStatement(order.id);pdoc=lastPrint();assert.equal(pdoc.querySelectorAll('.doc-lines tbody tr').length,2);
 assert(factKeys(pdoc).includes('İşlem türü')&&!factKeys(pdoc).includes('Malzeme'),'No customer-material fact on a machine order');
 w.openOrderHistory(order.id);assert.equal(d.getElementById('history-material-title').textContent,'Makine Kalemleri');assert(d.getElementById('history-material-details').textContent.includes('Konveyör Bandı'));

 // Invoice snapshot keeps the machine lines; the data survives normalisation.
 const snapshot=w.createInvoiceDocumentSnapshot({tutar:order.total,matrah:order.subTotal,kdvTutari:order.tax,kdvOrani:20,aciklama:''},order,null,db().ayarlar);
 assert.deepEqual(plain(snapshot.items.map(i=>[i.title,i.quantity,i.amount])),[['Paketleme Makinesi',2,20000],['Konveyör Bandı',1,10000]]);
 const normalized=w.validateAndNormalizeDB(JSON.stringify(db()));assert.deepEqual(plain(normalized.teklifler[0].machineLines),plain(quote.machineLines));

 // Machine quotes print the machine conditions instead of the cutting ones; empty leaves only the validity line.
 const terms=doc=>[...doc.querySelectorAll('.terms li')].map(li=>li.textContent);
 w.printQuoteById(quote.id);pdoc=lastPrint();assert.equal(terms(pdoc).length,1,'Without machine conditions only the validity line is printed');assert(terms(pdoc)[0].startsWith('Fiyatlar teklif tarihinden'));
 w.openAyarlarModal();assert.equal(d.getElementById('input-belge-makine-kosullar').value,'');
 set('input-belge-kosullar','Lazer koşulu');set('input-belge-makine-kosullar','Kurulum fiyata dahildir.\n\nGaranti 2 yıldır.');w.saveAyarlar();
 assert.equal(w.getDocumentSettings().makineTeklifKosullari,'Kurulum fiyata dahildir.\nGaranti 2 yıldır.');
 w.printQuoteById(quote.id);pdoc=lastPrint();assert.deepEqual(terms(pdoc).slice(1),['Kurulum fiyata dahildir.','Garanti 2 yıldır.']);
 w.printQuoteDocument({islemTipi:'lazer',customerId:'internal',customerName:'Firma içi',minutes:10,rate:10,operationCost:100,subTotalBeforeDiscount:100,subTotal:100,tax:20,taxRate:20,total:120});pdoc=lastPrint();
 assert.deepEqual(terms(pdoc).slice(1),['Lazer koşulu'],'Cutting quotes keep the general conditions');
 w.openAyarlarModal();assert.equal(d.getElementById('input-belge-makine-kosullar').value,'Kurulum fiyata dahildir.\nGaranti 2 yıldır.');
 set('input-belge-makine-kosullar',Array.from({length:9},(_,i)=>`Koşul ${i+1}`).join('\n'));alerts.length=0;w.saveAyarlar();
 assert(alerts.at(-1).includes('makine teklifi koşulu'));assert.equal(w.getDocumentSettings().makineTeklifKosullari,'Kurulum fiyata dahildir.\nGaranti 2 yıldır.','Too many conditions are not saved');
 assert.equal(w.validateAndNormalizeDB(JSON.stringify(db())).ayarlar.belge.makineTeklifKosullari,'Kurulum fiyata dahildir.\nGaranti 2 yıldır.','Machine conditions survive normalisation');

 // A long machine list ends with "ve N makine daha" instead of a cut name; it is not a typed subject and re-saving adds nothing.
 const names=['Otomatik paketleme ve etiketleme makinesi','Paslanmaz konveyör bandı ve döner tabla','Hidrolik pres ünitesi ve kalıp seti','Elektrik panosu ve operatör paneli','Toz toplama ve filtre sistemi'];
 w.setQuoteMachineLines(names.map(name=>({name,quantity:2,mode:'fixed',unitPrice:1000})));set('quote-description','');set('quote-ozel-kosullar','');set('quote-discount',0);w.eval('activeQuoteId=null;activeQuoteFingerprint=""');
 w.saveQuote();const longQuote=db().teklifler.at(-1);
 assert(longQuote.description.length<=200&&/ ve \d+ makine daha$/.test(longQuote.description),longQuote.description);assert.equal(w.getMachineQuoteSubject(longQuote),'');
 alerts.length=0;w.loadQuote(longQuote.id);assert.equal(d.getElementById('quote-description').value,'');w.saveQuote();assert(alerts.at(-1).includes('zaten kaydedildi'),'A long machine list is not saved twice');
 const legacyCut=names.map(name=>`${name} (2 adet)`).join(', ').slice(0,200);assert.equal(w.getMachineQuoteSubject({...longQuote,description:legacyCut}),'','Summaries cut by v1.5.27–1.5.29 still count as automatic');

 // Labour hours keep three decimals: 0,333 h × 300 = 99,90.
 w.setQuoteMachineLines([{name:'Ayar',quantity:1,mode:'cost',partsCost:0,laborHours:0.333,laborRate:300,marginPercent:0}]);
 assert.equal(w.getQuoteData().machineLines[0].unitPrice,99.9);

 // Limits stop typing slips, including a cost-based price that grows past the unit price limit.
 for(const [line,text] of [[{name:'A',quantity:1,mode:'fixed',unitPrice:100000001},'birim fiyat en fazla'],[{name:'A',quantity:10001,mode:'fixed',unitPrice:1},'adet en fazla'],
  [{name:'A',quantity:1,mode:'cost',partsCost:1,laborHours:0,laborRate:0,marginPercent:1001},'kâr oranı en fazla'],[{name:'A',quantity:1,mode:'cost',partsCost:90000000,laborHours:0,laborRate:0,marginPercent:50},'hesaplanan birim fiyat']]){
  w.setQuoteMachineLines([line]);alerts.length=0;assert.equal(w.getQuoteData(),null,text);assert(alerts.at(-1).includes(text),alerts.at(-1));
 }

 // Different line rates: the order's labour cost plus the carried remainder equals the exact labour cost.
 const mixedCosts=w.getMachineCostInputs([w.calculateMachineLine({name:'A',quantity:1,mode:'cost',laborHours:1,laborRate:100}),w.calculateMachineLine({name:'B',quantity:1,mode:'cost',laborHours:2,laborRate:101})]);
 const mixedProfit=w.calculateOrderProfitability({subTotal:1000,...mixedCosts});assert.equal(w.roundMoney(mixedProfit.costLabor+mixedProfit.costOther),302,JSON.stringify(mixedCosts));

 // Loading a non-machine quote clears machine rows of an earlier machine quote.
 w.loadQuote(quote.id);assert.equal(rows().length,2);
 w.eval(`db.teklifler.push({id:777,teklifNo:'TEK-L',tarih:'01.11.2026',durum:'Beklemede',islemTipi:'lazer',customerId:10,customerName:'Yapıser Ticaret',description:'Flanş',minutes:10,rate:10,stokId:'0',stokQty:0,operationCost:100,materialCost:0,subTotalBeforeDiscount:100,subTotal:100,tax:20,taxRate:20,total:120})`);
 w.loadQuote(777);set('quote-type','makine');w.updateQuoteTypeUI();assert.deepEqual(plain(rows().map(r=>field(r,'name').value)),[''],'No machine rows leak from the earlier quote');

 // Stray machine lines on another type are ignored; a machine quote without lines says so; imports are cleaned.
 assert.equal(w.getMachineLines({islemTipi:'lazer',machineLines:[{name:'Gizli',quantity:1,unitPrice:5}]}).length,0);
 w.eval(`db.teklifler.push({id:778,teklifNo:'TEK-M0',tarih:'01.11.2026',islemTipi:'makine',customerId:10,customerName:'Yapıser Ticaret',operationCost:10,subTotalBeforeDiscount:10,subTotal:10,tax:2,taxRate:20,total:12})`);
 w.showQuoteDetail(778);assert(d.getElementById('modal-quote-detail').textContent.includes('Kayıtlı makine satırı yok'));
 const cleaned=w.validateAndNormalizeDB(JSON.stringify({...JSON.parse(JSON.stringify(db())),teklifler:[{id:901,islemTipi:'makine',machineLines:'abc',ozelKosullar:{a:1}},{id:902,islemTipi:'makine',machineLines:[null,5,{name:'X',quantity:1,unitPrice:-3}]}]})).teklifler;
 assert.deepEqual(plain(cleaned[0].machineLines),[]);assert.equal(cleaned[0].ozelKosullar,'');assert.equal(cleaned[1].machineLines.length,1);assert.equal(cleaned[1].machineLines[0].unitPrice,0,'Negative imported prices are clamped');

 // Other operation types are unchanged after a machine quote.
 set('quote-type','lazer');w.updateQuoteTypeUI();
 assert(!d.getElementById('quote-material-group').hidden&&d.getElementById('quote-machine-fields').hidden);assert.equal(d.getElementById('summary-mat-container').style.display,'flex');assert.equal(d.getElementById('summary-cut-label').textContent,'Kesim Bedeli:');

 console.log('Machine quotes: type switch, fixed and cost pricing, validation, totals, duplicate guard, print without costs, detail, load, subject, work order profitability, invoice lines, persistence, machine conditions, long lists, limits, labour hours and costs, form reset and import cleaning passed.');
})().catch(error=>{console.error(error);process.exit(1);});
