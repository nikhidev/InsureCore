import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { mkdir,readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export const demoPolicy='54121c6b-5b84-4d82-8a29-37632e4bf182';
export async function connect({url,path}={}) {
  let db;
  if(url){
    const pool=new pg.Pool({connectionString:url});
    db={query:pool.query.bind(pool),close:pool.end.bind(pool),async transaction(work){
      const client=await pool.connect();
      try{await client.query('BEGIN');const result=await work(client);await client.query('COMMIT');return result;}
      catch(error){await client.query('ROLLBACK');throw error;}
      finally{client.release();}
    }};
  }else{
    if(path) await mkdir(dirname(path),{recursive:true});
    db=new PGlite(path);
  }
  const sql=await readFile(new URL('../db/schema.sql',import.meta.url),'utf8');
  await db.transaction(async tx=>{
    await tx.query('SELECT pg_advisory_xact_lock(10013)');
    if(url) await tx.query(sql); else await tx.exec(sql);
    await tx.query("INSERT INTO accounts VALUES ('holder','Maya Rao','holder'),('other','Dev Shah','holder'),('agent','Anika Das','agent'),('underwriter','Arjun Sen','underwriter'),('claims','Riya Mehta','claims'),('finance','Neel Patel','finance'),('admin','Isha Verma','admin') ON CONFLICT DO NOTHING");
    await tx.query("INSERT INTO products VALUES ('home','Home Protect','Accidental indoor water damage to insured property.',480000,500000,50000000,'water'),('travel','Travel Essential','Loss of checked baggage during travel.',125000,200000,10000000,'baggage'),('device','Device Cover','Accidental screen damage to an enrolled device.',240000,100000,8000000,'screen') ON CONFLICT DO NOTHING");
    await tx.query("INSERT INTO policies VALUES ($1,NULL,'holder','home',current_date-30,(current_date+interval '11 months')::date,480000,500000,50000000) ON CONFLICT DO NOTHING",[demoPolicy]);
  });
  return db;
}
