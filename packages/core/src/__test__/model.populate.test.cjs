const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {AsyncLocalStorage} = require('node:async_hooks');
const ts = require('/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript');
const helper = require('../dist/relationship.js');
const source = fs.readFileSync(require('node:path').join(__dirname,'../src/ambitenModel.ts'),'utf8');
const tree = ts.createSourceFile('ambitenModel.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
const cls = tree.statements.find(ts.isClassDeclaration);
const names = [
 'getRelationshipDefinition','sourceTenantForRelationship','readRelatedUnderTenant',
 'planRelatedReferences','populateOne','populateMany','initMiddleware'
];
const methods = names.map(name => {
  const m=cls.members.find(member=>ts.isMethodDeclaration(member)&&member.name.getText(tree)===name);
  assert.ok(m,`missing ${name} in patched source`);
  return m.getText(tree);
}).join('\n');
const code=ts.transpileModule(`class Harness {
 constructor(options) { Object.assign(this, options); }
 async init() {return;}
 ${methods}
}`,{compilerOptions:{module:ts.ModuleKind.None,target:ts.ScriptTarget.ES2020}}).outputText;
const storage = new AsyncLocalStorage();
const AmbitenContext={get:()=>storage.getStore()??{},hasActiveContext:()=>!!storage.getStore(),run:(ctx,fn)=>storage.run(ctx,fn)};
const Harness=Function('AmbitenContext','assertTenantDocument','authorizeRelationshipLookup','referenceKey','RelationshipAccessError','pubsub',`${code};return Harness`)(AmbitenContext,
 (doc,tenant)=>{if(doc?.tenantId!=null && doc.tenantId!==tenant)throw new Error('wrong source tenant')},
 helper.authorizeRelationshipLookup,helper.referenceKey,helper.RelationshipAccessError,{publish:async()=>{}});
const sourcePolicy={mode:'collection',database:'shared',collections:{tenant1:'orders_1',tenant2:'orders_2'}};
const targetPolicy={mode:'collection',database:'shared',collections:{tenant1:'customers_1',tenant2:'customers_2'}};
const seen=[];
const target={
  _modelKey:'Customer', _collectionName:'customers_1',_tenantIsolation:targetPolicy,
  findOne:async(filter)=>{seen.push({op:'one',ctx:AmbitenContext.get(),filter});return {_id:filter._id,customerName:'Related'}},
  find:async(filter)=>{seen.push({op:'many',ctx:AmbitenContext.get(),filter});return filter._id.$in.map(_id=>({_id,customerName:'Related'}))},
};
function makeSource(scope='cross-tenant',grant=async()=>true){return new Harness({
 _tenantIsolation:sourcePolicy,
 _relationshipAuthorizer:grant,
 _schema:{getRelationships:()=>[{ref:'Customer',localField:'customer',scope}]}
})}
async function underTenant(fn){return AmbitenContext.run({tenantId:'tenant1',dbName:'shared',collectionName:'orders_1',requestId:'r42'},fn)}

test('populateOne resolves authorized remote tenant within isolated nested scope',async()=>{
 seen.length=0;
 const src=makeSource();
 const res=await underTenant(async()=>{
  const value=await src.populateOne({tenantId:'tenant1',customer:helper.createTenantRef('tenant2','id2')},'customer',target);
  assert.equal(AmbitenContext.get().tenantId,'tenant1'); // nested scope restored
  assert.equal(AmbitenContext.get().collectionName,'orders_1');
  return value;
 });
 assert.equal(res.customer.customerName,'Related');
 assert.equal(seen.length,1);
 assert.equal(seen[0].ctx.tenantId,'tenant2');
 assert.equal(seen[0].ctx.dbName,'shared');
 assert.equal(seen[0].ctx.collectionName,'customers_2');
 assert.equal(seen[0].ctx.requestId,'r42');
});
test('populateOne selects target namespace for same tenant, not source collection',async()=>{
 seen.length=0;
 await underTenant(async()=>makeSource('same-tenant').populateOne({tenantId:'tenant1',customer:'id1'},'customer',target));
 assert.equal(seen[0].ctx.collectionName,'customers_1');
});
test('authorizer denial occurs before any related query',async()=>{
 seen.length=0;
 await assert.rejects(underTenant(()=>makeSource('cross-tenant',async()=>false)
  .populateOne({tenantId:'tenant1',customer:helper.createTenantRef('tenant2','id2')},'customer',target)),
  {code:'AMBITEN_RELATIONSHIP_ACCESS'});
 assert.equal(seen.length,0);
});
test('wrong target model alias rejected before any query',async()=>{
 seen.length=0;
 await assert.rejects(underTenant(()=>makeSource().populateOne(
 {tenantId:'tenant1',customer:helper.createTenantRef('tenant2','id2')},'customer',
 {...target,_modelKey:'Payments'})));
 assert.equal(seen.length,0);
});
test('cross-tenant lookup cannot use model without strict isolation',async()=>{
 seen.length=0;
 await assert.rejects(underTenant(()=>makeSource().populateOne(
 {tenantId:'tenant1',customer:helper.createTenantRef('tenant2','id2')},'customer',
 {...target,_tenantIsolation:undefined})));
 assert.equal(seen.length,0);
});
test('populateMany authorizes all before batched queries and preserves reference ordering',async()=>{
 seen.length=0;
 const res=await underTenant(()=>makeSource().populateMany({tenantId:'tenant1',customer:[
   helper.createTenantRef('tenant2','z'), helper.createTenantRef('tenant1','x'), helper.createTenantRef('tenant2','y')
 ]},'customer',target));
 assert.deepEqual(res.customer.map(d=>d._id),['z','x','y']);
 assert.equal(seen.length,2);
 assert.equal(seen.find(x=>x.ctx.tenantId==='tenant2').filter._id.$in.length,2);
 assert.equal(seen.find(x=>x.ctx.tenantId==='tenant1').ctx.collectionName,'customers_1');
});
test('populateMany fails before reads if a late item is unauthorized',async()=>{
 seen.length=0;
 const deny=async(req)=>req.documentId!=='bad';
 await assert.rejects(underTenant(()=>makeSource('cross-tenant',deny).populateMany({tenantId:'tenant1',customer:[
  helper.createTenantRef('tenant2','ok'),helper.createTenantRef('tenant2','bad')
 ]},'customer',target)));
 assert.equal(seen.length,0);
});
test('implicit relationship hooks no longer modify, delete or join collections',()=>{
 const hooks=[];
 const schema={pre:(kind)=>hooks.push(['pre',kind]),post:(kind)=>hooks.push(['post',kind])};
 new Harness({_schema:schema}).initMiddleware();
 assert.deepEqual(hooks,[['post','create'],['post','updateOne'],['post','aggregate']]);
});
