import {publicAccounts,username} from './public-accounts.mjs';
import express from 'express';
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {z,ZodError} from 'zod';
import {Problem,today,validDate,claim,policy,event,visibility,has,eligible,calculate} from './rules.mjs';

const uuid=z.string().uuid();
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).transform(validDate);
const roles=['agent','underwriter','claims','finance','admin'];
const readers=['claims','admin'];
const hash=value=>createHash('sha256').update(value).digest('hex');
const cookieToken=req=>/(?:^|;\s*)insure_session=([\w-]{43})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
const allow=(user,allowed)=>{if(!has(user,allowed))throw new Problem(403,'This action is unavailable for your role.');};
const safeAccount=z.enum(['holder','other',...roles]);

export function apiFor(db,{demo=false,secure=false,passwords={},registrationEnabled=false}={}){
  const api=express();
  const cookie={httpOnly:true,secure,sameSite:'strict',path:'/',maxAge:28800000};
  const publicUsers=publicAccounts(db,Problem,'holder',registrationEnabled);
  api.disable('x-powered-by');
  api.use((req,res,next)=>{
    req.requestId=randomUUID();
    res.set({'X-Request-Id':req.requestId,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    if(process.env.REQUEST_LOGS==='1')res.on('finish',()=>console.log(JSON.stringify({id:req.requestId,method:req.method,route:req.route?.path,status:res.statusCode})));
    if(!['GET','HEAD'].includes(req.method)&&req.headers.origin){
      try{if(new URL(req.headers.origin).host!==req.headers.host)throw new Error();}
      catch{return next(new Problem(403,'Cross-origin request rejected.'));}
    }
    next();
  });
  api.use(express.json({limit:'750kb'}));
  const reply=(res,data,status=200)=>res.status(status).json({data});
  async function session(req,res,user,rotate=false){
    const token=randomBytes(32).toString('base64url');
    const old=cookieToken(req);
    await db.transaction(async tx=>{
      if(old){
        const result=await tx.query('DELETE FROM sessions WHERE token=$1 RETURNING token',[hash(old)]);
        if(rotate&&!result.rows.length)throw new Problem(401,'Session already rotated.');
      }
      await tx.query("INSERT INTO sessions VALUES ($1,$2,now()+interval '8 hours')",[hash(token),user.id]);
    });
    res.cookie('insure_session',token,cookie);
    reply(res,user);
  }
  api.get('/ready',async(req,res)=>{await db.query('SELECT 1');reply(res,{status:'ready'});});
  api.get('/config',(req,res)=>reply(res,{demo,registrationEnabled}));
  api.post('/auth/register',async(req,res)=>{
    await session(req,res,await publicUsers.create(req.body));
  });
  api.post('/auth/login',async(req,res)=>{
    const {account,password}=z.object({account:username,password:z.string().max(128).optional()}).parse(req.body);
    const seeded=safeAccount.safeParse(account).success;
    if(!demo||!seeded){
      publicUsers.limit('login:'+account,12);
      const expected=seeded&&Object.hasOwn(passwords,account)?passwords[account]:null;
      const verified=seeded
        ?typeof expected==='string'&&expected.length>=16&&timingSafeEqual(Buffer.from(hash(expected)),Buffer.from(hash(password||'')))
        :await publicUsers.verify(account,password);
      if(!verified)throw new Problem(401,'Invalid username or password.');
    }
    const {rows}=await db.query('SELECT * FROM accounts WHERE id=$1',[account]);
    if(!rows.length)throw new Problem(401,'Invalid username or password.');
    await session(req,res,rows[0]);
  });
  api.use(async(req,res,next)=>{
    const token=cookieToken(req);
    if(!token)throw new Problem(401,'Sign in to continue.');
    const {rows}=await db.query('SELECT a.* FROM accounts a JOIN sessions s ON s.account=a.id WHERE s.token=$1 AND s.expires>now()',[hash(token)]);
    if(!rows.length)throw new Problem(401,'Sign in again.');
    req.user=rows[0];next();
  });
  api.get('/auth/me',(req,res)=>reply(res,req.user));
  api.post('/auth/refresh',(req,res)=>session(req,res,req.user,true));
  api.post('/auth/logout',async(req,res)=>{
    await db.query('DELETE FROM sessions WHERE token=$1',[hash(cookieToken(req))]);
    res.clearCookie('insure_session',{httpOnly:true,secure,sameSite:'strict',path:'/'});
    reply(res,{signedOut:true});
  });
  api.get('/products',async(req,res)=>reply(res,(await db.query('SELECT * FROM products ORDER BY name')).rows));
  api.get('/quotes',async(req,res)=>reply(res,(await db.query(`SELECT q.*,q.start_on::text,p.name FROM quotes q JOIN products p ON p.id=q.product
    WHERE q.owner=$1 OR $2 IN ('agent','underwriter','admin') ORDER BY q.start_on DESC LIMIT 100`,[req.user.id,req.user.role])).rows));
  api.post('/quotes',async(req,res)=>{
    allow(req.user,['holder','agent','admin']);
    const input=z.object({product:z.string().max(40),start:day,owner:z.enum(['holder','other']).optional()}).parse(req.body);
    if(input.start<today())throw new Problem(422,'The start date must be today or later.');
    const p=(await db.query('SELECT premium FROM products WHERE id=$1',[input.product])).rows[0];
    if(!p)throw new Problem(404,'Product not found.');
    const owner=req.user.role==='holder'?req.user.id:input.owner||'holder';
    const {amount}=await calculate('/premium',{base:p.premium});
    const id=randomUUID();
    await db.transaction(async tx=>{
      await tx.query("INSERT INTO quotes VALUES ($1,$2,$3,$4,$5,'pending')",[id,owner,input.product,amount,input.start]);
      await event(tx,req.user.id,id,'quote.created');
    });
    reply(res,{id,premium:amount},201);
  });
  api.post('/quotes/:id/issue',async(req,res)=>{
    allow(req.user,['underwriter','admin']);
    const id=uuid.parse(req.params.id);
    const result=await db.transaction(async tx=>{
      const q=(await tx.query('SELECT * FROM quotes WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!q)throw new Problem(404,'Quote not found.');
      if(q.status==='issued')return (await tx.query('SELECT id FROM policies WHERE quote=$1',[id])).rows[0];
      const policyId=randomUUID();
      await tx.query(`INSERT INTO policies SELECT $1,q.id,q.owner,q.product,q.start_on,(q.start_on+interval '1 year')::date,
        q.premium,p.deductible,p.ceiling FROM quotes q JOIN products p ON p.id=q.product WHERE q.id=$2`,[policyId,id]);
      await tx.query("UPDATE quotes SET status='issued' WHERE id=$1",[id]);
      await event(tx,req.user.id,policyId,'policy.issued');
      return {id:policyId};
    });
    reply(res,result);
  });
  api.get('/policies',async(req,res)=>reply(res,(await db.query(`SELECT p.*,p.start_on::text,p.end_on::text,x.name,x.peril,x.description
    FROM policies p JOIN products x ON x.id=p.product WHERE p.owner=$1 OR $2 IN ('agent','underwriter','admin')
    ORDER BY p.start_on DESC LIMIT 100`,[req.user.id,req.user.role])).rows));
  api.post('/policies/:id/changes',async(req,res)=>{
    allow(req.user,['underwriter','admin']);
    const id=uuid.parse(req.params.id);
    const {kind,note}=z.object({kind:z.enum(['endorsement','renewal']),note:z.string().trim().min(4).max(200)}).parse(req.body);
    const result=await db.transaction(async tx=>{
      const p=await policy(tx,id,true);
      if(kind==='renewal'&&p.end_on>today()&&Date.parse(p.end_on)-Date.parse(today())>60*86400000)
        throw new Problem(422,'The renewal window opens 60 days before expiry.');
      if(kind==='renewal'){
        if(p.end_on<today())throw new Problem(422,'Expired coverage requires a new quote.');
        await tx.query("UPDATE policies SET end_on=(end_on+interval '1 year')::date WHERE id=$1",[id]);
      }
      await tx.query('INSERT INTO changes VALUES ($1,$2,$3,$4,$5)',[randomUUID(),id,kind,note,kind==='renewal'?p.end_on:today()]);
      await event(tx,req.user.id,id,`policy.${kind}`,note);
      return {id,kind};
    });
    reply(res,result);
  });
  api.get('/claims',async(req,res)=>reply(res,(await db.query(`SELECT c.id,c.policy,c.incident::text,c.peril,CASE WHEN $2='finance' THEN '' ELSE c.description END AS description,c.amount,c.state,c.assigned,CASE WHEN $2='finance' THEN NULL ELSE c.decision END AS decision,c.benefit,x.name
    FROM claims c JOIN policies p ON p.id=c.policy JOIN products x ON x.id=p.product
    WHERE p.owner=$1 OR $2 IN ('claims','admin') OR ($2='finance' AND c.state IN ('approved','paid'))
    ORDER BY c.created_at DESC LIMIT 100`,[req.user.id,req.user.role])).rows));
  api.post('/claims',async(req,res)=>{
    allow(req.user,['holder']);
    const input=z.object({policy:uuid,incident:day,peril:z.enum(['water','baggage','screen','wear']),description:z.string().trim().min(8).max(500),amount:z.number().int().positive().max(100000000)}).parse(req.body);
    const id=randomUUID();
    await db.transaction(async tx=>{
      const p=await policy(tx,input.policy);
      visibility(req.user,p.owner,[]);
      eligible(p,input.incident,input.peril);
      await tx.query("INSERT INTO claims (id,policy,incident,peril,description,amount,state) VALUES ($1,$2,$3,$4,$5,$6,'draft')",[id,input.policy,input.incident,input.peril,input.description,input.amount]);
      await event(tx,req.user.id,id,'claim.created');
    });
    reply(res,{id,state:'draft'},201);
  });
  api.get('/claims/:id/evidence',async(req,res)=>{
    const record=await claim(db,uuid.parse(req.params.id));visibility(req.user,record.owner,readers);
    reply(res,(await db.query('SELECT id,name,mime FROM evidence WHERE claim=$1 ORDER BY name',[record.id])).rows);
  });
  api.get('/claims/:id/evidence/:file',async(req,res)=>{
    const record=await claim(db,uuid.parse(req.params.id));visibility(req.user,record.owner,readers);
    const file=(await db.query('SELECT * FROM evidence WHERE id=$1 AND claim=$2',[uuid.parse(req.params.file),record.id])).rows[0];
    if(!file)throw new Problem(404,'Evidence not found.');
    res.attachment(file.name).type('application/octet-stream').send(file.content);
  });
  api.post('/claims/:id/evidence',async(req,res)=>{
    const id=uuid.parse(req.params.id);
    const {name,content}=z.object({name:z.string().regex(/^[\w .-]{1,70}\.txt$/),content:z.string().regex(/^[\w+/]+=*$/).max(680000)}).parse(req.body);
    const bytes=Buffer.from(content,'base64');
    if(!bytes.length||bytes.length>500000||bytes.toString('base64')!==content||!bufferIsText(bytes))throw new Problem(400,'Upload a UTF-8 text file up to 500 KB.');
    const file=randomUUID();
    await db.transaction(async tx=>{
      const record=await claim(tx,id,true);visibility(req.user,record.owner,[]);
      if(!['draft','rejected'].includes(record.state))throw new Problem(409,'Evidence cannot be added in this state.');
      await tx.query("INSERT INTO evidence VALUES ($1,$2,$3,'text/plain',$4)",[file,id,name,bytes]);
      await event(tx,req.user.id,id,'evidence.added');
    });
    reply(res,{id:file,name},201);
  });
  api.post('/claims/:id/actions',async(req,res)=>{
    const id=uuid.parse(req.params.id);
    const input=z.object({action:z.enum(['submit','assign','approve','reject','appeal','pay']),note:z.string().trim().max(250).default(''),reference:uuid.optional()}).parse(req.body);
    const result=await db.transaction(async tx=>{
      const record=await claim(tx,id,true);
      const transitions={submit:['draft','submitted'],assign:['submitted','review'],approve:['review','approved'],reject:['review','rejected'],appeal:['rejected','appealed'],pay:['approved','paid']};
      const [from,to]=transitions[input.action];
      let benefit=record.benefit,assigned=record.assigned,decision=record.decision;
      if(['submit','appeal'].includes(input.action))visibility(req.user,record.owner,[]);
      else if(input.action==='pay')allow(req.user,['finance','admin']);
      else allow(req.user,readers);
      if(input.action==='pay'&&record.state==='paid'){
        const saved=(await tx.query('SELECT * FROM settlements WHERE claim=$1',[id])).rows[0];
        if(saved.reference!==input.reference)throw new Problem(409,'This claim has already been settled.');
        return {id,state:'paid',amount:saved.amount};
      }
      if(record.state!==from&&!(input.action==='assign'&&record.state==='appealed'))throw new Problem(409,'This action is unavailable in the current claim state.');
      if(input.action==='submit'){
        eligible(record,record.incident,record.peril);
        if(!(await tx.query('SELECT 1 FROM evidence WHERE claim=$1 LIMIT 1',[id])).rows.length)throw new Problem(422,'Add evidence before submitting.');
      }
      if(input.action==='assign')assigned=req.user.id;
      if(['approve','reject'].includes(input.action)){
        if(assigned!==req.user.id&&req.user.role!=='admin')throw new Problem(403,'Only the assigned reviewer can decide.');
        if(input.note.length<4)throw new Problem(422,'Enter a decision note.');
        decision=input.note;
        if(input.action==='approve'){
          eligible(record,record.incident,record.peril);
          benefit=(await calculate('/benefit',{amount:record.amount,ceiling:record.ceiling,deductible:record.deductible})).amount;
        }
      }
      if(input.action==='appeal'&&input.note.length<4)throw new Problem(422,'Enter a reason for the appeal.');
      if(input.action==='pay'){
        if(!input.reference)throw new Problem(422,'A settlement reference is required.');
        await tx.query('INSERT INTO settlements (claim,reference,amount) VALUES ($1,$2,$3)',[id,input.reference,benefit]);
      }
      await tx.query(`UPDATE claims SET state=$2,assigned=$3,decision=$4,benefit=$5,
        decided_at=CASE WHEN $2 IN ('approved','rejected') THEN now() ELSE decided_at END WHERE id=$1`,[id,to,assigned,decision,benefit]);
      await event(tx,req.user.id,id,`claim.${input.action}`,input.note);
      return {id,state:to,amount:benefit};
    });
    reply(res,result);
  });
  api.get('/audit/:id',async(req,res)=>{
    const id=uuid.parse(req.params.id);
    allow(req.user,['admin']);
    reply(res,(await db.query('SELECT event,actor,detail,created_at FROM audit WHERE resource=$1 ORDER BY created_at LIMIT 100',[id])).rows);
  });
  api.get('/analytics',async(req,res)=>{
    allow(req.user,['claims','admin']);
    const {rows}=await db.query(`SELECT state,amount,extract(epoch from (decided_at-created_at))::float8 AS duration
      FROM claims ORDER BY created_at DESC LIMIT 1000`);
    reply(res,await calculate('/analytics',{items:rows}));
  });
  api.use((req,res,next)=>next(new Problem(404,'Endpoint not found.')));
  api.use((error,req,res,next)=>{
    const code=error instanceof Problem?error.status:error instanceof ZodError?400:error.code==='23505'?409:error.type==='entity.too.large'?413:error.type==='entity.parse.failed'?400:500;
    if(code===500)console.error(JSON.stringify({id:req.requestId,error:error.code||error.name}));
    res.status(code).json({error:{message:error instanceof Problem?error.message:code===409?'This record already exists.':code===400?'Check the request fields.':code===413?'Upload is too large.':'The request could not be completed.',requestId:req.requestId}});
  });
  return api;
}

function bufferIsText(bytes){
  try{return !new TextDecoder('utf-8',{fatal:true}).decode(bytes).includes(String.fromCharCode(0));}catch{return false;}
}
