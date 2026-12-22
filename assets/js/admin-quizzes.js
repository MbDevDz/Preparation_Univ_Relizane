(function () {
  'use strict';
  var form, statusNode, list, editor, admin = null;
  function el(tag, cls, value) { var n=document.createElement(tag); if(cls)n.className=cls; if(value!=null)n.textContent=value; return n; }
  function api(url, method, body) {
    return fetch(url,{method:method||'GET',credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined})
      .then(async function(r){var d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Erreur serveur');return d;});
  }
  function setStatus(message,error){statusNode.textContent=message||'';statusNode.classList.toggle('is-error',!!error);}
  function siteLanguage(){
    var value='';
    try { value=localStorage.getItem('relizane-language')||''; } catch(e) {}
    value=value||document.documentElement.lang||'fr';
    return ['fr','ar','en'].includes(value)?value:'fr';
  }
  function load(){
    list.replaceChildren(el('p','empty-queue','Chargement…'));
    return api('/api/quizzes').then(function(data){
      list.replaceChildren();
      var items=data.items||[];
      if(!items.length){list.append(el('p','empty-queue','Aucune évaluation. Générez votre premier quiz ou examen.'));return;}
      items.forEach(function(item){
        var card=el('article','quiz-draft-card'+(item.status==='published'?' is-published':'')),
            title=el('h4','',item.title),
            meta=el('p','quiz-draft-meta',[item.module,item.programme,item.semester,item.status==='draft'?'Brouillon':'Publié',item.language].join(' · ')),
            actions=el('div','quiz-draft-actions');
        var edit=el('button','button button-outline quiz-action-button quiz-action-edit','✎ Modifier');edit.type='button';edit.setAttribute('aria-label','Modifier le quiz : '+item.title);edit.addEventListener('click',function(){openEditor(item);});
        actions.append(edit);
        if(item.status==='draft'){
          var publish=el('button','button button-dark','Approuver et publier');publish.type='button';
          publish.addEventListener('click',function(){
            if(!window.confirm('Publier cette évaluation pour les étudiants ?'))return;
            publish.disabled=true;api('/api/quizzes/'+item.id+'?action=publish','POST',{}).then(load).catch(function(e){window.alert(e.message);publish.disabled=false;});
          });
          actions.append(publish);
        }
        var del=el('button','button button-outline quiz-delete-button quiz-action-button','⌫ Supprimer');del.type='button';del.setAttribute('aria-label','Supprimer le quiz : '+item.title);
        del.addEventListener('click',function(){
          var message=item.status==='published'
            ? 'Supprimer définitivement ce quiz publié ? Les tentatives et résultats associés seront également supprimés.'
            : 'Supprimer définitivement ce brouillon ?';
          if(!window.confirm(message))return;
          del.disabled=true;api('/api/quizzes/'+item.id+'?action=delete','POST',{}).then(function(){editor.hidden=true;load();}).catch(function(e){window.alert(e.message);del.disabled=false;});
        });
        actions.append(del);
        card.append(title,meta,actions);list.append(card);
      });
    }).catch(function(e){list.replaceChildren(el('p','empty-queue',e.message));});
  }
  function openEditor(item){
    editor.hidden=false;editor.replaceChildren();
    var heading=el('div','panel-heading');
    heading.append(el('span','step-number','✎'),el('h3','',item.status==='published'?'Modifier une évaluation publiée':'Révision du brouillon'));
    var titleLabel=el('label','','Titre');var title=document.createElement('input');title.value=item.payload.title||item.title;title.maxLength=160;titleLabel.append(title);
    var descLabel=el('label','','Description');var desc=document.createElement('textarea');desc.value=item.payload.description||'';desc.maxLength=500;descLabel.append(desc);
    editor.append(heading,titleLabel,descLabel);
    var note=el('p','quiz-review-note',item.status==='published'
      ? 'Attention : les modifications seront visibles immédiatement pour les prochaines tentatives. Les tentatives en cours empêchent temporairement l’enregistrement.'
      : item.payload.reviewNote||'Vérifiez les questions et les réponses avant publication.');
    editor.append(note);
    (item.payload.questions||[]).forEach(function(q,index){
      var card=el('section','quiz-question-edit');card.append(el('strong','', 'Question '+(index+1)+' · '+q.difficulty));
      var prompt=document.createElement('textarea');prompt.value=q.prompt;prompt.setAttribute('aria-label','Texte de la question '+(index+1));card.append(prompt);
      var opts=el('div','quiz-options-edit');var optionInputs=[];
      q.options.forEach(function(value,i){var label=el('label','',String.fromCharCode(65+i));var input=document.createElement('input');input.value=value;input.maxLength=500;label.append(input);opts.append(label);optionInputs.push(input);});
      card.append(opts);
      var correctLabel=el('label','quiz-correct-select','Bonne réponse');var correct=document.createElement('select');
      ['A','B','C','D'].forEach(function(v,i){var o=el('option','',v);o.value=String(i);correct.append(o);});correct.value=String(q.correctIndex);correctLabel.append(correct);card.append(correctLabel);
      var explanationLabel=el('label','','Explication');var explanation=document.createElement('textarea');explanation.value=q.explanation||'';explanationLabel.append(explanation);card.append(explanationLabel);
      card._read=function(){return {prompt:prompt.value,options:optionInputs.map(function(x){return x.value;}),correctIndex:Number(correct.value),explanation:explanation.value};};
      editor.append(card);
    });
    var actions=el('div','quiz-editor-actions');
    var save=el('button','button button-dark','Enregistrer les modifications');save.type='button';
    save.addEventListener('click',function(){
      var questions=Array.from(editor.querySelectorAll('.quiz-question-edit')).map(function(x){return x._read();});
      save.disabled=true;
      api('/api/quizzes/'+item.id,'PATCH',{title:title.value,description:desc.value,questions:questions})
        .then(function(){setStatus('Modifications enregistrées.',false);return load();})
        .catch(function(e){window.alert(e.message);})
        .finally(function(){save.disabled=false;});
    });
    var close=el('button','button button-outline','Fermer');close.type='button';close.addEventListener('click',function(){editor.hidden=true;});
    actions.append(save,close);editor.append(actions);editor.scrollIntoView({behavior:'smooth',block:'start'});
  }
  function start(){
    form=document.getElementById('quiz-generator-form');if(!form)return;
    statusNode=document.getElementById('quiz-generator-status');list=document.getElementById('quiz-drafts');editor=document.getElementById('quiz-editor');
    var languageSelect=form.elements.language;
    languageSelect.value=siteLanguage();
    window.addEventListener('site-language-change',function(event){
      var next=event.detail&&event.detail.language;
      if(['fr','ar','en'].includes(next))languageSelect.value=next;
    });
    api('/api/session').then(function(data){
      admin=data.admin;
      if(admin&&admin.role==='programme'){
        var select=form.elements.programme;select.value=admin.programme;select.setAttribute('aria-disabled','true');
        select.addEventListener('change',function(){select.value=admin.programme;});
      }
      load();
    }).catch(function(){});
    document.getElementById('quiz-refresh').addEventListener('click',load);
    form.addEventListener('submit',function(e){
      e.preventDefault();var data=Object.fromEntries(new FormData(form).entries());data.count=Number(data.count);
      var button=document.getElementById('quiz-generate');button.disabled=true;button.textContent='Gemini génère…';setStatus('Préparation des ressources et génération des questions…',false);
      api('/api/quizzes/generate','POST',data).then(function(){
        setStatus('Brouillon généré. Ouvrez-le pour vérifier, modifier et publier.',false);load();
      }).catch(function(error){setStatus(error.message,true);}).finally(function(){button.disabled=false;button.textContent='✦ Générer avec Gemini';});
    });
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();