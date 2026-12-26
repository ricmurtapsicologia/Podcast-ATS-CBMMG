const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class FakeMedia extends EventTarget{
 constructor(){super();this.paused=true;this.isConnected=false;this.currentTime=0;this.duration=300;this.src="";this.currentSrc="";this.ended=false;}
 setAttribute(){} removeAttribute(k){if(k==="src")this.src="";}
 load(){this.currentSrc=this.src;this.currentTime=0;this.ended=false;}
 pause(){this.paused=true;this.dispatchEvent(new Event("pause"));}
 play(){this.paused=false;this.dispatchEvent(new Event("play"));return Promise.resolve();}
 remove(){this.isConnected=false;}
}
let created=0;const host=()=>({replaceChildren(m){m.isConnected=true;this.media=m;}});
const context={window:{},document:{createElement:(n)=>{assert.equal(n,"audio");created++;return new FakeMedia()},baseURI:"https://gav.test/"},URL,Date,Number,Object};
vm.createContext(context);vm.runInContext(fs.readFileSync('player-v5.js','utf8'),context);
const states=new Map(),last=[];const storage={get:id=>states.get(id)||{position:0,completed:false},set:(id,p)=>states.set(id,{...storage.get(id),...p}),setLast:(s,id)=>last.push([s,id])};
const player=context.window.GAV_createPlayer(storage),h1=host(),h2=host(),events=[];
storage.set("a1-001",{position:31});
const a=player.mount(h1,"seriesAudio","audio");
player.select({id:"a1-001",seriesId:"1",url:"one.mp3",onUpdate:e=>events.push(e)});
a.dispatchEvent(new Event("loadedmetadata"));assert.equal(a.currentTime,31);
player.speed(1.5);assert.equal(a.playbackRate,1.5);
player.select({id:"a1-001",seriesId:"1",url:"one.mp3",play:true,onUpdate:e=>events.push(e)});
assert(player.seek(15));assert.equal(a.currentTime,46);assert(player.seek(-100));assert.equal(a.currentTime,0);assert(player.seek(900));assert.equal(a.currentTime,299.75);
a.currentTime=51;player.clear();assert.equal(storage.get("a1-001").position,51);
const p=player.mount(h2,"pspSharedAudio","microaula");assert.equal(a,p);assert.equal(created,1);
player.select({id:"psp-01",seriesId:"3",url:"two.mp3",play:true,onUpdate:e=>events.push(e)});
p.dispatchEvent(new Event("loadedmetadata"));assert.equal(p.playbackRate,1.5);
p.currentTime=99;p.ended=true;p.dispatchEvent(new Event("ended"));assert.equal(storage.get("psp-01").completed,true);
assert.equal(storage.get("psp-01").position,0);assert.equal(last.at(-1)[1],"psp-01");
assert.equal(storage.get("a1-001").duration,300);assert(events.includes("seek"));
assert(events.includes("metadata")&&events.includes("play")&&events.includes("ended"));
console.log("PASS: controller único, identidade do elemento em S1/PSP, retomada, troca de trilha, velocidade, duração, limites seek e conclusão e atualização por eventos simulados.");
