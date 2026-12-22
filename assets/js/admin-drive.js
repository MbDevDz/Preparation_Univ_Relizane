(function(){
'use strict';
var form=document.getElementById('drive-resource-form');if(!form)return;
var status=document.getElementById('drive-resource-status'),programme=form.elements.programme;
fetch('/api/session',{credentials:'same-origin',cache:'no-store'}).then(r=>r.ok?r.json():null).then(data=>{if(data&&data.admin&&data.admin.role==='programme'){programme.value=data.admin.programme;programme.disabled=true;}}).catch(()=>{});
form.addEventListener('submit',function(event){
 event.preventDefault();var button=form.querySelector('button[type="submit"]'),data=Object.fromEntries(new FormData(form).entries());data.programme=programme.value;
 button.disabled=true;status.textContent='Validation et enregistrement du lien…';
 fetch('/api/resources/drive',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 .then(async r=>{var d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Erreur '+r.status);return d;})
 .then(()=>{status.textContent='Lien Google Drive ajouté. Actualisation…';setTimeout(()=>window.location.reload(),700);})
 .catch(e=>{status.textContent=e.message;})
 .finally(()=>{button.disabled=false;});
});
})();