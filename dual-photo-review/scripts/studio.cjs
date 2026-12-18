#!/usr/bin/env node
'use strict'
const fs=require('node:fs'),path=require('node:path')
const {sharp,hash,list,openImage,stats,montage,fmt,safeSource}=require('./source.cjs')
const D=require('./recipe.js')
const j=path.join
const [cmd,...args]=process.argv.slice(2)
const read=f=>fs.readFileSync(f,'utf8').replace(/^\uFEFF/,'')
const json=f=>JSON.parse(read(f))
const write=(p,b)=>fs.writeFileSync(p,b,{flag:'wx'})
const save=(p,obj)=>write(p,JSON.stringify(obj,null,2)+'\n')
const log=o=>console.log(JSON.stringify(o))
const ok=(v,msg)=>{if(!v)throw Error(msg)}
const stamp=()=>new Date().toISOString().replace(/[.:]/g,'-')
const filePreview=(root,id)=>j(root,'proofs',id+'.jpg')
function initOut(target,allowEmpty=false){
  if(fs.existsSync(target))ok(allowEmpty&&fs.statSync(target).isDirectory()&&!fs.readdirSync(target).length,'请使用新目录，已有输出保留 '+target)
  else fs.mkdirSync(target,{recursive:true})
}
function checkDir(out,root){
  const d=path.relative(fs.realpathSync(root),path.resolve(out))
  ok(d==='..'||d.startsWith('..'+path.sep)||path.isAbsolute(d),'请将工作目录设在源图库之外')
}
function draft(p){
  return {id:p.id,title:'',intent:'',protect:'',
   composition:{pages:[],strength:'',risk:'',advice:''},landscape:{steps:[],evidence:'',order:'',stop:''},pre:D.PRE.map(()=>''),
   frames:[],looks:['N','E','T'].map(id=>({id,name:'',goal:'',cost:'',stop:'',layers:[]}))}
}
async function scan(src,dest,...opts){
  ok(src&&dest&&opts.every(s=>s==='--deep'),'scan 图库 新工作目录 [--deep]')
  const root=fs.realpathSync(src),work=path.resolve(dest)
  checkDir(work,root)
  const {files,skipped}=list(root,opts.includes('--deep'))
  initOut(work,true)
  write(j(work,'catalog.json.review-marker'),D.version)
  const photos=[],errors=[],proofs=j(work,'proofs'),sheets=j(work,'sheets')
  fs.mkdirSync(proofs);fs.mkdirSync(sheets)
  for(const [i,name] of files.entries()){
    const id=fmt(i+1)
    try{
      const bytes=fs.readFileSync(safeSource(root,name)),sha=hash(bytes)
      const {pipeline,w,h,quality,ori,exif}=await openImage(bytes,name)
      const {data,info}=await pipeline().resize(1440,1440,{fit:'inside',withoutEnlargement:true}).removeAlpha().raw().toBuffer({resolveWithObject:true})
      ok(info.channels===3,'无法转换为 sRGB 三通道')
      const proof=await sharp(data,{raw:info}).jpeg({quality:91,chromaSubsampling:'4:4:4'}).toBuffer()
      write(filePreview(work,id),proof)
      photos.push({id,name,sha,w,h,source:quality,ori,exif,proofSha:hash(proof),size:[info.width,info.height],stats:stats(data)})
    }catch(e){errors.push({id,name,reason:e.message})}
  }
  const key=hash(JSON.stringify(photos.map(x=>[x.id,x.name,x.sha,x.proofSha])))
  const catalog={version:D.version,sharp:sharp.versions.sharp,album:path.basename(root),key,deep:!!opts.length,photos,errors,skipped}
  save(j(work,'catalog.json'),catalog)
  save(j(work,'draft.json'),{key,rows:photos.map(draft)})
  const index=photos.map(x=>[x.id,x.name,x.source,x.w+'x'+x.h,x.exif].join('\t'))
  write(j(work,'index.tsv'),'\uFEFFid\tfile\tsource\tpixels\texif\n'+index.join('\n')+'\n')
  for(let k=0;k<photos.length;k+=6){
    const cells=photos.slice(k,k+6).map(p=>({label:p.id+'   '+p.w+' x '+p.h,input:filePreview(work,p.id)}))
    write(j(sheets,'index-'+fmt(k/6+1)+'.jpg'),await montage(cells,Math.min(3,cells.length),420,355))
  }
  log({work,read:photos.length,failed:errors.length,skipped:skipped.length,sheets:Math.ceil(photos.length/6),firstErrors:errors.slice(0,3)})
  ok(photos.length>0,'没有可读图片。参见 catalog.json 的 errors 与 skipped。')
}
function catalog(root){
  const c=json(j(root,'catalog.json'))
  ok(c.version===D.version&&c.photos.length,'目录版本不兼容或为空')
  const ids=new Set()
  for(const p of c.photos){
    ok(/^\d{4,8}$/.test(p.id)&&!ids.has(p.id),'目录编号异常');ids.add(p.id)
    ok(typeof p.name==='string'&&/^[a-f0-9]{64}$/.test(p.sha),'清单记录无效')
  }
  ok(c.key===hash(JSON.stringify(c.photos.map(x=>[x.id,x.name,x.sha,x.proofSha]))),'图库记录已变动，请重新扫描')
  return c
}
function verifyProof(root,p){
  const bytes=fs.readFileSync(filePreview(root,p.id))
  ok(hash(bytes)===p.proofSha,'初览图变化 '+p.id)
  return bytes
}
async function inspect(root,src,id,...centers){
  const p=catalog(root).photos.find(p=>p.id===id)
  ok(p&&src,'inspect 工作目录 图库 编号 [x,y ...]')
  const bytes=fs.readFileSync(safeSource(src,p.name))
  ok(hash(bytes)===p.sha,'核验失败，源文件内容已变化，请重扫图库')
  const {pipeline,quality}=await openImage(bytes,p.name)
  if(!centers.length)centers.push('.5,.5')
  const details=j(root,'details')
  fs.mkdirSync(details,{recursive:true})
  const {data,info}=await pipeline().removeAlpha().raw().toBuffer({resolveWithObject:true})
  const w=info.width,h=info.height
  ok(w===p.w&&h===p.h&&info.channels===3,'方向或尺寸不一致')
  const result=[]
  for(const center of centers){
    const [x,y,...z]=center.split(',').map(Number)
    ok(!z.length&&x>=0&&x<=1&&y>=0&&y<=1,'位置使用 0 到 1，例 0.6,0.5')
    const width=Math.min(w,512),height=Math.min(h,384)
    const left=Math.round(Math.max(0,Math.min(x*w-width/2,w-width))),top=Math.round(Math.max(0,Math.min(y*h-height/2,h-height)))
    const sub=sharp(data,{raw:info}).extract({left,top,width,height})
    const file=j(details,id+'-'+left+'-'+top+'.png')
    const tile=await sub.clone().png().toBuffer()
    if(!fs.existsSync(file))write(file,tile)
    else ok(hash(fs.readFileSync(file))===hash(tile),'已有不同局部，请检查 '+file)
    result.push({file,left,top,width,height,stats:stats(await sub.raw().toBuffer())})
  }
  log({id,quality,sourceStats:stats(data),details:result})
}
function load(root){
  const cat=catalog(root),report=json(j(root,'review.json'))
  ok(cat.key===report.key,'审阅记录对应另一图库，请检查 key')
  ok(Array.isArray(report.rows)&&report.rows.length===cat.photos.length,'请先评完所有可读照片，可使用 check 检查草稿')
  const map=new Map(report.rows.map(r=>[r.id,r]))
  const items=cat.photos.map(p=>{
    try{
      const r=map.get(p.id)
      ok(r,'缺少点评')
      D.validate(r,p)
      return {p,r}
    }catch(e){throw Error(p.id+' '+p.name+' · '+e.message)}
  })
  const signature=hash(JSON.stringify([D.version,cat.key,items.map(i=>i.r)]))
  return {cat,items,signature}
}
function check(root,f){
  const c=catalog(root),a=json(f||j(root,'review.json'))
  ok(c.key===a.key,'清单与点评 key 不符')
  const issues=[],seen=new Set()
  for(const r of a.rows){
    try{
      const p=c.photos.find(p=>p.id===r.id)
      ok(p&&!seen.has(p.id),'缺失或重复照片编号')
      seen.add(p.id);D.validate(r,p)
    }catch(e){issues.push([r.id,e.message])}
  }
  const missing=c.photos.filter(p=>!seen.has(p.id)).map(p=>p.id)
  log({reviewed:seen.size,issues:issues.slice(0,20),missing:missing.slice(0,20),failedSources:c.errors.length})
  ok(!missing.length&&!issues.length,'请按提示完善记录')
}
function merge(root,...sources){
  const c=catalog(root)
  ok(sources.length,'merge 工作目录 评片片段.json ...')
  const rows=sources.flatMap(s=>{
    const a=json(s)
    ok(Array.isArray(a.rows)&&a.key===c.key,'片段与图库不符 '+s)
    return a.rows
  })
  ok(rows.length===c.photos.length,'片段合计数量不符')
  for(const p of c.photos){
    const row=rows.filter(r=>r.id===p.id)
    ok(row.length===1,p.id+' 缺失或重复'); D.validate(row[0],p)
  }
  const out=j(root,'review.json')
  save(out,{key:c.key,rows});log({out,rows:rows.length})
}
async function cropProof(root,id,...cuts){
  const p=catalog(root).photos.find(p=>p.id===id)
  ok(p&&cuts.length&&cuts.length<=5,'frame 工作目录 编号 左,上,右,下 ...（各边裁去百分比）')
  const proof=verifyProof(root,p),[w,h]=p.size
  const cells=[{input:proof,label:id+'   ORIGINAL'}]
  for(const cut of cuts){
    const v=cut.split(',').map(Number)
    ok(v.length===4&&v.every(n=>n>=0&&n<96)&&v[0]+v[2]<96&&v[1]+v[3]<96,'无效试框')
    const input=await sharp(proof).extract(D.bounds(w,h,v)).png().toBuffer()
    cells.push({input,label:'L T R B    '+v.join(' / ')})
  }
  const dest=j(root,'frames-'+id+'-'+stamp()+'.jpg')
  const cellW=cells.length<=4?620:440
  const maxAspect=Math.max(h/w,...cuts.map(c=>{const b=D.bounds(w,h,c.split(',').map(Number));return b.height/b.width}))
  const width=Math.min(cellW,Math.floor(800/maxAspect))
  write(dest,await montage(cells,cells.length<=4?2:3,width,Math.ceil(width*maxAspect)))
  log({dest})
}

function build(root){
  const {cat,items,signature}=load(root)
  const dir=path.join(__dirname,'..','assets')
  const page=read(j(dir,'review.html')),css=read(j(dir,'review.css')),app=read(j(dir,'review.js')),engine=read(j(__dirname,'recipe.js'))
  const groups=[];let part=[],size=0
  for(const item of items){
    const n=fs.statSync(filePreview(root,item.p.id)).size
    if(part.length&&(size+n>24*1024*1024||part.length>=60)){groups.push(part);part=[];size=0}
    part.push(item);size+=n
  }
  groups.push(part)
  const filenames=groups.map((_,i)=>i?'review-'+fmt(i+1)+'.html':'review.html')
  // Build is idempotent. Never replace an existing different edition.
  const outputs=[]
  for(let i=0;i<groups.length;i++){
    const data={signature,album:cat.album,total:items.length,failed:cat.errors,skipped:cat.skipped,part:i,files:filenames,items:groups[i].map(({p,r})=>({p,r,src:'data:image/jpeg;base64,'+verifyProof(root,p).toString('base64')}))}
    const html=page.replace('/*REVIEW_CSS*/',()=>css).replace('/*ENGINE*/',()=>engine).replace('/*REVIEW_APP*/',()=>app).replace('/*DATA*/',()=>JSON.stringify(data).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026'))
    const file=j(root,filenames[i])
    if(fs.existsSync(file))ok(hash(fs.readFileSync(file))===hash(html),'已有其他版本，请保留旧稿并在另一个工作目录重新构建')
    else write(file,html)
    outputs.push(file)
  }
  log({pages:outputs,covered:items.length,unreadable:cat.errors.length,signature})
}
function makePicks(root,specs){
  const {signature,items}=load(root)
  const picks=specs.map(spec=>{
    const [id,frame,look,pct='100',...extra]=spec.split(':')
    const item=items.find(i=>i.p.id===id)
    ok(item&&!extra.length&&pct!=='','参数应为 0001:K:E:85')
    const q={id,frame,look,amount:Number(pct)}
    D.pick(item.r,q)
    return q
  })
  return {signature,picks}
}
async function render(root,...args){
  const {signature,items}=load(root)
  const selections=args[0]==='--pick'?[makePicks(root,args.slice(1))]:args.map(json)
  const selected=[],keys=new Set()
  for(const doc of selections){
    ok(doc.signature===signature&&Array.isArray(doc.picks),'选择单不属于本次评片版本，已停止')
    for(const q of doc.picks){
      const item=items.find(i=>i.p.id===q.id)
      ok(item,'未知照片编号')
      const {frame,look,amount}=D.pick(item.r,q)
      const key=[item.p.id,frame.id,look.id,amount].join('-')
      if(keys.has(key))continue
      keys.add(key);selected.push({item,frame,look,amount,key,note:q.note||''})
    }
  }
  ok(selected.length,'没有选中方案，不渲染')
  const out=j(root,'selected-'+stamp())
  initOut(out)
  const record=[],sheets=[]
  let cells=[]
  for(const {item:{p,r},frame,look,amount,key,note} of selected){
    const proof=verifyProof(root,p)
    const {data,info}=await sharp(proof).removeAlpha().raw().toBuffer({resolveWithObject:true})
    const bounds=D.bounds(info.width,info.height,frame.cut)
    D.grade(data,info.width,info.height,info.channels,look.layers,amount)
    const result=await sharp(data,{raw:info}).extract(bounds).resize(1200,1200,{fit:'inside',withoutEnlargement:true}).jpeg({quality:91,chromaSubsampling:'4:4:4'}).toBuffer()
    write(j(out,key+'.jpg'),result)
    cells.push({label:p.id+' / ORIGINAL',input:proof},{label:p.id+' / '+frame.id+' / '+look.id+' / '+amount+'%',input:result})
    record.push({id:p.id,frame:frame.id,look:look.id,amount,note,name:p.name,title:r.title,source:p.source,sourceSHA:p.sha,cut:frame.cut,framing:frame.name,style:look.name,recipe:look.layers,proofBounds:bounds,file:key+'.jpg',fileSHA:hash(result)})
    if(cells.length===6||record.length===selected.length){
      const name='compare-'+fmt(sheets.length+1)+'.jpg'
      write(j(out,name),await montage(cells,2,620,440))
      sheets.push(name);cells=[]
    }
  }
  save(j(out,'choices.json'),{signature,picks:record,engine:D.version,codec:sharp.versions.sharp,sheets})
  log({out,count:record.length,sheets})
}
async function verify(root,src){
  const cat=catalog(root)
  const now=list(fs.realpathSync(src),cat.deep)
  const expected=[...cat.photos,...cat.errors].map(p=>p.name)
  const changed=cat.photos.filter(p=>{
    verifyProof(root,p)
    try{return hash(fs.readFileSync(safeSource(src,p.name)))!==p.sha}catch{return true}
  }).map(p=>p.name)
  const added=now.files.filter(f=>!expected.includes(f))
  log({checked:cat.photos.length,changed,added,unreadable:cat.errors.length})
  ok(!changed.length&&!added.length,'图库已变化，禁止沿用旧编号，请新建工作目录重扫')
}
const operations={scan,inspect,check,merge,frame:cropProof,build,render,verify}
async function main(){
  if(!cmd||cmd==='--help'){console.log('dual-photo-review '+D.version+' · sharp '+sharp.versions.sharp+'\nscan <gallery> <new-work> [--deep]\ninspect <work> <gallery> <id> [x,y ...]\nframe <work> <id> <L,T,R,B ...>\ncheck <work> [review.json]\nmerge <work> <part.json ...>\nbuild <work>\nrender <work> <choice.json ...>  |  render <work> --pick 0001:K:E:80 ...\nverify <work> <gallery>');return}
  ok(Object.hasOwn(operations,cmd)&&args.length,'未知命令，请用 --help')
  await operations[cmd](...args)
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
