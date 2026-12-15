(function(root){
'use strict';
function parse(text,sep=',',limit=Infinity){
 let rows=[],cells=[],value='',line=1,start=1,mode=0;
 function cell(){cells.push(value);value='';mode=0;}
 function row(){cell();rows.push({line:start,cells});cells=[];}
 for(let i=0;i<text.length;i++){
  const c=text[i], nl=c==='\r'||c==='\n';
  if(mode===2){
   if(c==='"'){
    if(text[i+1]==='"'){value+='"';i++;}else mode=3;
   }else if(nl){
    if(c==='\r'&&text[i+1]==='\n'){value+='\r\n';i++;}else value+=c;
    line++;
   }else value+=c;
   continue;
  }
  if(c===sep){cell();continue;}
  if(nl){row(); if(rows.length>=limit)return rows; if(c==='\r'&&text[i+1]==='\n')i++; line++;start=line;continue;}
  if(mode===3)throw Error('Line '+line+': unexpected text after a closing quote.');
  if(c==='"'){if(mode!==0)throw Error('Line '+line+': quote inside an unquoted cell.');mode=2;}
  else {value+=c;mode=1;}
 }
 if(mode===2)throw Error('Line '+start+': a quoted field is not closed.');
 if(cells.length||mode||value)row();
 return rows;
}
const defs = [
 ['title','Title','Title'],['handle','URL handle','Handle'],['sku','SKU','Variant SKU'],
 ['image','Product image URL','Image Src'],['price','Price','Variant Price'],
 ['weight','Weight value (grams)','Variant Grams'],['barcode','Barcodes','Variant Barcode'],
 ['inventory','Inventory quantity','Variant Inventory Qty'],
 ...[1,2,3].flatMap(n=>[['n'+n,'Option'+n+' name','Option'+n+' Name'],['v'+n,'Option'+n+' value','Option'+n+' Value']])
];
const lookup=new Map();
for(const [k,a,b] of defs)for(const label of [a,b])lookup.set(label.toLowerCase(),k);
const clean=s=>s.trim().toLowerCase(), key=s=>lookup.get(clean(s));
function serialize(rows){return rows.map(row=>row.map(s=>/[",\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s).join(',')).join('\n')+'\n';}
function analyze(input,kind='new'){
 const issues=[], fixes=[];
 const add=(level,line,column,message,hint)=>issues.push({level,line,column,message,hint});
 const fix=(line,column,message)=>fixes.push({line,column,message});
 const stop=()=>({issues,fixes,output:null,count:0,products:0});
 if(!input.trim()){add('error',1,'File','The file is empty.','Use a Shopify product CSV with a header row.');return stop();}
 const bom=input[0]==='\ufeff', text=bom?input.slice(1):input;
 const candidates=[',',';','\t'].map(sep=>{
   try{const h=parse(text,sep,1)[0]?.cells||[];return {sep,score:h.filter(x=>key(x)).length};}
   catch{return {sep,score:-1};}
 });
 const comma=candidates[0];
 const alt=candidates.slice(1).sort((a,b)=>b.score-a.score)[0];
 const sep=alt.score>=2 && alt.score>comma.score ? alt.sep : ',';
 let records;
 try{records=parse(text,sep);}catch(e){add('error',parseInt(e.message.match(/Line (\d+)/)?.[1]||'1',10),'CSV structure',e.message,'Correct the quoting in the source file and check it again.');return stop();}
 const header=records[0].cells;
 if(bom)fix(1,'Encoding','Remove the UTF-8 byte-order mark.');
 if(sep!==',')fix(1,'Delimiter','Convert '+(sep===';'?'semicolon':'tab')+' separators to commas.');
 const legacy=header.some(x=>['handle','variant sku','image src','variant price'].includes(clean(x)))&&!header.some(x=>clean(x)==='url handle');
 const index=new Map(), labels=new Set();
 header.forEach((raw,i)=>{
  const k=key(raw), t=clean(raw);
  if(!t){add('error',1,'Column '+(i+1),'Blank column name.','Name or remove the empty column in your source file.');return;}
  if(labels.has(t)||(k&&index.has(k))){add('error',1,raw,'Duplicate column for the same field.','Keep the intended column after comparing its values.');}
  labels.add(t);if(!k)return;
  if(!index.has(k))index.set(k,i);
  const [,a,b]=defs.find(d=>d[0]===k);
  const preferred=[a,b].find(x=>x===raw)||(clean(a)!==clean(b)?[a,b].find(x=>clean(x)===t):(legacy?b:a));
  if(preferred && preferred!==raw){fix(1,raw,'Correct header to '+preferred+'.');header[i]=preferred;}
 });
 if(!index.has('title'))add('error',1,'Title','Required Title column is missing.','Add a Title column with the name of each product.');
 if(kind==='update'&&!index.has('handle'))add('error',1,'URL handle','Updates require a URL handle column.','Use URL handle (or the legacy Handle column) from a fresh export.');
 const rows=records.slice(1).filter(({cells})=>cells.some(x=>x!=='')), groups=new Map();
 const get=(cells,k)=>cells[index.get(k)]??'';
 const name=k=>header[index.get(k)]||defs.find(d=>d[0]===k)?.[legacy?2:1]||k;
 let block=0, previous=null, ungrouped=0;
 if(!rows.length)add('error',records[0].line,'Products','There are no product rows.','Add at least one product below the header.');
 for(const {line,cells} of rows){
  if(cells.length!==header.length){add('error',line,'Columns','Row has '+cells.length+' fields; expected '+header.length+'.','Check for an extra separator, missing cell, or unquoted comma.');continue;}
  const h=get(cells,'handle'), title=get(cells,'title').trim();
  const variantData=['sku','price','weight','barcode','inventory'].some(k=>get(cells,k).trim());
  const optionData=[1,2,3].some(n=>get(cells,'v'+n).trim()!==''||get(cells,'n'+n).trim()!=='');
  const imageOnly=!!h&&!!get(cells,'image').trim()&&!title&&!variantData&&!optionData;
  if(!h){
   if(title)ungrouped++;
   if(kind==='update'||!title||[1,2,3].some(n=>get(cells,'v'+n).trim()&&get(cells,'n'+n).trim().toLowerCase()!=='default title')){
    add('error',line,name('handle'),'Product or variant row has no handle.','Enter the intended handle; the tool never invents or changes handles.');
   }
   if(!title&&index.has('title'))add('error',line,'Title','Missing product title.','Add a title, or use the parent handle if this is a continuation row.');
  }else if(!/^[\p{L}\p{N}-]+$/u.test(h)){
   add('error',line,name('handle'),'Handle contains unsupported characters or spaces.','Check the intended product URL before changing it.');
  }
  if(h!==previous){block++;previous=h;}
  let group=h?groups.get(h.toLowerCase()):null;
  if(h&&!group){
   group={block,title:'',seen:new Map(),names:{},lastBlock:block};groups.set(h.toLowerCase(),group);
   if(!title&&index.has('title'))add('error',line,'Title','The first row for this handle has no title.','Put the product title on the first row for this handle.');
  }else if(group){
   if(group.lastBlock!==block)add('warning',line,name('handle'),'Handle reappears in a separate row group.','Verify these rows are for the same product; repeated handles for variants and images are normal.');
   group.lastBlock=block;
  }
  if(group&&title){
   if(group.title&&group.title!==title)add('error',line,name('handle'),'This handle is used with different product titles.','Check which rows belong to each product. Nothing is merged automatically.');
   else if(group.title)add('warning',line,'Title','Product title repeats under the same handle.','Confirm this is a continuation row, not a second product sharing the handle.');
   group.title=group.title||title;
  }
  if(imageOnly)continue;
  if(kind==='update'&&variantData&&(!index.has('n1')||!index.has('v1')))add('error',line,'Option1 name / value','Variant fields are present without both Option1 columns.','Use the option columns and exact values from a fresh Shopify export. Changing options can recreate variants.');
  const tuple=[];
  for(const n of [1,2,3]){
   const label=get(cells,'n'+n).trim(), val=get(cells,'v'+n);
   if(label&&group){
    if(group.names[n]&&group.names[n]!==label)add('error',line,name('n'+n),'Option name differs between rows for this handle.','Review the variant option names in your export.');
    group.names[n] ||= label;
   }
   if(val.trim()&&!(label||group?.names[n]))add('error',line,name('n'+n),'Option value has no option name.','Set the option name on this row or the first row for the product.');
   if(label&&!val.trim())add('error',line,name('v'+n),'Option name has no value.','Enter the intended value. Values are never filled automatically.');
   if(kind==='update'&&variantData&&n===1&&index.has('n1')&&index.has('v1')&&!label&&!group?.names[n]&&!val.trim())add('warning',line,'Option1','Variant fields have empty Option1 data.','Verify the exact option names and values before overwriting products.');
   tuple.push(val);
  }
  if(group&&tuple.some(x=>x.trim())){
   const k=JSON.stringify(tuple);
   if(group.seen.has(k))add('error',line,'Variant options','This option combination already appears on line '+group.seen.get(k)+'.','Give each variant a distinct combination. No rows are deleted automatically.');
   else group.seen.set(k,line);
  }
 }
 if(/\r/.test(text)&&!fixes.length) {
  // Only detect record separators outside quoted fields.
  let q=false, recordCR=false;
  for(const c of text){if(c==='"')q=!q;else if(c==='\r'&&!q){recordCR=true;break;}}
  if(recordCR)fix(1,'Line endings','Normalize record line endings to LF.');
 }
 const output=fixes.length&&!issues.some(x=>x.level==='error')?serialize(records.map(x=>x.cells)):null;
 return {issues,fixes,output,count:rows.length,products:groups.size+ungrouped};
}
const demo='Title ;URL handle;SKU;Option1 name;Option1 value\r\nCanvas Tote;canvas-tote;TOTE-OAT;Color;Oat\r\n;canvas-tote;TOTE-NAV;;Navy\r\n';
const broken='Title,URL handle,SKU,Option1 name,Option1 value\nCanvas Tote,canvas-tote,TOTE-OAT,Color,Oat\n,canvas-tote,TOTE-NAV,,Oat\nWeekend Tote,canvas-tote,TOTE-WKD,Color,Navy\n';
const api={parse,analyze,serialize,demo,broken};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CatalogCSV=api;
})(typeof globalThis!=='undefined'?globalThis:this);
