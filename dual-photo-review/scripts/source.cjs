'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const hash=b=>crypto.createHash('sha256').update(b).digest('hex')
function imageLib(){
  const roots=[path.join(__dirname,'node_modules','sharp'),path.resolve(path.dirname(process.execPath),'..','node_modules','sharp'),
    path.join(os.homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','node','node_modules','sharp'),'sharp']
  for(const s of roots)try{return require(s)}catch{}
  throw Error('缺少 sharp。请使用 Codex 自带的 node，或在技能目录为 Node 20.9+ 安装 sharp@0.35.5。')
}
const sharp=imageLib()
sharp.cache({memory:90,items:20,files:0})
const rawTypes=new Set('arw cr2 cr3 dng nef nrw raf rw2 orf pef srw raw srf sr2'.split(' '))
const rasterTypes=new Set('jpg jpeg jpe jfif png webp tif tiff avif heic heif bmp gif jxl psd'.split(' '))
const ext=s=>path.extname(s).slice(1).toLowerCase()
function tiffTags(b){
  // Read only enumerated scalar tags from TIFF IFD0 or an Exif header.
  const start=b?.subarray(0,6).toString('latin1')==='Exif\0\0'?6:0
  if(!b||b.length<start+8)return {}
  const order=b.toString('ascii',start,start+2)
  if(!['II','MM'].includes(order))return {}
  const le=order==='II',u16=i=>le?b.readUInt16LE(start+i):b.readUInt16BE(start+i)
  const u32=i=>le?b.readUInt32LE(start+i):b.readUInt32BE(start+i)
  const ok=(k,len)=>k>=0&&start+k+len<=b.length
  const out={}
  function ifd(k,tags){
    if(!ok(k,2))return
    const n=u16(k)
    if(n>1500||!ok(k+2,12*n))return
    for(let i=0,p=k+2;i<n;i++,p+=12){
      const tag=u16(p),typ=u16(p+2),num=u32(p+4)
      if(!tags.includes(tag)||!num)continue
      const v=u32(p+8)
      if(typ===3&&num===1)out[tag]=u16(p+8)
      if(typ===4&&num===1)out[tag]=v
      if(typ===2&&num<128&&num>4&&ok(v,num))out[tag]=b.toString('utf8',start+v,start+v+num).split('\0')[0].trim()
      if(typ===5&&ok(v,8)&&u32(v+4))out[tag]=u32(v)/u32(v+4)
    }
  }
  ifd(u32(4),[272,274,513,514,34665])
  if(out[34665])ifd(out[34665],[33434,33437,34855,37386])
  return out
}
function exifSummary(tags){
  const f=v=>Math.round(v*100)/100
  return [tags[272],tags[37386]?f(tags[37386])+' mm':'',tags[33437]?'f/'+f(tags[33437]):'',
    tags[33434]?(tags[33434]<.5?'1/'+Math.round(1/tags[33434]):f(tags[33434]))+' s':'',
    tags[34855]?'ISO '+tags[34855]:''].filter(Boolean).join(' · ')
}
const jpeg=Buffer.from([255,216,255])
async function openImage(buf,fn){
  const isRaw=rawTypes.has(ext(fn))
  let input=buf,info,tags,quality='单帧图像'
  if(isRaw){
    tags=tiffTags(buf)
    let winner=0,count=0
    const candidates=new Set()
    if(tags[513]>0)candidates.add(tags[513])
    for(let p=buf.indexOf(jpeg);p>=0&&count<256;p=buf.indexOf(jpeg,p+3),count++)candidates.add(p)
    for(const p of candidates){
      if(p+512>buf.length||!buf.subarray(p,p+3).equals(jpeg))continue
      try{
        const slice=buf.subarray(p,p===tags[513]&&tags[514]?p+tags[514]:undefined)
        const m=await sharp(slice).metadata()
        if(m.format==='jpeg'&&m.width*m.height>winner&&Math.max(m.width,m.height)>=480){
          info=m;winner=m.width*m.height;input=slice
        }
      }catch{}
    }
    if(!winner)throw Error('没有找到可解码的内嵌 JPEG（长边至少 480 px），需另给预览或显影副本')
    quality='RAW 内嵌 JPEG'
  }else{
    info=await sharp(buf).metadata()
    tags=tiffTags(info.exif)
    if(info.pages>1)quality='仅首帧'
  }
  let ori=isRaw?(tags[274]||info.orientation||1):info.orientation||1
  if(ori<1||ori>8)ori=1
  let w=info.width,h=info.height
  if(ori>=5)[w,h]=[h,w]
  const pipeline=()=>{
    let im=sharp(input,{failOn:'error'}).flatten({background:'#eeeae4'}).toColourspace('srgb')
    if(!isRaw || info.orientation===ori)im=im.autoOrient()
    else{
      if(ori===2||ori===7)im=im.flop()
      if(ori===4||ori===5)im=im.flip()
      if(ori===3)im=im.rotate(180)
      if(ori===5||ori===6||ori===7)im=im.rotate(90)
      if(ori===8)im=im.rotate(270)
    }
    return im
  }
  return {pipeline,w,h,quality,ori,exif:exifSummary(tags),isRaw}
}
function stats(data){
  const counts=new Uint32Array(256)
  const px=data.length/3
  let pureWhite=0,pureBlack=0,anyMax=0
  let rgb=[0,0,0]
  for(let i=0;i<data.length;i+=3){
    const r=data[i],g=data[i+1],b=data[i+2]
    counts[Math.round(.2126*r+.7152*g+.0722*b)]++
    if(Math.min(r,g,b)===255)pureWhite++
    if(Math.max(r,g,b)===255)anyMax++
    if(Math.max(r,g,b)===0)pureBlack++
    rgb[0]+=r;rgb[1]+=g;rgb[2]+=b
  }
  const quant=p=>{for(let s=0,i=0;i<256;i++){s+=counts[i];if(s>=p*px)return i}}
  return {p01:quant(.01),p50:quant(.5),p99:quant(.99),rgbMean:rgb.map(i=>Math.round(i/px)),pixels:px,anyMax,pureWhite,pureBlack}
}
function list(dir,deep){
  const files=[],skipped=[]
  function walk(d){
    const sorted=fs.readdirSync(d,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)
    for(const item of sorted){
      const p=path.join(d,item.name),name=path.relative(dir,p).split(path.sep).join('/')
      if(item.isSymbolicLink()){skipped.push([name,'跳过链接']);continue}
      if(item.isDirectory()){
        if(deep&&!['.git','.codex','.agents','node_modules'].includes(item.name)&&!fs.existsSync(path.join(p,'catalog.json.review-marker')))walk(p)
        else skipped.push([name,'未进入子目录'])
      }
      if(!item.isFile())continue
      if(rawTypes.has(ext(name))||rasterTypes.has(ext(name)))files.push(name)
      else skipped.push([name,'其他文件或格式未识别'])
    }
  }
  walk(dir)
  return {files,skipped}
}
function safeSource(root,name){
  const realRoot=fs.realpathSync(root),real=fs.realpathSync(path.resolve(realRoot,name))
  const sub=path.relative(realRoot,real)
  if(path.isAbsolute(sub)||sub==='..'||sub.startsWith('..'+path.sep)||!sub||!fs.statSync(real).isFile())throw Error('源文件超出图库')
  return real
}
const fmt=n=>String(n).padStart(4,'0')
async function montage(cells,cols,cellW,cellH){
  const input=[],p=14,header=32
  const width=cols*(cellW+p)+p,height=Math.ceil(cells.length/cols)*(cellH+header+p)+p
  let svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'">'
  for(const [i,c] of cells.entries()){
    const x=p+(i%cols)*(cellW+p),y=p+Math.floor(i/cols)*(cellH+header+p)
    const {data,info}=await sharp(c.input).resize(cellW,cellH,{fit:'inside',withoutEnlargement:true}).png().toBuffer({resolveWithObject:true})
    const label=c.label.replace(/[^A-Za-z0-9 .()%+:/\-]/g,'')
    svg+='<text x="'+x+'" y="'+(y+22)+'" fill="#f9f4e8" font-size="18" font-family="sans-serif">'+label+'</text>'
    input.push({input:data,left:x+Math.floor((cellW-info.width)/2),top:y+header+Math.floor((cellH-info.height)/2)})
  }
  input.unshift({input:Buffer.from(svg+'</svg>'),left:0,top:0})
  return sharp({create:{width,height,channels:3,background:'#16252a'}}).composite(input).jpeg({quality:91,chromaSubsampling:'4:4:4'}).toBuffer()
}
module.exports={sharp,hash,list,openImage,stats,montage,fmt,safeSource}
