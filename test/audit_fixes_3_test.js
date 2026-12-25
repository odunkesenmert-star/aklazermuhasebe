const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),{pathToFileURL}=require('node:url'),{JSDOM}=require('jsdom');
(async()=>{
 const dom=new JSDOM(fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''),{url:'http://audit-fixes-3.local',runScripts:'dangerously',pretendToBeVisual:true});
 const w=dom.window,d=w.document;const alerts=[];w.alert=m=>alerts.push(String(m));w.confirm=message => !/revizyon, başka bir işse yeni teklif/.test(message);w.console.warn=()=>{};
 const script=d.createElement('script');script.textContent=fs.readFileSync('app.js','utf8');d.body.append(script);await new Promise(r=>setTimeout(r,100));
 const db=()=>w.eval('db'),set=(id,v)=>{const e=d.getElementById(id);e.value=String(v);return e;};
 const lastPrint=()=>new JSDOM([...d.querySelectorAll('.print-preview-frame')].at(-1).getAttribute('srcdoc')).window.document;
 w.eval(`db=createEmptyDatabase();
  db.cariler=[{id:10,kodu:'CAR-1',adi:'Yapıser Ticaret',tip:'musteri',bakiye:0,ledgerOpeningBalance:0}];
  db.stoklar=[{id:5,kodu:'STK-3MM-01',cinsi:'ST37',mm:3,en:1500,boy:3000,ebat:'1500x3000',miktar:10,kg:1059.75,maliyet:37.5,sahibiTipi:'biz'}];
  db.stokHareketleri=[{id:1,stokId:5,tip:'Stok Girişi',alan:'miktar',miktar:10,onceki:0,sonraki:10},{id:2,stokId:5,tip:'Stok Girişi',alan:'kg',miktar:1059.75,onceki:0,sonraki:1059.75}];`);

 // Dates are built as dd.mm.yyyy whatever the runtime's locale data (ICU 79 writes 2.6.2026 for toLocaleDateString).
 assert.equal(w.formatTRDate(new Date(2026,5,2)),'02.06.2026');assert.equal(w.formatTRDateTime(new Date(2026,5,2,9,5,7)),'02.06.2026 09:05:07');
 assert.equal(w.formatTRDate(new Date('x')),'Invalid Date');
 const lateNight=new Date(2026,0,1,1,30);assert.equal(w.formatLocalISODate(lateNight),`${lateNight.getFullYear()}-01-01`,'File names use the local date, not UTC');
 const source=fs.readFileSync('app.js','utf8');
 assert(!/\.toLocaleDateString\('tr-TR'\)/.test(source),'No date is formatted with the default tr-TR pattern');
 assert(!/new Date\([^)]*\)\.toLocaleString\('tr-TR'\)/.test(source)&&!/\bdate\.toLocaleString\('tr-TR'\)/.test(source),'No date-time is formatted with the default tr-TR pattern');
 w.eval('activeQuoteId=null;activeQuoteFingerprint=""');set('quote-type','lazer');w.updateQuoteTypeUI();w.renderCariler();set('quote-customer',10);w.updateQuoteMaterials();set('quote-material','0');
 set('quote-minutes',10);set('quote-rate',10);set('quote-description','Tarih denemesi');w.saveQuote();assert.match(db().teklifler.at(-1).tarih,/^\d{2}\.\d{2}\.\d{4}$/);

 // Raw material lines and quick-sale receipts name the grade again; sheet size stays off.
 set('quote-type','hammadde');w.updateQuoteTypeUI();w.updateQuoteMaterials();set('quote-material',5);set('quote-kg-amount',211.95);set('quote-kg-price',40);w.saveQuote();assert.equal(db().teklifler.at(-1).islemTipi,'hammadde',alerts.at(-1));
 w.printQuoteById(db().teklifler.at(-1).id);const rawChips=[...lastPrint().querySelectorAll('.doc-lines tbody tr .chip')].map(c=>c.textContent);
 assert.deepEqual(rawChips,['ST37','3 mm'],'Raw material line shows grade and thickness');
 const receipt=w.getQuickSalePrintHTML({satisNo:'HS-1',tarih:'01.11.2026',status:'active',aciklama:'Sac satışı',stokId:5,stokAdi:'ST37',stokAlan:'adet',stokMiktar:1,matrah:100,kdvOrani:20,kdvTutari:20,tutar:120,kasaTip:'nakit',kasaAdi:'Kasa'});
 const receiptChips=[...new JSDOM(receipt).window.document.querySelectorAll('.chip')].map(c=>c.textContent);assert.deepEqual(receiptChips,['ST37','3 mm']);

 // A changed material weight and KG price with the same total is a new quote; quotes saved before these fields still match.
 set('quote-type','lazer');w.updateQuoteTypeUI();w.updateQuoteMaterials();set('quote-material',5);w.updateQuoteMaterialPrice(true);set('quote-material-qty',1);set('quote-minutes',60);set('quote-rate',30);set('quote-description','KG fiyatı');
 const kg=()=>d.getElementById('quote-material-kg'),price=()=>d.getElementById('quote-material-price');
 const priceBy=(k,p)=>{kg().value=String(k);kg().dataset.manual='true';price().value=String(p);price().dataset.manual='true';w.calculateQuote();};
 w.eval('activeQuoteId=null;activeQuoteFingerprint=""');priceBy(40,45);w.saveQuote();const first=db().teklifler.at(-1);assert.equal(first.materialKg,40);
 const before=db().teklifler.length;priceBy(45,40);alerts.length=0;w.saveQuote();assert.equal(db().teklifler.length,before+1,alerts.at(-1));assert.equal(db().teklifler.at(-1).materialKgPrice,40);
 priceBy(45,40);alerts.length=0;w.saveQuote();assert(alerts.at(-1).includes('zaten kaydedildi'),'The same breakdown is not saved twice');
 assert.equal(w.hasSameMaterialPricing({},{materialKg:40,materialKgPrice:45}),true,'Older quotes without KG pricing still match');

 // Text from a crafted backup cannot break rendering.
 assert.equal(w.plainText({toString:null}),'');

 // Main process: archive paths stay inside AkLazerBelgeler, and default file names use the local date.
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lazer-audit-3-'));const handlers=new Map();let saveOptions=null;
 class FixedDate extends Date{constructor(...args){super(...(args.length?args:[2026,0,1,1,30]));}}
 class Win{constructor(){this.webContents={setWindowOpenHandler(){},on(){},session:{setPermissionRequestHandler(){}}};}loadFile(){}on(){}static fromWebContents(){return null;}}
 const electron={app:{requestSingleInstanceLock:()=>true,getPath:n=>path.join(root,n),whenReady:()=>({then:f=>f()}),on(){},getVersion:()=>'test'},BrowserWindow:Win,Menu:{buildFromTemplate:t=>t,setApplicationMenu(){}},ipcMain:{handle:(n,f)=>handlers.set(n,f)},
  dialog:{showSaveDialog:async(...args)=>{saveOptions=args.at(-1);return {canceled:true};}},shell:{openExternal:async()=>{},openPath:async()=>'',showItemInFolder(){}},net:{}};
 const context={require:n=>n==='electron'?electron:n==='./backup-status'?require('../backup-status'):require(n),__dirname:path.resolve(__dirname,'..'),process,Buffer,URL,Date:FixedDate,AbortController,setTimeout,clearTimeout,console:{error(){},log(){}}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','main.js'),'utf8'),context);
 const trusted={sender:{getURL:()=>pathToFileURL(path.resolve(__dirname,'..','index.html')).href}};
 const pdf=path.join(root,'kaynak.pdf');fs.writeFileSync(pdf,'%PDF-1.4');const archiveRoot=path.join(root,'documents','AkLazerBelgeler')+path.sep;
 for(const payload of [{category:'..',ownerName:'..'},{category:'Faturalar',ownerName:'..'},{category:'Faturalar',ownerName:'../..'}]){
  const result=await handlers.get('belge-arsivle')(trusted,{sourcePath:pdf,...payload});assert(result.success&&result.path.startsWith(archiveRoot),JSON.stringify({payload,result}));
 }
 assert.equal(context.makeSafeFileName('..'),'belge');assert.equal(context.makeSafeFileName(' .gizli. '),'gizli');
 const local=new FixedDate();const stamp=`${local.getFullYear()}-${String(local.getMonth()+1).padStart(2,'0')}-${String(local.getDate()).padStart(2,'0')}`;
 await handlers.get('manuel-yedek')(trusted,'{}');assert.equal(saveOptions.defaultPath,`prolazer-yedek-${stamp}.json`);
 await handlers.get('pdf-kaydet')(trusted,{html:'<html><head></head><body>x</body></html>',title:'Fiyat Teklifi'});assert.equal(saveOptions.defaultPath,`Fiyat Teklifi-${stamp}.pdf`);
 fs.rmSync(root,{recursive:true,force:true});

 console.log('Audit fixes 3: ICU-independent dates, local file dates, raw material and quick-sale grade, material pricing duplicates, crafted text, archive paths and default file names passed.');
})().catch(error=>{console.error(error);process.exit(1);});
