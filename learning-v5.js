(() => {
  "use strict";
  // Dataset deliberately absent until responsible reviewers approve each item.
  // Later governed dataset: {id:{status:"APPROVED",reviewedAt:"YYYY-MM-DD",sourceRevision:"...",transcript:[strings],microcheck:{question,options:[strings],correctIndex,explanation}}}.
  function approvedRecord(id, dataset=window.GAV_LEARNING_DATA) {
    if (!/^(a[12]-\d{3}|psp-\d{2})$/.test(id || "") || !dataset || !Object.prototype.hasOwnProperty.call(dataset,id)) return null;
    const record=dataset[id];
    if(record?.status!=="APPROVED" || !/^\d{4}-\d{2}-\d{2}$/.test(record.reviewedAt||"") || typeof record.sourceRevision!=="string" || !record.sourceRevision.trim())return null;
    return record;
  }
  function add(root,tag,text) {
    const el=document.createElement(tag);el.textContent=text;root.append(el);return el;
  }
  function render(root,id) {
    if(!root)return;
    root.replaceChildren();
    if(!id){add(root,"p","Selecione um episódio para consultar os materiais.");return;}
    const record=approvedRecord(id);
    add(root,"h4","Transcrição");
    if(record && Array.isArray(record.transcript) && record.transcript.length && record.transcript.every(line=>typeof line==="string"&&line.trim())) {
      record.transcript.forEach(line=>add(root,"p",line));
    } else add(root,"p","Transcrição pendente de revisão qualificada e conferência com o áudio. Nenhum texto não homologado será exibido aqui.");
    add(root,"h4","Microchecagem de aprendizagem");
    const quiz=record?.microcheck;
    if(!quiz || typeof quiz.question!=="string" || !Array.isArray(quiz.options) || quiz.options.length<2 || !quiz.options.every(x=>typeof x==="string"&&x.trim()) || !Number.isInteger(quiz.correctIndex) || quiz.correctIndex<0 || quiz.correctIndex>=quiz.options.length || typeof quiz.explanation!=="string") {
      add(root,"p","Questão em preparação. A revisão didática é necessária antes da liberação.");return;
    }
    add(root,"p",quiz.question);
    const group=document.createElement("div");group.setAttribute("role","group");group.setAttribute("aria-label","Respostas");root.append(group);
    const feedback=document.createElement("p");feedback.setAttribute("aria-live","polite");
    quiz.options.forEach((text,index)=>{
      const button=add(group,"button",text);button.type="button";button.className="btn secondary";
      button.addEventListener("click",()=>{feedback.textContent=(index===quiz.correctIndex?"Resposta correta. ":"Revise e tente novamente. ")+quiz.explanation;});
    });
    root.append(feedback);
  }
  window.GAV_LEARNING=Object.freeze({render,approvedRecord});
})();
