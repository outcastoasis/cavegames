const fs=require('fs'),vm=require('vm'),assert=require('assert');
const base=require('path').resolve(__dirname,'..')+'/';
let rafId=0, reduced=false;const rafs=new Map();
global.matchMedia=()=>({get matches(){return reduced;},addEventListener(){},removeEventListener(){}});
global.requestAnimationFrame=fn=>{rafs.set(++rafId,fn);return rafId;};
global.cancelAnimationFrame=id=>rafs.delete(id);
class Part{
 constructor(){this.attrs={};this.bubbles=[];}
 setAttribute(k,v){this.attrs[k]=String(v);}
 querySelectorAll(){return this.bubbles;}
}
class FakeRoot{
 set innerHTML(value){this.markup=value;this.parts={};for(const m of value.matchAll(/data-part="([^"]+)"/g)){const p=new Part();p.dataset={part:m[1]};this.parts[m[1]]=p;}this.parts.bubbles.bubbles=[new Part(),new Part(),new Part()];}
 querySelectorAll(){return Object.values(this.parts);}
}
class El extends EventTarget{
 constructor(){super();this.attrs={};this.style={};this.scrollTop=0;this.textContent='';this.isConnected=true;}
 attachShadow(){this.shadowRoot=new FakeRoot();return this.shadowRoot;}
 setAttribute(k,v){this.attrs[k]=String(v);}
 getAttribute(k){return this.attrs[k]??null;}
 removeAttribute(k){delete this.attrs[k];}
 closest(){return null;}
 hasPointerCapture(){return false;}
}
global.HTMLElement=El;let Loader;
global.customElements={get(){return null;},define(n,c){Loader=c;}};
global.window=global;
vm.runInThisContext(fs.readFileSync(base+'cavegames-loader.js','utf8'));
vm.runInThisContext(fs.readFileSync(base+'pull-to-refresh.js','utf8'));
const loader=new Loader();loader.connectedCallback();
const attrs=()=>JSON.stringify(Object.fromEntries(Object.entries(loader.parts).map(([k,v])=>[k,v.attrs])));
loader.setProgress(.64);const first=attrs();loader.speed=3;loader.setProgress(.12);loader.setProgress(.64);assert.equal(attrs(),first,'distance-based reversible pose');
loader.setProgress(3);assert.equal(loader.progress,1);loader.setProgress(-2);assert.equal(loader.progress,0);
loader.setProgress(1);const full=attrs();loader.setLoading();assert.equal(loader.parts.board.attrs.transform,'translate(0 0) rotate(0 414 244)');
loader.seekLoading(400);const at400=attrs();loader.seekLoading(2000); // rotation differs by 360, same visible pose
loader.speed=.5;loader.seekLoading(400);assert.equal(attrs(),at400,'seek samples time, not speed');
reduced=true;loader.setLoading(false);loader.setLoading(true);assert.equal(loader.parts.board.attrs.transform,'');assert.equal(rafs.size,0);reduced=false;
loader.setProgress(1);assert.equal(attrs(),full);
let checks=5;
const tick=()=>new Promise(r=>setTimeout(r,0));
function setup(fn=async()=>{}){
 const scroller=new El(),content=new El(),header=new El(),status=new El(),l=new Loader();l.connectedCallback();
 const states=[];const cleanup=attachCavePullToRefresh({scroller,content,header,loader:l,status,onRefresh:fn,settleMs:0,onState:(s,p)=>states.push([s,p])});
 return {scroller,content,header,status,l,states,cleanup};
}
function touch(c,type,x,y,opts={}){
 const e=new Event(type,{cancelable:opts.cancelable??true});
 e.touches=type==='touchend'||type==='touchcancel'?[]:[{clientX:x,clientY:y}];
 if(opts.multi)e.touches.push({clientX:x+5,clientY:y+5});
 c.scroller.dispatchEvent(e);return e;
}
(async()=>{
 let calls=0,c=setup(async()=>{calls++;});
 touch(c,'touchstart',20,0);touch(c,'touchmove',20,70);assert.equal(c.l.progress,.5);touch(c,'touchend');await tick();assert.equal(calls,0);checks++;c.cleanup();
 c=setup(async()=>{calls++;});touch(c,'touchstart',20,0);touch(c,'touchmove',20,170);touch(c,'touchmove',20,90);touch(c,'touchend');await tick();assert.equal(calls,0);checks++;c.cleanup();
 c=setup(async()=>{calls++;});touch(c,'touchstart',20,0);touch(c,'touchmove',20,170);touch(c,'touchcancel');await tick();assert.equal(calls,0);checks++;c.cleanup();
 c=setup(async()=>{calls++;});c.scroller.scrollTop=30;touch(c,'touchstart',20,0);touch(c,'touchmove',20,170);touch(c,'touchend');assert.equal(calls,0);checks++;c.cleanup();
 c=setup(async()=>{calls++;});touch(c,'touchstart',20,0);touch(c,'touchmove',120,10);touch(c,'touchmove',120,200);touch(c,'touchend');assert.equal(calls,0);checks++;c.cleanup();
 c=setup(async()=>{calls++;});touch(c,'touchstart',20,0);touch(c,'touchmove',20,160,{multi:true});touch(c,'touchend');assert.equal(calls,0);checks++;c.cleanup();
 c=setup(async()=>{calls++;});touch(c,'touchstart',20,0);touch(c,'touchmove',20,160,{cancelable:false});touch(c,'touchend');assert.equal(calls,0);checks++;c.cleanup();
 for(const steps of [[1,5,10,30,60,110,160],[160]]){
  let resolve;calls=0;c=setup(()=>{calls++;return new Promise(r=>resolve=r);});
  touch(c,'touchstart',20,0);for(const y of steps)assert(touch(c,'touchmove',20,y).defaultPrevented);
  touch(c,'touchend');assert.equal(calls,1);assert.equal(c.l.phase,'loading');
  touch(c,'touchstart',20,0);touch(c,'touchmove',20,170);touch(c,'touchend');assert.equal(calls,1);
  resolve();await tick();await tick();assert.equal(c.l.phase,'pull');assert.equal(c.scroller.getAttribute('aria-busy'),'false');checks++;c.cleanup();
 }
 calls=0;let resolve,signal;c=setup(o=>{signal=o.signal;calls++;return new Promise(r=>resolve=r);});const pending=c.cleanup.refresh();c.cleanup();assert(signal.aborted);resolve();await pending;assert.equal(c.content.style.transform,undefined);checks++;
 let errors=0;c=setup(async()=>{throw Error('request failed');});c.scroller.addEventListener('cave-refresh-error',()=>errors++);await c.cleanup.refresh();assert.equal(errors,1);assert.equal(c.l.phase,'pull');checks++;c.cleanup();
 console.log(`${checks} checks passed: reversible pose, time/speed, reduced motion, slow/fast pull, short pull, backtrack, cancel, scrolled area, horizontal gesture, multitouch, noncancelable event, one request, promise completion, cleanup, rejection recovery.`);
})().catch(e=>{console.error(e);process.exitCode=1;});
