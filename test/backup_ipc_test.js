const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {pathToFileURL}=require('node:url');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'lazer-backup-ipc-'));
(async()=>{
 const handlers=new Map();const opened=[];let permission;let openResult={canceled:true};let dialogResult={canceled:true},dialogError=null;
 class Window {static fromWebContents(){return null;}constructor(){this.webContents={setWindowOpenHandler(){},on(){},session:{setPermissionRequestHandler(fn){permission=fn;}}};}loadFile(){}on(){}}
 const electron={app:{requestSingleInstanceLock:()=>true,getPath:name=>path.join(root,name),whenReady:()=>({then:fn=>fn()}),on(){},getVersion:()=> 'test'},BrowserWindow:Window,Menu:{buildFromTemplate:t=>t,setApplicationMenu(){}},ipcMain:{handle:(name,fn)=>handlers.set(name,fn)},dialog:{showOpenDialog:async()=>openResult,showSaveDialog:async()=>{if(dialogError)throw new Error(dialogError);return dialogResult;}},shell:{openPath:async folder=>{opened.push(folder);return '';}},net:{}};
 const project=path.resolve(__dirname,'..');
 class FixedDate extends Date { constructor(...args){super(...(args.length?args:['2026-09-24T12:00:00.000Z']));} }
 vm.runInNewContext(fs.readFileSync(path.join(project,'main.js'),'utf8'),{require:name=>name==='electron'?electron:name==='./pdf-metin'?{...require('../pdf-metin'),readPdfText:async(file,bytes)=>[[{x:0,y:0,text:bytes.toString()}]]}:name==='./backup-status'?require('../backup-status'):require(name),__dirname:project,process,Buffer,URL,Date:FixedDate,AbortController,setTimeout,clearTimeout,console:{error(){},log(){}}});
 const trusted={sender:{getURL:()=>pathToFileURL(path.join(project,'index.html')).href}};
 const untrusted={sender:{getURL:()=> 'https://example.invalid/'}};
 assert.equal((await handlers.get('yedek-durumu')(untrusted)).success,false);
 assert.equal((await handlers.get('veri-degisti')(untrusted,'{}')).success,false);assert(!fs.existsSync(path.join(root,'userData')));
 const result=await handlers.get('veri-degisti')(trusted,'{"cariler":[]}');assert(result.success);assert(fs.existsSync(result.path));assert.equal(result.backupStatus.available,true);
 const next=await handlers.get('veri-degisti')(trusted,'{"cariler":[],"revision":2}');assert(next.success);assert.notEqual(next.path,result.path,'Saves at the same instant must have distinct backups');assert.equal(fs.readFileSync(result.path,'utf8'),'{"cariler":[]}');
 const safety=await handlers.get('veri-degisti')(trusted,'{"cariler":[],"beforeReset":true}',{safety:true});assert(safety.success);assert.equal(safety.backupStatus.kind,'safety');
 for(let i=0;i<65;i++)assert((await handlers.get('veri-degisti')(trusted,JSON.stringify({cariler:[],revision:i}))).success);
 assert.equal(fs.readFileSync(safety.path,'utf8'),'{"cariler":[],"beforeReset":true}','Routine saves must preserve the pre-restore/reset safety snapshot');
 const files=fs.readdirSync(path.join(root,'documents','AkLazerYedek','2026','09'));assert.equal(files.filter(f=>f.endsWith('.json')).length,60,'Routine backup retention remains bounded');
 let status=await handlers.get('yedek-durumu')(trusted);assert(status.lastSuccessAt);assert(status.available);
 const before=fs.readFileSync(path.join(root,'userData','backup-status.json'),'utf8');
 assert((await handlers.get('manuel-yedek')(trusted,'{}')).canceled);assert.equal(fs.readFileSync(path.join(root,'userData','backup-status.json'),'utf8'),before);
 dialogError='Yazma izni yok';assert.equal((await handlers.get('manuel-yedek')(trusted,'{}')).success,false);status=await handlers.get('yedek-durumu')(trusted);assert.equal(status.error,'Yazma izni yok');assert(status.lastSuccessAt);
 dialogError=null;dialogResult={filePath:path.join(root,'manual.json')};const manual=await handlers.get('manuel-yedek')(trusted,'{"cariler":[]}');assert(manual.success);assert.equal(manual.backupStatus.kind,'manual');assert.equal(manual.backupStatus.error,'');
 fs.writeFileSync(manual.path,'corrupted');assert.equal((await handlers.get('yedek-durumu')(trusted)).success,false);
 const allowed=(url,name)=>{let answer;permission({getURL:()=>url},name,value=>{answer=value;});return answer;},page=trusted.sender.getURL();
 assert.equal(allowed(page,'clipboard-sanitized-write'),true);for(const [url,name] of [['https://example.invalid/','clipboard-sanitized-write'],[page,'clipboard-read'],[page,'media'],[page,'geolocation'],[page,'notifications']])assert.equal(allowed(url,name),false,name);
 // CypNest sheet folder: a new folder per export, plain .dxf names only, nothing written for a refused request.
 const plates=(files,event=trusted,title='5mm_ST37')=>handlers.get('cypnest-dxf-klasoru')(event,{title,files}),plateRoot=path.join(root,'documents','AkLazerBelgeler','CypNest'),good={name:'STK-1_4adet.dxf',content:'0\r\nEOF\r\n'};
 for(const bad of [[],null,[{...good,name:'../kacak.dxf'}],[{...good,name:'a\\b.dxf'}],[{...good,name:'x.exe'}],[{...good,name:'.dxf'}],[good,{...good,name:'stk-1_4ADET.dxf'}],[{...good,content:''}],Array(501).fill(good)])assert.equal((await plates(bad)).success,false);
 assert.equal((await plates([good],untrusted)).success,false);assert(!fs.existsSync(plateRoot));assert.equal(opened.length,0);
 const first=await plates([good,{...good,name:'STK-2.dxf'}]),second=await plates([good]),outside=await plates([good],trusted,'..\\..');
 assert(first.success);assert.deepEqual(fs.readdirSync(first.path).sort(),['STK-1_4adet.dxf','STK-2.dxf']);assert.equal(fs.readFileSync(path.join(first.path,good.name),'utf8'),good.content);
 assert.notEqual(first.path,second.path);for(const result of [first,second,outside])assert.equal(path.dirname(result.path),plateRoot);assert.deepEqual(opened,[first.path,second.path,outside.path]);
 // CypNest reports: read from the dialog, copied only when asked, by content and never by a path from the page.
 const pdf=path.join(root,'IS 1.pdf'),reportRoot=path.join(root,'documents','AkLazerBelgeler','CypNest Raporlari'),store=(names,event=trusted)=>handlers.get('cypnest-pdf-sakla')(event,names),show=(name,event=trusted)=>handlers.get('cypnest-pdf-ac')(event,name);
 const pick=async content=>{fs.writeFileSync(pdf,content);openResult={filePaths:[pdf]};const result=await handlers.get('cypnest-pdf-sec')(trusted);assert(result.success);assert.equal(JSON.stringify(result).includes(root),false,'The page never learns the path');return result.files[0].report;};
 const one=await pick('bir'),two=await pick('iki');assert.match(one,/^IS 1-[0-9a-f]{12}\.pdf$/);assert.notEqual(one,two);fs.rmSync(pdf);assert(!fs.existsSync(reportRoot));
 assert.equal((await store([one],untrusted)).success,false);assert(!fs.existsSync(reportRoot));assert.match((await show(one)).error,/bu bilgisayarda yok/);
 const mixed=await store([one,two,'../kacak-aaaaaaaaaaaa.pdf','yok-aaaaaaaaaaaa.pdf',7]);assert.equal(mixed.success,false);assert.equal(mixed.failed.length,3);
 assert.deepEqual(fs.readdirSync(reportRoot).sort(),[one,two].sort());assert.equal(fs.readFileSync(path.join(reportRoot,one),'utf8'),'bir','A deleted original is still kept');assert.equal(fs.readFileSync(path.join(reportRoot,two),'utf8'),'iki');
 assert.equal((await store([one])).success,true,'Saving again is harmless');assert.equal(await pick('bir'),one);assert.equal((await store([one])).success,true);assert.equal(fs.readdirSync(reportRoot).length,2,'The same report is kept once');
 assert.equal((await show(one,untrusted)).success,false);const opens=opened.length;assert.equal((await show(one)).success,true);assert.equal(opened.at(-1),path.join(reportRoot,one));
 for(const bad of ['../../ak-lazer-db.json','..\\x-aaaaaaaaaaaa.pdf',null,{}])assert.equal((await show(bad)).success,false);assert.equal(opened.length,opens+1);assert.equal((await store('x')).success,false);
 // Incoming records: read from one folder only, moved aside and never deleted.
 const inbox=path.join(root,'documents','AkLazerBelgeler','Gelen Kayitlar'),readIn=(event=trusted)=>handlers.get('gelen-kayit-oku')(event),closeIn=(name,result,event=trusted)=>handlers.get('gelen-kayit-kapat')(event,name,result);
 assert.equal((await readIn()).files.length,0);assert(!fs.existsSync(inbox));fs.mkdirSync(path.join(inbox,'klasor.json'),{recursive:true});
 fs.writeFileSync(path.join(inbox,'b.json'),'{"iki":2}');fs.writeFileSync(path.join(inbox,'a.json'),'{"bir":1}');fs.writeFileSync(path.join(inbox,'c.json.tmp'),'x');fs.writeFileSync(path.join(inbox,'d.txt'),'x');fs.writeFileSync(path.join(inbox,'e.json'),'x'.repeat(1024*1024+1));
 const incoming=await readIn();assert.equal(JSON.stringify(incoming.files.map(file=>[file.name,file.data,!!file.error])),JSON.stringify([['a.json','{"bir":1}',false],['b.json','{"iki":2}',false],['e.json','',true]]));assert.equal(JSON.stringify(incoming).includes(root),false);
 assert.equal((await readIn(untrusted)).success,false);assert.equal((await closeIn('a.json','islendi',untrusted)).success,false);
 for(const [name,result] of [['../../../ak-lazer-db.json','islendi'],['..\\x.json','islendi'],['a.json','sil'],['a.json','constructor'],['yok.json','islendi'],[null,'islendi']])assert.equal((await closeIn(name,result)).success,false);
 assert((await closeIn('a.json','islendi')).success);fs.writeFileSync(path.join(inbox,'a.json'),'yeni');assert((await closeIn('a.json','islendi')).success);assert((await closeIn('b.json','reddedildi')).success);
 assert.equal(fs.readdirSync(path.join(inbox,'Islendi')).length,2,'An earlier file with the same name is kept');assert.equal(fs.readdirSync(path.join(inbox,'Reddedildi')).length,1);assert.equal((await readIn()).files.length,1);
 console.log('Backup IPC: same-instant saves, protected safety snapshots, bounded retention, trusted sender, safe file writes, manual recovery and corrupt backup checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(root,{recursive:true,force:true}));
