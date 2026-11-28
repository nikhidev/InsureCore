import {createHash} from 'node:crypto';
import {Queue,Worker} from 'bullmq';
import {connect} from './database.mjs';

const url=new URL(process.env.REDIS_URL);
const connection={host:url.hostname,port:Number(url.port||6379),maxRetriesPerRequest:null};
const db=await connect({url:process.env.DATABASE_URL});
const queue=new Queue('evidence-checks',{connection});
await db.query(`CREATE TABLE IF NOT EXISTS evidence_checks(
  evidence uuid PRIMARY KEY REFERENCES evidence,idempotent_digest text NOT NULL,checked_at timestamptz NOT NULL DEFAULT now()
)`);
const worker=new Worker('evidence-checks',async job=>{
  const id=job.data.id;
  const record=(await db.query('SELECT content FROM evidence WHERE id=$1',[id])).rows[0];
  if(!record)return;
  const digest=createHash('sha256').update(record.content).digest('hex');
  await db.query('INSERT INTO evidence_checks (evidence,idempotent_digest) VALUES ($1,$2) ON CONFLICT DO NOTHING',[id,digest]);
},{connection});
worker.on('failed',(job,error)=>console.error(JSON.stringify({job:job?.id,error:error.code||error.name})));
worker.on('error',error=>console.error(JSON.stringify({worker:error.code||error.name})));
let scanning=false;
async function enqueue(){
  if(scanning)return;scanning=true;
  try{
    const pending=(await db.query('SELECT e.id FROM evidence e LEFT JOIN evidence_checks c ON c.evidence=e.id WHERE c.evidence IS NULL ORDER BY e.id LIMIT 100')).rows;
    for(const row of pending)await queue.add('checksum',{id:row.id},{jobId:row.id,attempts:5,backoff:{type:'exponential',delay:2000},removeOnComplete:500});
  }catch(error){console.error(JSON.stringify({scanner:error.code||error.name}));}
  finally{scanning=false;}
}
const timer=setInterval(enqueue,5000);
await enqueue();
async function stop(){
  clearInterval(timer);
  await worker.close();
  await queue.close();
  await db.close();
}
process.once('SIGTERM',stop);
process.once('SIGINT',stop);
