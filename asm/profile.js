// prof4.js - where does the time go? Runs zork-store.csv headless with keys,
// attributing simulated time to the routine (label) each instruction word is in.
const fs=require('fs'),vm=require('vm'),path=require('path');const sim=process.argv[2];if(!sim){console.error('usage: node profile.js /path/to/simulator [keys]');process.exit(1);}
let OUT='';globalThis.postMessage=m=>{if(m.action==='flexoprint')OUT+=m.text;};globalThis.indexedDB={open:()=>({}),deleteDatabase:()=>({})};globalThis.XMLHttpRequest=class{open(){}send(){}};
globalThis.importScripts=(...f)=>{for(const x of f){let c=fs.readFileSync(path.join(sim,x),'utf8');if(x==='flexowriter.js')c=c.replace(/const FLEXO_CHAR_TIME = \d+;/,'const FLEXO_CHAR_TIME = 1;');vm.runInThisContext(c,{filename:x});}};
const log=console.log;console.log=()=>{};
vm.runInThisContext(fs.readFileSync(path.join(sim,'computer.js'),'utf8'));const comp=vm.runInThisContext('comp');clearInterval(comp.ClockTimer);if(comp.persistTimer)clearInterval(comp.persistTimer);
const rows=fs.readFileSync('zork-store.csv','utf8').split('\n');let rowid=0;const data={'IAS Store':[],'Drum 0':[],'Drum 1':[],'Drum 2':[]};
for(let r=0;r<=4;r++){const row=rows[rowid].split(',');if(row[0]==='Registers'){rowid++;data.Registers=rows[rowid];rowid++;}else if(row[0]==='IAS Store'){for(let a=0;a<200;a++){rowid++;data['IAS Store'].push(rows[rowid]);}rowid++;}else if(row[0].startsWith('Drum ')){for(let a=0;a<1200;a++){rowid++;data[row[0]].push(rows[rowid]);}rowid++;}}
comp.loadDumpData(data);comp.flossiemillswitch='hex';
const S=JSON.parse(fs.readFileSync('zork-symbols.json'));const labs=Object.entries(S).sort((a,b)=>a[1]-b[1]);
const OVLA=S.ZTOKEN!==undefined?S.ZSREAD:0;const FR=S.MEMTEND;
const owner=a=>{let o='?';for(const[k,v]of labs){if(v<=a)o=k;else break;}return o;};
const ownCache={};const own=a=>{if(a>=S.ZSREAD&&a<1540)return 'OVERLAY'+comp.IAS.getaddr(S.CUROVL);return ownCache[a]||(ownCache[a]=owner(a));};
// group labels into routines: only labels that start a routine (have ENTER or are handlers) - approximate by top-level names list
const keys=[...(process.argv[3]||'open mailbox\n').replace(/\\n/g,'\n')].map(c=>c==='\n'?'Enter':c);
let cur=null,last=0;const t={};const ic={};let drum=0,icount=0;
const lf=comp.loadInstruction.bind(comp);comp.loadInstruction=(a,j)=>{const now=comp.cycles;if(cur!==null){t[cur]=(t[cur]||0)+now-last;}cur=own(a);last=now;return lf(a,j);};
const ex=comp.execute.bind(comp);comp.execute=()=>{icount++;if(cur)ic[cur]=(ic[cur]||0)+1;return ex();};
const di=comp.druminstruction.bind(comp);comp.druminstruction=c=>{drum++;return di(c);};
comp.setRunning(true);let n=0,startMove=0,lw=0;
{const set=comp.IAS.setaddr.bind(comp.IAS);comp.IAS.setaddr=(a,v)=>{lw=comp.cycles;return set(a,v);};}
while(comp.Running&&comp.cycles<3e9){comp.step();if((++n&1023)===0){if(keys.length&&comp.FLEXOWRITER.inbuffer.length<2)comp.FLEXOWRITER.keypress(keys.shift());if(!keys.length&&!comp.FLEXOWRITER.inbuffer.length&&comp.cycles-lw>2e6)break;}}
console.log=log;
const total=lw;log(OUT.slice(-300));console.log('move(s):',(total/1e6).toFixed(2),'s simulated, drum transfers',drum,'=',(drum*0.018).toFixed(2),'s');
// merge by routine prefix: map label to nearest "routine" label in a list
console.log('1301 instructions',icount);const top=Object.entries(ic).sort((a,b)=>b[1]-a[1]).slice(0,40);for(const[k,v]of top)console.log(k.padEnd(10),v,(100*v/icount).toFixed(1)+'%');
process.exit(0);
