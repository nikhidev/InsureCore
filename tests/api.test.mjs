import {after,before,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import request from 'supertest';
import {connect,demoPolicy} from '../server/database.mjs';
import {apiFor} from '../server/api.mjs';
import {today} from '../server/rules.mjs';

let db,api,holder,other,reviewer,finance,admin,underwriter;
const claimData={policy:demoPolicy,incident:today(),peril:'water',description:'A synthetic fixture for indoor water damage.',amount:1200000};
const action=(agent,id,kind,body={})=>agent.post('/claims/'+id+'/actions').send({action:kind,...body});
before(async()=>{
  db=await connect({url:process.env.TEST_DATABASE_URL});
  api=apiFor(db,{demo:true});
  [holder,other,reviewer,finance,admin,underwriter]=['holder','other','claims','finance','admin','underwriter'].map(()=>request.agent(api));
  for(const [agent,account] of [[holder,'holder'],[other,'other'],[reviewer,'claims'],[finance,'finance'],[admin,'admin'],[underwriter,'underwriter']]){
    await agent.post('/auth/login').send({account}).expect(200);
  }
});
after(async()=>{await db?.close();});
test('quote ownership and repeat issue return one policy',async()=>{
  await request(api).get('/policies').expect(401);
  const quote=await holder.post('/quotes').send({product:'device',start:today(),owner:'other'}).expect(201);
  const id=quote.body.data.id;
  await other.get('/quotes').expect(200).expect(r=>assert.equal(r.body.data.length,0));
  await holder.post('/quotes/'+id+'/issue').expect(403);
  const issued=await underwriter.post('/quotes/'+id+'/issue').expect(200);
  await underwriter.post('/quotes/'+id+'/issue').expect(200).expect(r=>assert.deepEqual(r.body.data,issued.body.data));
});
test('eligibility rejects expired, future, uncovered and cross-account incidents',async()=>{
  await holder.post('/claims').send({...claimData,incident:'2000-01-01'}).expect(422);
  await holder.post('/claims').send({...claimData,incident:'2099-01-01'}).expect(422);
  await holder.post('/claims').send({...claimData,peril:'wear'}).expect(422);
  await holder.post('/claims').send({...claimData,incident:'2029-02-30'}).expect(400);
  await other.post('/claims').send(claimData).expect(404);
});
test('evidence gates submission and review or settlement can only succeed once',async()=>{
  const created=await holder.post('/claims').send(claimData).expect(201);
  const id=created.body.data.id;
  await holder.post('/claims').send(claimData).expect(409);
  await action(holder,id,'submit').expect(422);
  const content=Buffer.from('Synthetic incident notes','utf8').toString('base64');
  await holder.post('/claims/'+id+'/evidence').send({name:'record.exe',content}).expect(400);
  const upload=await holder.post('/claims/'+id+'/evidence').send({name:'record.txt',content}).expect(201);
  const path='/claims/'+id+'/evidence/'+upload.body.data.id;
  await other.get(path).expect(404);
  await reviewer.get(path).expect(200).expect(r=>assert.equal(r.body.toString(),'Synthetic incident notes'));
  await action(holder,id,'submit').expect(200);
  await action(reviewer,id,'assign').expect(200);
  const decisions=await Promise.all([action(reviewer,id,'approve',{note:'Verified evidence'}),action(reviewer,id,'approve',{note:'Duplicate approval'})]);
  assert.deepEqual(decisions.map(r=>r.status).sort(),[200,409]);
  const reference=randomUUID();
  const settled=await Promise.all([action(finance,id,'pay',{reference}),action(finance,id,'pay',{reference})]);
  for(const response of settled){assert.equal(response.status,200);assert.equal(response.body.data.amount,700000);}
  await action(finance,id,'pay',{reference:randomUUID()}).expect(409);
  await admin.get('/audit/'+id).expect(200).expect(r=>assert.equal(r.body.data.filter(row=>row.event==='claim.pay').length,1));
  assert.equal((await db.query('SELECT count(*)::int AS n FROM settlements WHERE claim=$1',[id])).rows[0].n,1);
});
test('rejection can be appealed and reassigned',async()=>{
  const incident=new Date(Date.now()-86400000).toISOString().slice(0,10);
  const created=await holder.post('/claims').send({...claimData,incident}).expect(201);
  const id=created.body.data.id;
  await holder.post('/claims/'+id+'/evidence').send({name:'appeal.txt',content:'RGVtbyBldmlkZW5jZQ=='}).expect(201);
  await action(holder,id,'submit').expect(200);
  await action(reviewer,id,'assign').expect(200);
  await action(reviewer,id,'reject',{note:'Insufficient records'}).expect(200);
  await action(holder,id,'appeal',{note:'Supplementary explanation'}).expect(200);
  await action(reviewer,id,'assign').expect(200);
});
test('password mode checks configured credentials and logout revokes the session',async()=>{
  const restricted=apiFor(db,{passwords:{holder:'synthetic-account-only'}});
  const agent=request.agent(restricted);
  await agent.post('/auth/login').send({account:'holder'}).expect(401);
  await agent.post('/auth/login').send({account:'holder',password:'synthetic-account-only'}).expect(200);
  await agent.post('/auth/refresh').expect(200);
  await agent.post('/auth/logout').expect(200);
  await agent.get('/auth/me').expect(401);
});
