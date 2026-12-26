const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.textContent="";this.events={};}
 append(e){this.children.push(e);} replaceChildren(){this.children=[];}
 setAttribute(){} addEventListener(name,callback){this.events[name]=callback;}
}
const ctx={window:{},document:{createElement:t=>new Element(t)},Object,Number,Array};
vm.createContext(ctx);vm.runInContext(fs.readFileSync('learning-v5.js','utf8'),ctx);
const api=ctx.window.GAV_LEARNING,root=new Element("root");
api.render(root,"a1-001");assert(root.children.some(x=>x.textContent.includes("pendente")));
ctx.window.GAV_LEARNING_DATA={"a1-001":{status:"PENDING",transcript:["draft secret"]}};
api.render(root,"a1-001");assert(!JSON.stringify(root.children).includes("draft secret"));
ctx.window.GAV_LEARNING_DATA={"a1-001":{status:"APPROVED",reviewedAt:"2026-12-26",sourceRevision:"fixture",transcript:["Synthetic approved test only"],microcheck:{question:"Test question",options:["A","B"],correctIndex:0,explanation:"Synthetic explanation"}}};
api.render(root,"a1-001");assert(root.children.some(x=>x.textContent==="Synthetic approved test only"));
const group=root.children.find(x=>x.tag==="div");assert(group);group.children[0].events.click();
assert(root.children.at(-1).textContent.includes("Resposta correta"));
assert.equal(api.approvedRecord("__proto__",{}),null);
assert.equal(api.approvedRecord("a1-001",{"a1-001":{status:"APPROVED"}}),null);
console.log("PASS: pending content hidden, governed synthetic transcript/microcheck renders as text, correct feedback, gate rejects incomplete approval.");
