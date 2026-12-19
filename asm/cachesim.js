// cachesim.js - replay Zork's memory accesses (from the reference Z-machine)
// against different page-cache designs, counting drum transfers.
const {ZRef}=require('./zref');
const keys=process.argv[2]||'open mailbox\ntake leaflet\nnorth\neast\nopen window\nenter house\nwest\ntake lamp\n';
const z=new ZRef(require('path').join(__dirname,'..'),{keys});
const acc=[];   // [addr, write]
const ob=z.b.bind(z), ow=z.w.bind(z), osb=z.sb.bind(z), osw=z.sw.bind(z);
z.b=a=>{acc.push([a,0]);return ob(a);}; z.w=a=>{acc.push([a,0]);acc.push([a+1,0]);return ow(a);};
z.sb=(a,v)=>{acc.push([a,1]);return osb(a,v);}; z.sw=(a,v)=>{acc.push([a,1]);acc.push([a+1,1]);return osw(a,v);};
z.fetch=function(){acc.push([this.pc,0]);return this.mem[this.pc++];};
z.fetchw=function(){acc.push([this.pc,0]);acc.push([this.pc+1,0]);const v=(this.mem[this.pc]<<8)|this.mem[this.pc+1];this.pc+=2;return v;};
let r=true;while(r===true&&z.count<1e6)r=z.step();
console.log('instructions',z.count,'accesses',acc.length);
const dynBytes=z.C.dynamicBytes;
function sim(nfr,pageBytes,policy){
  const tags=new Array(nfr).fill(-1),dirty=new Array(nfr).fill(false),use=new Array(nfr).fill(0);let clock=0,reads=0,writes=0;
  for(const[a,w]of acc){const p=Math.floor(a/pageBytes);let f;
    if(policy==='direct'){f=p%nfr;if(tags[f]!==p){if(dirty[f])writes++;reads++;tags[f]=p;dirty[f]=false;}}
    else{f=tags.indexOf(p);if(f<0){f=use.indexOf(Math.min(...use));if(dirty[f])writes++;reads++;tags[f]=p;dirty[f]=false;}use[f]=++clock;}
    if(w&&a<dynBytes)dirty[f]=true;}
  return {reads,writes,total:reads+writes};
}
for(const [n,pb,pol] of [[4,256,'direct'],[4,256,'lru'],[6,128,'lru'],[8,128,'lru'],[5,256,'lru'],[6,256,'lru'],[3,256,'lru'],[10,64,'lru'],[12,64,'lru']])
  {const s=sim(n,pb,pol);console.log(`${n} x ${pb} bytes ${pol}: ${s.reads} reads + ${s.writes} writes = ${s.total} transfers, ${(s.total*18/1000).toFixed(1)} s`);}
for(const n of [7,8,10,12,16]){const s=sim(n,256,'lru');console.log(`${n} x 256 lru: ${s.total} transfers, ${(s.total*18/1000).toFixed(1)} s`);}
const cnt={};for(const[a]of acc){const p=a>>8;cnt[p]=(cnt[p]||0)+1;}
console.log('pages touched',Object.keys(cnt).length);console.log(Object.entries(cnt).sort((a,b)=>b[1]-a[1]).slice(0,15).map(([p,c])=>'0x'+(+p).toString(16)+':'+c).join(' '));
// globals pages
console.log('globals at',z.C.globals.toString(16),'objects',z.C.objectTable.toString(16));
