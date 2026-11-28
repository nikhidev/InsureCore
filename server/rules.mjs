import { randomUUID } from 'node:crypto';
export class Problem extends Error {
  constructor(status,message){super(message);this.status=status;}
}
export const today=()=>new Date().toISOString().slice(0,10);
export function validDate(value){
  if(!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value) throw new Problem(400,'Choose a valid calendar date.');
  return value;
}
export async function event(tx,actor,resource,action,detail=''){
  await tx.query('INSERT INTO audit (id,actor,resource,event,detail) VALUES ($1,$2,$3,$4,$5)',[randomUUID(),actor,resource,action,detail]);
}
export const has=(account,roles)=>roles.includes(account.role);
export function visibility(user,owner,roles){
  if(user.id!==owner&&!has(user,roles)) throw new Problem(404,'Record not found.');
}
export async function policy(tx,id,lock=false){
  const {rows}=await tx.query(`SELECT p.*,p.start_on::text,p.end_on::text,x.name,x.peril FROM policies p
  JOIN products x ON x.id=p.product WHERE p.id=$1 ${lock?'FOR UPDATE OF p':''}`,[id]);
  if(!rows.length) throw new Problem(404,'Policy not found.');
  return rows[0];
}
export async function claim(tx,id,lock=false){
  const {rows}=await tx.query(`SELECT c.*,c.incident::text,p.owner,p.start_on::text,p.end_on::text,p.deductible,p.ceiling,x.peril AS covered
  FROM claims c JOIN policies p ON p.id=c.policy JOIN products x ON x.id=p.product WHERE c.id=$1 ${lock?'FOR UPDATE OF c':''}`,[id]);
  if(!rows.length) throw new Problem(404,'Claim not found.');
  return rows[0];
}
export function eligible(record,incident,peril){
  if(incident<record.start_on||incident>=record.end_on||incident>today()||peril!==(record.covered||record.peril))
    throw new Problem(422,'The incident falls outside the effective dates or covered cause.');
}
export async function calculate(path,input){
  if(!process.env.PROCESSING_URL){
    if(path==='/premium') return {amount:input.base};
    if(path==='/benefit') return {amount:Math.max(0,Math.min(input.amount,input.ceiling)-input.deductible)};
    return {total:input.items.length,by_state:Object.fromEntries([...new Set(input.items.map(i=>i.state))].map(state=>[state,input.items.filter(i=>i.state===state).length]))};
  }
  try{
    const response=await fetch(new URL(path,process.env.PROCESSING_URL),{method:'POST',headers:{'Content-Type':'application/json','X-Service-Key':process.env.SERVICE_KEY||''},body:JSON.stringify(input),signal:AbortSignal.timeout(2000)});
    if(response.ok) return await response.json();
  }catch{}
  throw new Problem(503,'The calculation service is temporarily unavailable.');
}
