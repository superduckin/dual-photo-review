/* sRGB sketch engine shared by offline review and batch output. No model or network. */
(function(root,factory){
  const api=factory()
  if(typeof module!=='undefined' && module.exports) module.exports=api
  else root.Darkroom=api
})(globalThis,()=>{
'use strict'
const version='1.0.0'
const clamp=(a,lo=0,hi=1)=>Math.min(hi,Math.max(lo,a))
function smooth(a,b,v){
  if(a===b) return +(v>=a)
  const t=clamp((v-a)/(b-a))
  return t*t*(3-2*t)
}
const PRE=['叙事贡献','空间纵深','视觉干扰','边界影响','后期可调性','裁切代价']
const POST=['视觉重心迁移','视觉路径完整性','负空间有效性','元素间的结构关系']
const BASE={id:'K',name:'原幅',cut:[0,0,0,0]}
const NONE={id:'O',name:'原色',layers:[]}
const roles={N:'自然',E:'大胆',T:'另一路径'}
function assert(ok,msg){ if(!ok) throw new Error(msg) }
function text(x){return typeof x==='string' && !!x.trim() && !/^(TODO|待填|占位|略|null|…+)$/i.test(x.trim())}
function range(v,a,b){return typeof v==='number' && Number.isFinite(v) && v>=a && v<=b}
function vec(v,n,a=0,b=1){return Array.isArray(v)&&v.length===n&&v.every(x=>range(x,a,b))}
function only(obj,keys){
  assert(obj && typeof obj==='object' && !Array.isArray(obj),'需要对象')
  for(const k of Object.keys(obj)) assert(keys.includes(k),'不支持的字段 '+k)
}
function checkMask(m){
  only(m,['ellipse','linear','rect','feather','luma','hue','chroma','invert'])
  const shapes=['ellipse','rect','linear'].filter(k=>m[k])
  assert(shapes.length<=1,'每个蒙版只用一种几何形状')
  if(m.ellipse) assert(vec(m.ellipse,4, -1,2)&&m.ellipse[2]>0&&m.ellipse[3]>0,'椭圆范围无效')
  if(m.rect) assert(vec(m.rect,4)&&m.rect[0]<m.rect[2]&&m.rect[1]<m.rect[3],'矩形使用左上、右下坐标')
  if(m.linear) assert(vec(m.linear,4,-1,2)&&(m.linear[0]!==m.linear[2]||m.linear[1]!==m.linear[3]),'渐变不能零长')
  if(m.feather!==undefined) assert(range(m.feather,0,1),'羽化超限')
  if(m.invert!==undefined) assert(typeof m.invert==='boolean','invert 需要布尔值')
  for (const k of ['chroma','luma']) if(m[k]) assert(vec(m[k],4)&&m[k].every((n,i)=>!i||n>=m[k][i-1]),k+' 需要四个递增值')
  if(m.hue)assert(vec(m.hue,3,0,360)&&m.hue[1]<=m.hue[2]&&m.hue[2]<=180,'色相使用中心角、内半宽、外半宽')
}
const limits={ev:[-2,2],contrast:[-1,1],sat:[-1,1],warm:[-1,1],tint:[-1,1],shadows:[-1,1],lights:[-1,1],fade:[0,.4],rotate:[-60,60]}
function checkLayer(l){
  only(l,['area','mask','exclude',...Object.keys(limits)])
  assert(text(l.area),'图层缺少作用区域')
  if(l.mask)checkMask(l.mask)
  if(l.exclude!==undefined){
    assert(Array.isArray(l.exclude)&&l.exclude.length<=12,'排除选区必须是数组，至多 12 项')
    l.exclude.forEach(m=>{checkMask(m);assert(Object.keys(m).length,'排除区不能为空')})
  }
  let changed=false
  for(const [key,[a,b]] of Object.entries(limits)) if(l[key]!==undefined){
    assert(range(l[key],a,b),key+' 超限 '+a+' 至 '+b)
    if(l[key]!==0)changed=true
  }
  assert(changed,'图层没有实际调整')
}
function bounds(w,h,cut){
  const [l,t,r,b]=cut.map((c,i)=>Math.round((i%2?h:w)*c/100))
  return {left:l,top:t,width:w-l-r,height:h-t-b}
}
function validate(row,photo){
  const check=(obj,keys)=>{for(const k of keys)assert(text(obj?.[k]),'请填写 '+k)}
  check(row,['title','intent','protect'])
  assert(row.id===photo.id,'编号与清单不同')
  check(row.composition,['strength','risk','advice'])
  check(row.landscape,['evidence','order','stop'])
  for(const [arr,max,label] of [[row.composition.pages,30,'笔记页'],[row.landscape.steps,9,'流程号']]){
    assert(Array.isArray(arr)&&arr.length>0&&arr.every(v=>Number.isInteger(v)&&range(v,1,max)),label+'缺失或越界')
  }
  assert(Array.isArray(row.pre)&&row.pre.length===6&&row.pre.every(text),'需要六项裁前判断')
  assert(Array.isArray(row.frames),'无裁切建议请用 frames: []')
  const ids=new Set(['K']),cuts=new Set(['0,0,0,0'])
  if(row.anchor!==undefined)assert(vec(row.anchor,2),'主体中心用 0 至 1 坐标')
  for(const f of row.frames){
    check(f,['id','name','gain','cost'])
    assert(/^[A-Z][A-Z0-9]{0,7}$/.test(f.id)&&!ids.has(f.id),'画幅代码重复或无效')
    ids.add(f.id)
    assert(vec(f.cut,4,0,95)&&f.cut[0]+f.cut[2]<96&&f.cut[1]+f.cut[3]<96&&!cuts.has(f.cut.join(',')),'重复或无效裁边')
    cuts.add(f.cut.join(','))
    assert(Array.isArray(f.checks)&&f.checks.length===4&&f.checks.every(text),'裁后四项缺一不可')
    assert(new Set(f.checks).size===4,'裁后四项请分别说明')
    const [l,t,r,b]=f.cut
    if(row.anchor) assert(row.anchor[0]*100>l&&row.anchor[0]*100<100-r&&row.anchor[1]*100>t&&row.anchor[1]*100<100-b,'试框会裁掉指定的核心落点')
    if(photo.sha==='31db10d37ad485dccbea118af4d9bfdf13052ad31fd080a4a1e08c887b2e1434'){
      assert(![22,14,0,10].every((v,i)=>Math.abs(f.cut[i]-v)<.5),'用户否决了赛里木湖 B 试框，保留它作反例')
    }
  }
  assert(Array.isArray(row.looks)&&row.looks.length>=2,'至少提供自然和大胆两种独立选择')
  const styles=new Set(['O']),seen=new Set(),names=new Set()
  for(const s of row.looks){
    check(s,['id','name','goal','cost','stop'])
    assert(/^[A-Z][A-Z0-9]{0,7}$/.test(s.id)&&!styles.has(s.id)&&!names.has(s.name),'路线名称或代码重复')
    styles.add(s.id);names.add(s.name)
    assert(Array.isArray(s.layers)&&s.layers.length>0&&s.layers.length<=16,'每条路线需 1 至 16 个图层')
    s.layers.forEach(checkLayer)
    const sig=JSON.stringify(s.layers.map(({area,...rest})=>rest),(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(i=>[i,v[i]])):v)
    assert(!seen.has(sig),'路线参数完全相同');seen.add(sig)
  }
  assert(styles.has('N')&&styles.has('E'),'须保留 N 自然版与 E 大胆版')
  return row
}
function pick(row,q){
  assert(q && q.id===row.id,'选择与记录编号不符')
  const frame=[BASE,...row.frames].find(f=>f.id===q.frame)
  const look=[NONE,...row.looks].find(s=>s.id===q.look)
  assert(frame&&look&&range(q.amount,0,125)&&Number.isInteger(q.amount),'画幅、风格或强度无效')
  assert(q.note===undefined||typeof q.note==='string'&&q.note.length<=2000,'备注过长')
  return {frame,look,amount:q.amount}
}
const band=(s,v)=>smooth(s[0],s[1],v)*(s[2]===s[3]&&v===s[3]?1:1-smooth(s[2],s[3],v))
function maskAt(m,x,y,Y,h,S){
  if(!m)return 1
  let w=1
  if(m.ellipse){
    const [cx,cy,rx,ry]=m.ellipse,d=Math.sqrt(((x-cx)/rx)**2+((y-cy)/ry)**2)
    w=1-smooth(1-(m.feather??.5),1,d)
  }else if(m.rect){
    const [l,t,r,b]=m.rect
    w=smooth(0,(m.feather??.2)*.5,Math.min((x-l)/(r-l),(r-x)/(r-l),(y-t)/(b-t),(b-y)/(b-t)))
  }else if(m.linear){
    const [x0,y0,x1,y1]=m.linear,u=x1-x0,v=y1-y0
    w=smooth(0,1,((x-x0)*u+(y-y0)*v)/(u*u+v*v))
  }
  if(m.luma) w*=band(m.luma,Y)
  if(m.chroma)w*=band(m.chroma,S)
  if(m.hue){
    const [center,lo,hi]=m.hue,d=Math.abs(h-center)
    w*=(1-smooth(lo,hi,Math.min(d,360-d)))*smooth(.012,.09,S)
  }
  return m.invert?1-w:w
}
// Adjusted sRGB display values. All weights use the same unmodified source pixel.
function grade(bytes,width,height,channels,layers,percent){
  if(!percent||!layers.length)return bytes
  const stack=layers.map(l=>({...l,gain:Math.pow(2,l.ev||0)-1,cos:Math.cos((l.rotate||0)*Math.PI/180),sin:Math.sin((l.rotate||0)*Math.PI/180)}))
  for(let y=0,i=0;y<height;y++) for(let x=0;x<width;x++,i+=channels){
    const R=bytes[i]/255,G=bytes[i+1]/255,B=bytes[i+2]/255,Y=.2126*R+.7152*G+.0722*B
    const hi=Math.max(R,G,B),lo=Math.min(R,G,B),S=hi-lo
    let H=!S?0:60*(R===hi?(G-B)/S:G===hi?(B-R)/S+2:(R-G)/S+4)
    if(H<0)H+=360
    const X=(x+.5)/width,Z=(y+.5)/height
    let r=R,g=G,b=B
    for(const l of stack){
      let a=maskAt(l.mask,X,Z,Y,H,S)
      if(a<.0001)continue
      if(l.exclude) for(const m of l.exclude)a*=1-maskAt(m,X,Z,Y,H,S)
      if(a<.0001)continue
      const v=.2126*r+.7152*g+.0722*b
      const mid=4*v*(1-v)
      const lift=(l.shadows||0)*(1-v)+(l.lights||0)*v
      const tone=clamp(v+mid*(.25*l.gain+.32*lift+(l.contrast||0)*(v-.5))+(l.fade||0)*(1-v)**3)
      const c=(1+(l.sat||0))*(1+.12*(l.contrast||0)),dr=r-v,db=b-v
      const u=c*(dr*l.cos-db*l.sin),w=c*(db*l.cos+dr*l.sin)
      const warm=.115*mid*(l.warm||0),mag=.08*mid*(l.tint||0)
      let cr=u+warm+.55*mag,cg=-(u*.2126+w*.0722)/.7152+.12*warm-mag,cb=w-warm+.55*mag
      // Reduce chroma at the gamut edge instead of clipping channels separately.
      const f=Math.min(1,tone/Math.max(1e-9,-cr,-cg,-cb),(1-tone)/Math.max(1e-9,cr,cg,cb))
      r+=a*(tone+cr*f-r);g+=a*(tone+cg*f-g);b+=a*(tone+cb*f-b)
    }
    const t=percent/100
    bytes[i]=Math.round(255*clamp(R+t*(r-R)))
    bytes[i+1]=Math.round(255*clamp(G+t*(g-G)))
    bytes[i+2]=Math.round(255*clamp(B+t*(b-B)))
  }
  return bytes
}
return {version,PRE,POST,BASE,NONE,roles,validate,pick,bounds,grade,maskAt}
})
