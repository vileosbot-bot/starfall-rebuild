import test from 'node:test';
import assert from 'node:assert/strict';
import { unitVertexIndices, computeOutlineNormals, VERTEX_STRIDE as S } from '../dist/glkit.js';
import { HERO_BUILDERS, buildFieldUnit } from '../dist/models3d.js';

test('indexed draw never welds shader seams: color/material, cloth, outline, pattern and signed zero',()=>{
  const n=120, data=new Float32Array(n*S), cloth=new Float32Array(n), out=new Float32Array(n*3), pat=new Float32Array(n);
  const b=new Uint32Array(data.buffer);
  // Deliberately colliding hash bucket: positions identical, payload disagrees.
  for(let i=0;i<n;i++) {
    const tag=i%9;
    data[i*S+4]=tag===1 ? 1 : 0;
    data[i*S+7]=tag===2 ? 1 : 0; data[i*S+12]=tag===3 ? .75 : 0;
    cloth[i]=tag===4 ? .5 : 0; out[i*3+2]=tag===5 ? -1 : 0; pat[i]=tag===6 ? 2 : 0;
    if(tag===7) b[i*S+6]=0x80000000;
  }
  const idx=unitVertexIndices(data,cloth,out,pat); assert.equal(idx.length,n);
  assert.equal(new Set(idx).size,8);
  for(let i=0;i<n;i++){
    const j=idx[i];
    assert.deepEqual(b.subarray(i*S,(i+1)*S),b.subarray(j*S,(j+1)*S)); assert.equal(cloth[i],cloth[j]);assert.equal(pat[i],pat[j]);
    assert.deepEqual(out.subarray(i*3,i*3+3),out.subarray(j*3,j*3+3));
  }
  for(let i=0;i<n;i++) data[i*S]=i;
  assert.equal(unitVertexIndices(data),null);
  assert.equal(unitVertexIndices(data.subarray(0,3*S)),null);
});

test('every real unit triangle in the original order feeds identical vertex inputs in body/outline/shadow',()=>{
  let verts=0, unique=0, indexedParts=0, parts=0;
  for(const team of ['red','blue']){
    const models=[...Object.values(HERO_BUILDERS).map(build=>build(team)),
      ...['melee','ranged','super','siege'].map(v=>buildFieldUnit('minion',v,team))];
    for(const model of models){
      for(const g of Object.values({...model.groups,...model.extras})){
        if(!g.count)continue;
        const v=g.data(), b=new Uint32Array(v.buffer,v.byteOffset,v.length);
        const normals=model.rig==='humanoid16'?computeOutlineNormals(v):null;
        const pattern=g.patternData(), idx=unitVertexIndices(v,g.clothWeights,normals,pattern);
        verts+=g.count;parts++;
        if(!idx){unique+=g.count;continue}
        assert.equal(idx.length,g.count);indexedParts++;unique+=new Set(idx).size;
        for(let i=0;i<idx.length;i++){
          const j=idx[i];if(i===j)continue;
          for(let k=0;k<S;k++)assert.equal(b[i*S+k],b[j*S+k]);
          if(g.clothWeights) assert.equal(g.clothWeights[i],g.clothWeights[j]);
          if(normals)for(let k=0;k<3;k++)assert.equal(normals[i*3+k],normals[j*3+k]);
          if(pattern)assert.equal(pattern[i],pattern[j]);
        }
      }
    }
  }
  console.log(JSON.stringify({parts,indexedParts,submittedVertices:verts,uniqueReferencedVertices:unique}));
  assert.ok(indexedParts>100);assert.ok(unique < verts*.9);
});
