// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { verifyStaticInput } from './verify-static-input.mjs';
const hash = x => createHash('sha256').update(x).digest('hex');
function fixture(t, count = 153) {
 const dir=mkdtempSync(join(tmpdir(),'static-input-')); t.after(()=>rmSync(dir,{recursive:true,force:true})); mkdirSync(join(dir,'output'));
 const index=Buffer.from('{}'), ih=hash(index), pub={publicationId:'p',revisionSha256:'a'.repeat(64),indexSha256:ih,priorCopyBaseCount:0};
 const manifest=Buffer.from(JSON.stringify({publicationId:pub.publicationId,revisionSha256:pub.revisionSha256,indexSha256:ih}));pub.manifestSha256=hash(manifest);
 const platform={viewerSourceCommit:'1'.repeat(40),viewerSourceTree:'2'.repeat(40),lockSha256:'3'.repeat(64),buildId:'4'.repeat(64)};
 const files={};const rows=[];function add(name,bytes){writeFileSync(join(dir,'output',name),bytes);files[name]=hash(bytes);rows.push({path:'output/'+name,bytes:bytes.length,sha256:files[name]});}
 add('static-publication-index.json',index);add('static-export-manifest.json',manifest);for(let i=0;i<count-2;i++)add('file'+i,Buffer.from('test'+i));
 const inv={format:'exhibitos-reference-static-input-v1',publication:{publicationId:pub.publicationId,revisionSha256:pub.revisionSha256,indexSha256:ih,nativeManifestSha256:'5'.repeat(64),manifestSha256:pub.manifestSha256},viewer:{sourceCommit:platform.viewerSourceCommit,sourceTree:platform.viewerSourceTree,lockSha256:platform.lockSha256,buildId:platform.buildId},files:rows};
 function pin(){const b=Buffer.from(JSON.stringify(inv));writeFileSync(join(dir,'integrity.json'),b);return {inputId:hash(b),inventorySha256:hash(b),fileCount:count,nativeManifestSha256:'5'.repeat(64)};}
 return {dir,inv,pin,lock:{files,platform,publication:pub}};
}
test('accepts exact complete static output',t=>{const x=fixture(t);assert.equal(verifyStaticInput(x.dir,x.pin(),x.lock),153)});
test('derived input binds closed predecessor, custody and current output identities',t=>{
 const x=fixture(t); delete x.inv.publication.nativeManifestSha256; x.inv.format='exhibitos-reference-static-input-derived-v2';
 const c={format:'exhibitos-derived-static-custody-v1',predecessorNativeManifestSha256:'5'.repeat(64),predecessorStaticManifestSha256:'6'.repeat(64),predecessorDeploymentReceiptSha256:'7'.repeat(64),sourceCustodySha256:'8'.repeat(64),manifestSha256:x.lock.publication.manifestSha256,indexSha256:x.lock.publication.indexSha256};
 const cb=Buffer.from(JSON.stringify(c)); writeFileSync(join(x.dir,'custody.json'),cb);
 const provenance={predecessorNativeManifestSha256:c.predecessorNativeManifestSha256,predecessorStaticManifestSha256:c.predecessorStaticManifestSha256,predecessorDeploymentReceiptSha256:c.predecessorDeploymentReceiptSha256,sourceCustodySha256:c.sourceCustodySha256,custodyProjectionSha256:hash(cb)};
 x.inv.provenance={...provenance}; const pin=()=>{const b=Buffer.from(JSON.stringify(x.inv));writeFileSync(join(x.dir,'integrity.json'),b);return {inputId:hash(b),inventorySha256:hash(b),fileCount:153,provenance:{...provenance}}};
 let p=pin(); assert.equal(verifyStaticInput(x.dir,p,x.lock),153);
 assert.throws(()=>verifyStaticInput(x.dir,{...p,nativeManifestSha256:'5'.repeat(64)},x.lock));
 assert.throws(()=>verifyStaticInput(x.dir,{...p,provenance:{...p.provenance,predecessorStaticManifestSha256:'9'.repeat(64)}},x.lock));
 writeFileSync(join(x.dir,'custody.json'),JSON.stringify({...c,sourceCustodySha256:'9'.repeat(64)})); assert.throws(()=>verifyStaticInput(x.dir,p,x.lock)); writeFileSync(join(x.dir,'custody.json'),cb);
 const bad=Buffer.from(JSON.stringify({...c,manifestSha256:'9'.repeat(64)})); writeFileSync(join(x.dir,'custody.json'),bad); provenance.custodyProjectionSha256=hash(bad); x.inv.provenance={...provenance}; p=pin(); assert.throws(()=>verifyStaticInput(x.dir,p,x.lock)); writeFileSync(join(x.dir,'custody.json'),cb); provenance.custodyProjectionSha256=hash(cb); x.inv.provenance={...provenance};
 x.inv.publication.nativeManifestSha256='5'.repeat(64); p=pin(); assert.throws(()=>verifyStaticInput(x.dir,p,x.lock)); delete x.inv.publication.nativeManifestSha256;
 p=pin(); writeFileSync(join(x.dir,'output','file0'),'stale'); assert.throws(()=>verifyStaticInput(x.dir,p,x.lock));
});
test('direct input rejects mixed derived pins and mismatched native provenance',t=>{const x=fixture(t),p=x.pin();assert.throws(()=>verifyStaticInput(x.dir,{...p,provenance:{}},x.lock));assert.throws(()=>verifyStaticInput(x.dir,{...p,nativeManifestSha256:'6'.repeat(64)},x.lock));});
test('accepts a previously unlisted count only with the exact pinned output',t=>{
 const x=fixture(t,166),p=x.pin();
 assert.equal(verifyStaticInput(x.dir,p,x.lock),166);
 for(const count of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1,165,167]) assert.throws(()=>verifyStaticInput(x.dir,{...p,fileCount:count},x.lock));
 const h=x.lock.files.file0; delete x.lock.files.file0;
 assert.throws(()=>verifyStaticInput(x.dir,p,x.lock)); x.lock.files.file0=h;
 x.inv.files.pop(); const changed=x.pin(); assert.throws(()=>verifyStaticInput(x.dir,changed,x.lock));
 assert.throws(()=>verifyStaticInput(x.dir,p,x.lock));
});
test('previously unlisted output still rejects missing, extra, or changed files',t=>{
 const x=fixture(t,166),p=x.pin(),file=join(x.dir,'output','file0');
 rmSync(file); assert.throws(()=>verifyStaticInput(x.dir,p,x.lock));
 writeFileSync(file,'test0'); writeFileSync(join(x.dir,'output','extra'),'x'); assert.throws(()=>verifyStaticInput(x.dir,p,x.lock));
 rmSync(join(x.dir,'output','extra')); writeFileSync(file,'alter'); assert.throws(()=>verifyStaticInput(x.dir,p,x.lock));
});
test('145-entry output still requires the pinned bytes',t=>{const x=fixture(t,145),p=x.pin();assert.equal(verifyStaticInput(x.dir,p,x.lock),145);writeFileSync(join(x.dir,'output','file0'),'tampered');assert.throws(()=>verifyStaticInput(x.dir,p,x.lock));});
test('148-entry output requires the exact count and pinned bytes',t=>{const x=fixture(t,148),p=x.pin();assert.equal(verifyStaticInput(x.dir,p,x.lock),148);assert.throws(()=>verifyStaticInput(x.dir,{...p,fileCount:147},x.lock));writeFileSync(join(x.dir,'output','file0'),'tampered');assert.throws(()=>verifyStaticInput(x.dir,p,x.lock));});
test('149-entry output requires the exact count and pinned bytes',t=>{const x=fixture(t,149),p=x.pin();assert.equal(verifyStaticInput(x.dir,p,x.lock),149);assert.throws(()=>verifyStaticInput(x.dir,{...p,fileCount:148},x.lock));writeFileSync(join(x.dir,'output','file0'),'tampered');assert.throws(()=>verifyStaticInput(x.dir,p,x.lock));});
test('150-entry output requires the exact count and pinned bytes',t=>{const x=fixture(t,150),p=x.pin();assert.equal(verifyStaticInput(x.dir,p,x.lock),150);assert.throws(()=>verifyStaticInput(x.dir,{...p,fileCount:149},x.lock));assert.throws(()=>verifyStaticInput(x.dir,{...p,fileCount:151},x.lock));writeFileSync(join(x.dir,'output','file0'),'tampered');assert.throws(()=>verifyStaticInput(x.dir,p,x.lock));});
test('rejects changes, extra files, and links',t=>{const x=fixture(t),p=x.pin();writeFileSync(join(x.dir,'output','file0'),'tampered');assert.throws(()=>verifyStaticInput(x.dir,p,x.lock));writeFileSync(join(x.dir,'output','file0'),'test0');writeFileSync(join(x.dir,'output','extra'),'x');assert.throws(()=>verifyStaticInput(x.dir,p,x.lock));rmSync(join(x.dir,'output','extra'));rmSync(join(x.dir,'output','file0'));symlinkSync('file1',join(x.dir,'output','file0'));assert.throws(()=>verifyStaticInput(x.dir,p,x.lock));});
test('rejects unsafe paths, wrong identity, duplicate and wrong count',t=>{const x=fixture(t);x.inv.files[0].path='output/../escape';assert.throws(()=>verifyStaticInput(x.dir,x.pin(),x.lock));x.inv.files[0].path='output/static-publication-index.json';x.inv.publication.revisionSha256='bad';assert.throws(()=>verifyStaticInput(x.dir,x.pin(),x.lock));x.inv.publication.revisionSha256=x.lock.publication.revisionSha256;x.inv.files[0]=x.inv.files[1];assert.throws(()=>verifyStaticInput(x.dir,x.pin(),x.lock));x.inv.files.pop();assert.throws(()=>verifyStaticInput(x.dir,x.pin(),x.lock));});

test('154-entry output requires exact explicit count',t=>{const x=fixture(t,154),p=x.pin();assert.equal(verifyStaticInput(x.dir,p,x.lock),154);assert.throws(()=>verifyStaticInput(x.dir,{...p,fileCount:153},x.lock));});

test('155-entry output requires exact explicit count',t=>{const x=fixture(t,155),p=x.pin();assert.equal(verifyStaticInput(x.dir,p,x.lock),155);assert.throws(()=>verifyStaticInput(x.dir,{...p,fileCount:154},x.lock));});

test('156-entry output requires exact explicit count',t=>{const x=fixture(t,156),p=x.pin();assert.equal(verifyStaticInput(x.dir,p,x.lock),156);assert.throws(()=>verifyStaticInput(x.dir,{...p,fileCount:155},x.lock));});

test('157-entry output requires exact explicit count',t=>{const x=fixture(t,157),p=x.pin();assert.equal(verifyStaticInput(x.dir,p,x.lock),157);assert.throws(()=>verifyStaticInput(x.dir,{...p,fileCount:156},x.lock));});

test('159-entry output requires exact explicit count',t=>{const x=fixture(t,159),p=x.pin();assert.equal(verifyStaticInput(x.dir,p,x.lock),159);assert.throws(()=>verifyStaticInput(x.dir,{...p,fileCount:157},x.lock));});
