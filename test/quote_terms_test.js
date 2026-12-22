const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
(async()=>{
 const dom=new JSDOM(fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''),{url:'http://quote-terms.local',runScripts:'dangerously',pretendToBeVisual:true});
 const w=dom.window,d=w.document;const alerts=[];w.alert=m=>alerts.push(String(m));w.confirm=message => !/revizyon, başka bir işse yeni teklif/.test(message);w.console.warn=()=>{};
 const script=d.createElement('script');script.textContent=fs.readFileSync('app.js','utf8');d.body.append(script);await new Promise(r=>setTimeout(r,100));
 const db=()=>w.eval('db'),set=(id,v)=>{const e=d.getElementById(id);e.value=String(v);return e;};
 const terms=()=>[...new JSDOM([...d.querySelectorAll('.print-preview-frame')].at(-1).getAttribute('srcdoc')).window.document.querySelectorAll('.terms li')].map(li=>li.textContent);
 const count=()=>db().teklifler.length;
 w.eval(`db=createEmptyDatabase();
  db.cariler=[{id:10,kodu:'CAR-1',adi:'Yapıser Ticaret',tip:'musteri',bakiye:0,ledgerOpeningBalance:0}];
  db.stoklar=[{id:5,kodu:'STK-3MM-01',cinsi:'ST37',mm:3,en:1500,boy:3000,ebat:'1500x3000',miktar:10,kg:1059.75,maliyet:37.5,sahibiTipi:'biz'}];
  db.stokHareketleri=[{id:1,stokId:5,tip:'Stok Girişi',alan:'miktar',miktar:10,onceki:0,sonraki:10},{id:2,stokId:5,tip:'Stok Girişi',alan:'kg',miktar:1059.75,onceki:0,sonraki:1059.75}];`);
 w.openAyarlarModal();set('input-belge-kosullar','Genel koşul');set('input-belge-teslim-suresi','Onaydan sonra 5 iş günü');set('input-belge-odeme','Havale');w.saveAyarlar();
 w.applyQuoteTermDefaults(true);

 // A laser quote with its own terms: blank lines are dropped, the terms print after the general ones.
 w.eval('activeQuoteId=null;activeQuoteFingerprint=""');set('quote-type','lazer');w.updateQuoteTypeUI();w.renderCariler();set('quote-customer',10);w.updateQuoteMaterials();set('quote-material',5);
 set('quote-material-qty',2);set('quote-minutes',60);set('quote-rate',30);set('quote-description','Panel');
 set('quote-ozel-kosullar','Nakliye ve kurulum fiyata dahildir.\n\n  Şehir dışı montajda konaklama alıcıya aittir. ');
 w.saveQuote();const quote=db().teklifler.at(-1);
 assert.equal(quote.ozelKosullar,'Nakliye ve kurulum fiyata dahildir.\nŞehir dışı montajda konaklama alıcıya aittir.');
 w.printQuoteById(quote.id);const printed=terms();
 assert(printed[0].startsWith('Fiyatlar teklif tarihinden'));assert.deepEqual(printed.slice(1),['Genel koşul','Nakliye ve kurulum fiyata dahildir.','Şehir dışı montajda konaklama alıcıya aittir.']);
 w.showQuoteDetail(quote.id);assert(d.getElementById('modal-quote-detail').textContent.includes('Özel koşullar'));

 // Unchanged form: not saved twice. Changing only a term saves a new quote with that term.
 alerts.length=0;w.saveQuote();assert.equal(count(),1);assert(alerts.at(-1).includes('zaten kaydedildi'));
 set('quote-odeme-sekli','Peşin');w.saveQuote();assert.equal(count(),2,'A changed payment term is saved');assert.equal(db().teklifler.at(-1).odemeSekli,'Peşin');
 set('quote-teslim-suresi','10 iş günü');w.saveQuote();assert.equal(count(),3,'A changed delivery time is saved');
 set('quote-gecerlilik-gun',30);w.saveQuote();assert.equal(count(),4,'A changed validity is saved');
 set('quote-ozel-kosullar','Nakliye alıcıya aittir.');w.saveQuote();assert.equal(count(),5,'Changed special terms are saved');assert.equal(db().teklifler.at(-1).ozelKosullar,'Nakliye alıcıya aittir.');

 // Limits: at most 8 lines of at most 220 characters.
 set('quote-ozel-kosullar',Array.from({length:9},(_,i)=>`Koşul ${i+1}`).join('\n'));alerts.length=0;assert.equal(w.getQuoteData(),null);assert(alerts.at(-1).includes('Teklife özel'));
 set('quote-ozel-kosullar','x'.repeat(221));alerts.length=0;assert.equal(w.getQuoteData(),null);assert(alerts.at(-1).includes('220'));

 // Loading brings the terms back; a quote without special terms clears the field.
 w.loadQuote(quote.id);assert.equal(d.getElementById('quote-ozel-kosullar').value,quote.ozelKosullar);assert.equal(d.getElementById('quote-odeme-sekli').value,'Havale');
 alerts.length=0;w.saveQuote();assert.equal(count(),5);assert(alerts.at(-1).includes('zaten kaydedildi'),'A loaded quote saved unchanged is the same quote');

 // Quotes saved before terms existed compare against the current defaults, so re-saving them adds nothing.
 w.eval(`const legacy={...db.teklifler[0],id:createRecordId(),teklifNo:'TEK-ESKI-1',description:'Eski teklif'};['teslimSuresi','odemeSekli','gecerlilikGun','ozelKosullar'].forEach(k=>delete legacy[k]);db.teklifler.push(legacy)`);
 const legacy=db().teklifler.at(-1);w.loadQuote(legacy.id);assert.equal(d.getElementById('quote-ozel-kosullar').value,'');
 alerts.length=0;w.saveQuote();assert.equal(count(),6,'Only the legacy record itself exists');assert(alerts.at(-1).includes('zaten kaydedildi'));

 // An approved quote loaded back still recognises its own stock reservation.
 w.approveSavedQuoteAsOrder(quote.id);const order=db().isEmirleri.at(-1);assert.equal(order.ozelKosullar,quote.ozelKosullar);
 w.loadQuote(quote.id);assert.equal(w.getQuoteReservationOrderId(),order.id);
 set('quote-ozel-kosullar','Farklı koşul');assert.equal(w.getQuoteReservationOrderId(),null,'An edited form is no longer the approved quote');

 // Special terms survive normalisation.
 assert.equal(w.validateAndNormalizeDB(JSON.stringify(db())).teklifler[0].ozelKosullar,quote.ozelKosullar);

 console.log('Quote terms: special terms save, print after general terms, limits, detail, load, term changes saved as new quotes, legacy quotes, reservation match and persistence passed.');
})().catch(error=>{console.error(error);process.exit(1);});
