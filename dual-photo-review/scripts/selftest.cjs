#!/usr/bin/env node
// No user pictures are opened. Test in memory against the packaged teaching records.
'use strict'
const assert = require('node:assert/strict')
const fs=require('node:fs'), path=require('node:path')
const D = require('./recipe.js')
const {sharp,hash}=require('./source.cjs')
const rows=JSON.parse(fs.readFileSync(path.join(__dirname,'..','references','三图评片样例.json'),'utf8')).rows
const lakeSha='31db10d37ad485dccbea118af4d9bfdf13052ad31fd080a4a1e08c887b2e1434'
const photo=r=>({id:r.id,sha:r.id==='0003'?lakeSha:'test'})
for(const r of rows) D.validate(r,photo(r))
const lake=rows.find(r=>r.id==='0003')
const copy=()=>structuredClone(lake)
for(const [edit,re] of [
 [r=>r.frames[0].checks.pop(),/四项/],
 [r=>r.frames[0].cut=[22,14,0,10],/否决/],
 [r=>r.frames[0].cut=[45,0,0,0],/核心/],
 [r=>r.pre.pop(),/六项/],
 [r=>r.looks=r.looks.filter(l=>l.id!=='E'),/大胆/],
 [r=>r.looks[0].layers=structuredClone(r.looks[1].layers),/完全相同/],
 [r=>r.looks[0].layers[0].mask={linear:[0,0,0,0]},/零长/],
 [r=>r.looks[0].layers[0].ev=3,/超限/]
]){
 const r=copy();edit(r);assert.throws(()=>D.validate(r,photo(r)),re)
}
const selected={id:'0003',frame:'C',look:'E',amount:85}
const {frame,look}=D.pick(lake,selected)
assert.deepEqual(D.bounds(1536,1053,frame.cut),{top:95,left:0,width:1536,height:768})
assert.deepEqual(D.bounds(1440,987,frame.cut),{top:89,left:0,width:1440,height:720})
for(const bad of [{id:'0001'},{frame:'B'},{look:'Q'},{amount:126},{amount:-1}])
 assert.throws(()=>D.pick(lake,{...selected,...bad}))
const im=Buffer.alloc(141*95*3)
for(let i=0;i<im.length;i++)im[i]=(i*13+Math.floor(i/79))%256
const run=(layers,amount=100)=>D.grade(Buffer.from(im),141,95,3,layers,amount)
assert.deepEqual(run(look.layers,0),im)
assert.deepEqual(run([],100),im)
assert.deepEqual(run(look.layers,85),run(look.layers,85))
const out=run(look.layers,85)
const browser=new Uint8ClampedArray(im.length/3*4)
for(let i=0,j=0;i<im.length;i+=3,j+=4)browser.set([im[i],im[i+1],im[i+2],255],j)
D.grade(browser,141,95,4,look.layers,85)
for(let i=0,j=0;i<out.length;i+=3,j+=4)assert(out[i]===browser[j]&&out[i+1]===browser[j+1]&&out[i+2]===browser[j+2]&&browser[j+3]===255)
for(const row of rows){
 const hashes=new Set([hash(im)])
 for (const style of row.looks)hashes.add(hash(run(style.layers)))
 assert.equal(hashes.size,row.looks.length+1)
}
const weight=(m,x,y,h=5)=>D.maskAt(m,x,y,.6,h,.4)
assert(weight({hue:[355,12,25]},.5,.5)===1)
assert(weight({hue:[355,12,25]},.5,.5,230)===0)
assert(weight({linear:[0,0,0,1]},.1,.4)===weight({linear:[0,0,0,1]},.9,.4))
assert.equal(weight({rect:[.25,.25,.75,.75],invert:true},.5,.5),0)
assert.deepEqual(run([{area:'exclude all',ev:.7,exclude:[{luma:[0,0,1,1]}]}]),im)
console.log('OK · dual-photo-review '+D.version+' · Node '+process.version+' · sharp '+sharp.versions.sharp+' · '+rows.length+' records, cuts, masks, N/E/T, RGB/RGBA, repeatability')
