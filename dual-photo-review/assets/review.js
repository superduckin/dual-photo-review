'use strict'
;(()=>{
const D=window.Darkroom
const $=q=>document.querySelector(q),all=q=>[...document.querySelectorAll(q)]
const data=JSON.parse($('#data').textContent),items=data.items
const storageKey='dual.photo.'+data.signature+'.'+data.part
const dialog=$('#dialog'),before=$('#before'),after=$('#after')
const esc=t=>String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const label=(k,v)=>'<p><b>'+esc(k)+'</b>'+esc(v)+'</p>'
const active=(sel,k,v)=>all(sel).forEach(b=>b.classList.toggle('active',b.dataset[k]===v))
const pct=n=>Math.round(n*10)/10+'%'
const cuts=f=>f.id==='K'?'保留原始四边':f.cut.map((v,i)=>v?['左','上','右','下'][i]+'收 '+pct(v):'').filter(Boolean).join('，')
const keyOf=q=>[q.id,q.frame,q.look,q.amount].join('-')
const itemOf=q=>items.find(i=>i.p.id===q.id)
function validateChoices(a){
 if(a.signature!==data.signature||!Array.isArray(a.picks))throw Error('这份选择单与当前图库或点评版本不符')
 const valid=a.picks.filter(q=>itemOf(q))
 if(!valid.length&&a.picks.length)throw Error('本页没有匹配的照片，请切换分册')
 return valid.map(q=>{
   D.pick(itemOf(q).r,q)
   return {id:q.id,frame:q.frame,look:q.look,amount:q.amount,note:q.note||''}
 })
}
let chosen=[],stored=true
try{chosen=validateChoices(JSON.parse(localStorage.getItem(storageKey)||'{"signature":"'+data.signature+'","picks":[]}'))}catch{stored=false}
let index=0,item=items[0],mode='solo',tab='read',q,token=0,loaded=false,st,renderTimer
let rgb=null,cache=null,cacheID=''
const canvas=(w,h)=>{const el=document.createElement('canvas');el.width=w;el.height=h;return el}
const ctx=c=>c.getContext('2d',{willReadFrequently:true})
function toast(msg){
 const el=$('#status');el.hidden=false;el.textContent=msg
 clearTimeout(st);st=setTimeout(()=>el.hidden=true,3200)
}
function notices(){
 const a=[]
 if(data.failed.length||data.skipped.length)a.push('未解码 '+data.failed.length+' 项，其他或跳过 '+data.skipped.length+' 项。详情见“预览范围与保存方式”。')
 if(data.files.length>1)a.push('第 '+(data.part+1)+' / '+data.files.length+' 册。各册分别保存选择，可在图库切换。')
 if(!stored)a.push('浏览器暂存不可用，关闭前请导出选择单。')
 $('#notice').textContent=a.join('　');$('#notice').hidden=!a.length
}
function showTab(k){
 tab=k
 for(const n of ['read','audit','try'])$('#'+n).hidden=n!==k
 active('[data-tab]','tab',k)
}
function update(){
 $('#count').textContent=String(chosen.length)
 all('.thumb').forEach((el,i)=>{el.classList.toggle('saved',chosen.some(x=>x.id===items[i].p.id));el.classList.toggle('active',index===i)})
}
function persist(){
 try{localStorage.setItem(storageKey,JSON.stringify({signature:data.signature,picks:chosen}));stored=true}catch{stored=false}
 update();notices()
}
function display(d){
 const {r,p}=d,c=r.composition,l=r.landscape
 $('#title').textContent=r.title
 $('#file').textContent=p.id+'　/　'+p.name
 $('#meta').textContent=[p.source,p.w+' × '+p.h,p.exif,'预览长边 '+Math.max(...p.size)+' px'].filter(Boolean).join('　·　')
 $('#pos').textContent=(index+1)+' / '+items.length
 $('#prev').disabled=index===0;$('#next').disabled=index===items.length-1
 $('#read').innerHTML='<p class="intent">'+esc(r.intent)+'</p><article><h3>摄影精讲笔记<span class="g">第 '+c.pages.join('、')+' 页</span></h3>'+
 label('优势',c.strength)+label('干扰',c.risk)+label('建议',c.advice)+'</article><article><h3 class="warm">风光后期流程<span class="g">第 '+l.steps.join('、')+' 步</span></h3>'+
 label('证据',l.evidence)+label('顺序',l.order)+label('保护',r.protect)+label('停手',l.stop)+'</article><div class="actions"><button data-action="try" class="primary">比较调色方案</button><button data-action="audit">核对取景</button></div>'
 $('#frames').innerHTML=[D.BASE,...r.frames].map(f=>'<button data-frame="'+f.id+'">'+esc(f.name.startsWith(f.id+' ')?f.name:f.id+' · '+f.name)+'</button>').join('')
 $('#looks').innerHTML=[D.NONE,...r.looks].map(s=>'<button class="look" data-look="'+s.id+'"><strong><em class="'+(s.id==='E'?'hot':'')+'">'+esc(s.id+(D.roles[s.id]?' · '+D.roles[s.id]:''))+'</em>'+esc(s.name)+'</strong>'+(s.goal?'<small>'+esc(s.goal)+'</small>':'')+'</button>').join('')
 let audit='<article><h3>裁前六项判断</h3>'+D.PRE.map((k,i)=>label(k,r.pre[i])).join('')+'</article>'
 if(!r.frames.length)audit+='<article><h3>保留原幅</h3><p>'+esc(c.advice)+'</p></article>'
 for(const f of r.frames){
   let center=''
   if(r.anchor){const [l,t,right,b]=f.cut
     center=label('核心横向位置',pct(100*r.anchor[0])+' → '+pct((100*r.anchor[0]-l)*100/(100-l-right))+' 画宽')}
   audit+='<article><h3>'+esc(f.name)+'<span class="g">'+esc(cuts(f))+'</span></h3>'+label('收益',f.gain)+label('代价',f.cost)+center+
    '<div class="minor warm">裁后四项重点检查</div>'+D.POST.map((k,i)=>label(k,f.checks[i])).join('')+
    '<div class="actions"><button data-test="'+f.id+'">等宽看取景</button><button data-border="'+f.id+'">看边界</button></div></article>'
 }
 $('#audit').innerHTML=audit+'<div class="actions"><button data-action="try" class="primary">选择调色与画幅</button><button data-action="base">回到原幅</button></div>'
}
const params={ev:'曝光',contrast:'反差',sat:'饱和',warm:'冷暖',tint:'色调',shadows:'暗部',lights:'亮部',fade:'抬黑',rotate:'色相旋转'}
function controls(){
 const {frame,look}=D.pick(item.r,q)
 active('[data-frame]','frame',q.frame);active('[data-look]','look',q.look);active('[data-mode]','mode',mode)
 $('#cost').textContent=cuts(frame)+(frame.cost?'。'+frame.gain+' '+frame.cost:'')
 $('#tune').hidden=q.look==='O';$('#swipe').hidden=mode!=='line'
 $('#strength').value=q.amount;$('#value').textContent=q.amount+'%'
 $('#note').value=q.note
 $('#lookNotes').innerHTML=q.look==='O'?'':label('取舍',look.cost)+label('停手',look.stop)+'<details><summary>查看模拟参数与作用区</summary><ul>'+look.layers.map(l=>'<li>'+esc(l.area)+'　'+Object.keys(params).filter(k=>l[k]).map(k=>params[k]+' '+l[k]).join('，')+'</li>').join('')+'</ul><small>本地预览单位，与修图软件滑块不能直接换算。</small></details>'
}
function baseCanvas(im){
 const c=canvas(im.naturalWidth,im.naturalHeight)
 ctx(c).drawImage(im,0,0)
 return c
}
function styled(src,r,choice){
 const {amount,look}=D.pick(r,choice)
 if(!amount||!look.layers.length)return src
 const c=canvas(src.width,src.height),buf=ctx(src).getImageData(0,0,c.width,c.height)
 D.grade(buf.data,c.width,c.height,4,look.layers,amount)
 ctx(c).putImageData(buf,0,0)
 return c
}
function cut(src,frame){
 if(frame.id==='K')return src
 const b=D.bounds(src.width,src.height,frame.cut)
 const c=canvas(b.width,b.height)
 ctx(c).drawImage(src,-b.left,-b.top)
 return c
}
function fill(dest,src){
 dest.width=src.width;dest.height=src.height;ctx(dest).drawImage(src,0,0)
}
function draw(){
 if(!loaded)return
 const {frame,look}=D.pick(item.r,q)
 if(mode==='mask'){
   fill(after,rgb)
   const c=ctx(after),b=D.bounds(after.width,after.height,frame.cut)
   c.beginPath();c.rect(0,0,after.width,after.height);c.rect(b.left,b.top,b.width,b.height)
   c.fillStyle='#071010aa';c.fill('evenodd')
   c.strokeStyle='white';c.lineWidth=3;c.strokeRect(b.left,b.top,b.width,b.height)
   $('#version').textContent=frame.name+' · 原色边界'
 }else{
   const id=[q.id,q.look,q.amount].join('-')
   if(cacheID!==id){cache=styled(rgb,item.r,q);cacheID=id}
   const src=cut(cache,frame)
   fill(after,src)
   if(mode==='line'){
     const c=ctx(after),mid=src.width*Number($('#wipe').value)/100
     c.save();c.beginPath();c.rect(0,0,mid,src.height);c.clip();c.drawImage(cut(rgb,frame),0,0);c.restore()
     c.fillStyle='#fff';c.fillRect(mid-1,0,2,src.height)
   }
   $('#version').textContent=frame.name+' · '+look.name+(q.look==='O'?'':' '+q.amount+'%')
 }
 $('#busy').hidden=true
}
function paint(later=false){
 clearTimeout(renderTimer)
 if(!loaded)return
 if(later){renderTimer=setTimeout(draw,70);return}
 draw()
}
async function choose(i,preset){
 if(i<0||i>=items.length)return
 const my=++token
 loaded=false;cache=null;cacheID='';rgb=null
 clearTimeout(renderTimer)
 index=i;item=items[i];mode='solo'
 q=preset?{...preset}:{id:item.p.id,frame:'K',look:'O',amount:100,note:''}
 if(preset)tab='try'
 $('#busy').hidden=false;$('#busy').textContent='正在载入…'
 $('#wipe').value=50
 $('#stage').dataset.mode=mode
 display(item);showTab(tab);controls();update()
 const strip=$('#tray'),thumb=strip.children[i]
 strip.scrollLeft=thumb.offsetLeft-strip.offsetLeft-strip.clientWidth/2+thumb.clientWidth/2
 const im=new Image();im.src=item.src
 try{await im.decode()}catch{if(my===token)$('#busy').textContent='图片解码失败';return}
 if(my!==token)return
 rgb=baseCanvas(im);fill(before,rgb);loaded=true;draw()
}
function setMode(m){
 mode=m;$('#stage').dataset.mode=m;controls();paint()
}
function open(title,markup,cls=''){
 dialog.className=cls;$('#dTitle').textContent=title;$('#content').innerHTML=markup
 if(!dialog.open)dialog.showModal()
 dialog.scrollTop=0
}
function zoom(){
 if(!loaded)return
 draw()
 open(item.r.title,'<div class="enlarged"></div>','big')
 for(const c of (mode==='pair'?[before,after]:[after])){
   const copy=canvas(c.width,c.height);fill(copy,c);$('.enlarged').appendChild(copy)
 }
}

function gallery(){
 const links=data.files.map((f,i)=>i===data.part?'当前第 '+(i+1)+' 册':'<a href="'+esc(f)+'">第 '+(i+1)+' 册</a>').join('　')
 open('图库 · '+data.album,links+'<div class="catalog">'+items.map((d,i)=>'<button data-open="'+i+'"><img alt="" src="'+d.src+'">'+d.p.id+'　'+esc(d.r.title)+'</button>').join('')+'</div>')
}
function download(blob,name){
 const url=URL.createObjectURL(blob),a=document.createElement('a')
 a.href=url;a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function jpg(c,name){c.toBlob(blob=>{if(blob)download(blob,name);else toast('下载失败，请清出可用空间')},'image/jpeg',.93)}
function saveCurrent(){
 if(!loaded)return
 draw()
 const f=D.pick(item.r,q).frame
 const src=cut(mode==='mask'?styled(rgb,item.r,q):cache,f)
 const limited=canvas(src.width,src.height)
 const k=Math.min(1,1200/Math.max(src.width,src.height))
 limited.width=Math.round(src.width*k);limited.height=Math.round(src.height*k)
 ctx(limited).drawImage(src,0,0,limited.width,limited.height)
 jpg(limited,'preview-'+keyOf(q)+'.jpg')
}
function add(){
 if(!loaded)return
 const found=chosen.findIndex(v=>keyOf(v)===keyOf(q))
 if(found===-1)chosen.push({...q});else chosen[found]={...q}
 persist();toast(found===-1?'已加入选择单，可继续试其他版本':'已更新这一版的备注')
}
function choices(){
 const rows=chosen.map((c,i)=>{
  const item=itemOf(c),{frame,look}=D.pick(item.r,c)
  return '<div class="selection"><span>'+esc(item.p.id+'　'+item.r.title)+'<small>'+esc(frame.name+' / '+look.name+(look.id==='O'?'':' '+c.amount+'%')+'　'+(c.note||''))+'</small></span><button data-load="'+i+'">查看</button><button data-remove="'+i+'">移出</button></div>'
 }).join('')
 open('选择单　·　'+chosen.length+' 版','<p class="g">每张可保留多版。'+(stored?'记录暂存当前浏览器。':'关闭前请先导出。')+'导出 JSON 可以换设备复现，也可交给助手按单拼版。导入会合并同版备注。</p>'+(rows||'<p>先在“选择效果”挑画幅和调色，再点“加入选择单”。</p>')+'<div class="actions"><button data-action="export" class="primary" '+(!chosen.length?'disabled':'')+'>导出选择单</button><button data-action="import">导入选择单</button></div><p id="warning" class="risk"></p>')
}
function exportChoices(){
 const doc={signature:data.signature,part:data.part+1,picks:chosen.map(c=>({...c,name:itemOf(c).p.name}))}
 download(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}),'choices-'+data.signature.slice(0,8)+'-'+(data.part+1)+'.json')
}
$('#import').onchange=async e=>{
 const file=e.target.files[0];e.target.value=''
 if(!file)return
 try{
   if(file.size>10000000)throw Error('选择单过大')
   const incoming=validateChoices(JSON.parse((await file.text()).replace(/^\uFEFF/,'')))
   for(const v of incoming){
     let i=chosen.findIndex(a=>keyOf(a)===keyOf(v))
     if(i<0)chosen.push(v);else chosen[i]=v
   }
   persist();choices()
 }catch(e){if($('#warning'))$('#warning').textContent='未导入。'+e.message}
}
function help(){
 const warnings=data.failed.map(x=>x.name+' · '+x.reason).concat(data.skipped.map(x=>x.join(' · ')))
 open('预览范围与保存方式','<p>所有操作在本机浏览器内完成。打开时只显示预览底图，选定调色后才计算。用于比较裁切、明暗与颜色。实际显影、精细修补、调平、合成和输出锐化须另行处理。</p><p>原幅对照的左边始终是完整底图。同框划分把原色放在左侧，试色放在右侧。裁切边界只显示原色。下载当前预览会保存所选整版，长边最多 1200 像素。调整只保存在手动加入选择单的版本中，翻片会回到原幅原色。</p><p>如果底图标注为 RAW 内嵌 JPEG，看到的是相机预览，不能据此判断 RAW 极限。色调基于 sRGB 缩图，软件与显示器差异会改变观感。</p><p>每册使用独立选择单，导出后可在相同版本重新导入。浏览器存储可能随路径或清理缓存失效。文件内含照片缩图，请留意分享范围。</p>'+(warnings.length?'<h3>未进入本次评审的文件</h3><ul>'+warnings.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul>':''))
}
$('#strength').oninput=e=>{q.amount=Number(e.target.value);$('#value').textContent=q.amount+'%';paint(true)}
$('#wipe').oninput=()=>paint()
$('#note').oninput=e=>q.note=e.target.value
$('#prev').onclick=()=>choose(index-1);$('#next').onclick=()=>choose(index+1)
$('#gallery').onclick=gallery;$('#openChoices').onclick=choices
$('#add').onclick=add;$('#downloadPic').onclick=saveCurrent
$('#zoom').onclick=before.onclick=after.onclick=zoom;$('#close').onclick=()=>dialog.close()
$('#reset').onclick=()=>choose(index);$('#help').onclick=help
document.addEventListener('keydown',e=>{
 if(dialog.open||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return
 if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();choose(index+(e.key==='ArrowRight'?1:-1))}
})
document.addEventListener('click',e=>{
 const b=e.target.closest('button')
 if(!b||b.disabled)return
 const a=b.dataset
 if(a.tab)showTab(a.tab)
 if(a.mode)setMode(a.mode)
 if(a.frame){q.frame=a.frame;setMode(q.frame==='K'?'solo':'pair')}
 if(a.look){q.look=a.look;if(a.look==='O')q.amount=100;setMode(mode==='mask'?'solo':mode)}
 if(a.open!==undefined){dialog.close();choose(+a.open)}
 if(a.jump!==undefined)choose(+a.jump)
 if(a.test||a.border){q.frame=a.test||a.border;q.look='O';q.amount=100;setMode(a.test?'pair':'mask')}
 if(a.action==='base'){q.frame='K';q.look='O';q.amount=100;setMode('solo')}
 if(['audit','try'].includes(a.action))showTab(a.action)
 if(a.action==='export')exportChoices()
 if(a.action==='import')$('#import').click()
 if(a.load!==undefined){const c=chosen[+a.load];dialog.close();choose(items.indexOf(itemOf(c)),c)}
 if(a.remove!==undefined){chosen.splice(+a.remove,1);persist();choices()}
})
document.title='双库评片 · '+data.album
$('#album').textContent=data.album;$('#total').textContent=data.total+' 张'
$('#tray').innerHTML=items.map((d,i)=>'<button class="thumb" data-jump="'+i+'" title="'+esc(d.p.name)+'"><img loading="lazy" src="'+d.src+'" alt="'+esc(d.r.title)+'"><i>'+d.p.id+'</i></button>').join('')
notices();choose(0)
})()
