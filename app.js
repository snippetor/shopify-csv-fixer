'use strict';
const $=id=>document.getElementById(id), engine=window.CatalogCSV;
const file=$('file'), drop=$('drop'), dl=$('download'), status=$('status'), results=$('results');
let active=null, output=null, request=0;
function showNotice(text){status.textContent=text;status.hidden=!text;}
function element(tag,text,css){const e=document.createElement(tag);if(text)e.textContent=text;if(css)e.className=css;return e;}
function list(target,title,items){
 target.replaceChildren();if(!items.length)return;
 const section=element('section','','resultlist');section.append(element('h3',title));
 for(const it of items.slice(0,100)){
  const wrap=element('div','','issue'), heading=element('strong',' · Line '+it.line+' · '+it.column);
  wrap.append(element('span',it.level==='error'?'Error':it.level==='warning'?'Review':'Format fix','tag '+(it.level||'')),heading,element('p',it.message));
  if(it.hint)wrap.append(element('p',it.hint));section.append(wrap);
 }
 if(items.length>100)section.append(element('p','Showing 100 of '+items.length+'.'));
 target.append(section);
}
function update(){
 if(!active)return;
 const r=engine.analyze(active.text,document.querySelector('input[name="mode"]:checked').value);
 const errors=r.issues.filter(i=>i.level==='error').length,warnings=r.issues.length-errors;
 output=r.output;dl.hidden=!output;results.hidden=false;$('filename').textContent=active.name;
 $('summary').replaceChildren();
 for(const [k,v] of [['Product rows',r.count],['Errors',errors],['Review',warnings],['Format fixes',r.fixes.length]]){
   const t=element('div','','tile');t.append(element('b',String(v)),document.createTextNode(k));$('summary').append(t);
 }
 $('decision').textContent=errors?'Resolve the errors in your source file, then check again. No CSV has been changed.':output?(warnings?'Formatting fixes are ready. Review the flagged rows before importing.':'Formatting fixes are ready. Product values are unchanged.'):(warnings?'Review the flagged rows before importing. There are no automatic fixes.':'No issues found by these checks. Keep your original CSV.');
 list($('fixlist'),'Safe formatting changes',r.fixes);list($('issues'),'Rows and columns to review',r.issues);
 showNotice('');status.textContent='Check complete: '+errors+' errors, '+warnings+' items to review, '+r.fixes.length+' formatting changes.';status.hidden=false;status.className='sr';
}
function fail(message){active=null;output=null;results.hidden=true;dl.hidden=true;status.className='notice';showNotice(message);}
async function openFile(f){
 if(!f)return;const token=++request;
 if(!/\.csv$/i.test(f.name)){fail('Choose a .csv file, not an Excel workbook.');return;}
 if(f.size>10*1024*1024){fail('This file exceeds 10 MB. Work with a smaller product CSV, keeping each product and its variants together.');return;}
 status.className='notice';showNotice('Reading your file…');results.hidden=true;
 try{
  const bytes=await f.arrayBuffer();
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  if(token!==request)return;
  active={text,name:f.name};update();
 }catch{if(token===request)fail('Could not read this file as UTF-8. Export it again as CSV UTF-8 and retry.');}
}
$('choose').onclick=()=>file.click();
file.onchange=()=>{openFile(file.files[0]);file.value='';};
for(const ev of ['dragenter','dragover'])drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('over');});
drop.addEventListener('dragleave',e=>{if(!drop.contains(e.relatedTarget))drop.classList.remove('over');});
drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('over');openFile(e.dataTransfer.files[0]);});
for(const [id,text,name] of [['demo',engine.demo,'formatting-sample.csv'],['broken',engine.broken,'variant-errors.csv']]){
 $(id).onclick=()=>{request++;active={text,name};update();results.scrollIntoView({block:'nearest'});};
}
document.querySelectorAll('input[name="mode"]').forEach(e=>e.addEventListener('change',update));
dl.onclick=()=>{
 if(!output||!active)return;
 const url=URL.createObjectURL(new Blob([output],{type:'text/csv;charset=utf-8'})),a=element('a');
 a.href=url;a.download=active.name.replace(/\.csv$/i,'')+'-fixed.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
};
