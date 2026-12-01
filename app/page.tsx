'use client';

import {PublicSignup} from './public-signup';
import {FormEvent,useState} from 'react';
import {QueryClient,QueryClientProvider,useQuery,useQueryClient} from '@tanstack/react-query';
import {z} from 'zod';

type Account={id:string;name:string;role:string};
type Product={id:string;name:string;description:string;peril:string;premium:number;ceiling:number;deductible:number};
type Policy={id:string;name:string;description:string;peril:string;start_on:string;end_on:string;premium:number;ceiling:number;deductible:number};
type Quote={id:string;name:string;start_on:string;status:string;premium:number};
type Claim={id:string;name:string;policy:string;incident:string;peril:string;description:string;amount:number;state:string;assigned:string|null;decision:string|null;benefit:number|null};
type Evidence={id:string;name:string};
type Audit={event:string;actor:string;detail:string;created_at:string};
type Tab='Overview'|'Policies'|'Quotes'|'Claims';
const tabs:Tab[]=['Overview','Policies','Quotes','Claims'];
const accounts=[['holder','Policyholder'],['other','Second policyholder'],['agent','Agent'],['underwriter','Underwriter'],['claims','Claims officer'],['finance','Finance officer'],['admin','Administrator']];
const roleName=(id:string)=>accounts.find(([key])=>key===id)?.[1]||id;
const money=(value:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:value%100?2:0}).format(value/100);
const date=()=>new Date().toISOString().slice(0,10);
const states:Record<string,string>={draft:'Draft',submitted:'Submitted',review:'In review',approved:'Approved',rejected:'Rejected',appealed:'Appealed',paid:'Settled',issued:'Issued',pending:'Pending'};
const amountSchema=z.coerce.number().positive().max(1000000);
async function request<T>(route:string,method='GET',body?:unknown):Promise<T>{
  const result=await fetch('/api/v1'+route,{method,headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});
  const data=await result.json();
  if(!result.ok)throw new Error(data.error?.message||'The request could not be completed.');
  return data.data;
}
export default function Page(){
  const [client]=useState(()=>new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false}}}));
  return <QueryClientProvider client={client}><Workspace/></QueryClientProvider>;
}
function Workspace(){
  const cache=useQueryClient();
  const [tab,setTab]=useState<Tab>('Overview');
  const [account,setAccount]=useState('holder');
  const [username,setUsername]=useState('');
  const [password,setPassword]=useState('');
  const [modal,setModal]=useState<'account'|'quote'|'claim'|'change'|null>(null);
  const [selected,setSelected]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [notes,setNotes]=useState<Record<string,string>>({});
  const [detail,setDetail]=useState<string|null>(null);
  const [actionReferences,setActionReferences]=useState<Record<string,string>>({});
  const [failure,setFailure]=useState(false);
  const config=useQuery({queryKey:['config'],queryFn:()=>request<{demo:boolean;registrationEnabled:boolean}>('/config')}).data;
  const user=useQuery({queryKey:['me'],queryFn:()=>request<Account>('/auth/me').catch(()=>null)}).data;
  const role=user?.role||'';
  const policies=useQuery({queryKey:['policies',user?.id],queryFn:()=>request<Policy[]>('/policies'),enabled:!!user});
  const quotes=useQuery({queryKey:['quotes',user?.id],queryFn:()=>request<Quote[]>('/quotes'),enabled:!!user});
  const claims=useQuery({queryKey:['claims',user?.id],queryFn:()=>request<Claim[]>('/claims'),enabled:!!user});
  const products=useQuery({queryKey:['products',user?.id],queryFn:()=>request<Product[]>('/products'),enabled:modal==='quote'&&!!user});
  const evidence=useQuery({queryKey:['evidence',user?.id,detail],queryFn:()=>request<Evidence[]>('/claims/'+detail+'/evidence'),enabled:!!detail&&['holder','claims','admin'].includes(role)});
  const audit=useQuery({queryKey:['audit',user?.id,detail],queryFn:()=>request<Audit[]>('/audit/'+detail),enabled:!!detail&&role==='admin'});
  const analytics=useQuery({queryKey:['analytics',user?.id],queryFn:()=>request<{total:number;by_state:Record<string,number>}>('/analytics'),enabled:['claims','admin'].includes(role)&&tab==='Overview'});
  const canQuote=['holder','agent','admin'].includes(role);
  const canIssue=['underwriter','admin'].includes(role);
  const canReview=['claims','admin'].includes(role);
  function navigate(value:Tab){setTab(value);setDetail(null);setMessage('');}
  async function run(work:()=>Promise<string>){
    setBusy(true);setMessage('');setFailure(false);
    try {setMessage(await work());await cache.invalidateQueries({predicate:q=>q.queryKey[0]!=='config'});}
    catch(error){setFailure(true);setMessage(error instanceof Error?error.message:'Try again.');}
    finally{setBusy(false);}
  }
  function submit(event:FormEvent<HTMLFormElement>,work:(form:FormData)=>Promise<string>){
    event.preventDefault();const form=new FormData(event.currentTarget);void run(()=>work(form));
  }
  function open(value:typeof modal,id=''){setSelected(id);setModal(value);setMessage('');}
  function act(item:Claim,action:string){
    const reference=action==='pay'?actionReferences[item.id]||crypto.randomUUID():undefined;
    if(reference)setActionReferences({...actionReferences,[item.id]:reference});
    void run(async()=>{const result=await request<{state:string}>('/claims/'+item.id+'/actions','POST',{action,note:notes[item.id],reference});return 'Claim updated to '+states[result.state]+'.';});
  }
  async function upload(id:string,file:File|undefined){
    if(!file)return;
    await run(async()=>{
      if(file.size>500000||!file.name.endsWith('.txt'))throw new Error('Choose a .txt file up to 500 KB.');
      const bytes=new Uint8Array(await file.arrayBuffer());
      let text='';for(const byte of bytes)text+=String.fromCharCode(byte);
      await request('/claims/'+id+'/evidence','POST',{name:file.name,content:btoa(text)});
      return 'Evidence uploaded.';
    });
  }
  return <div className="frame">
    <aside className="sidebar">
      <a className="brand" href="/" aria-label="InsureCore home"><span>✺</span> InsureCore</a>
      <div className="navtitle">WORKSPACE</div>
      <nav aria-label="Workspace">{tabs.map((value,index)=><button key={value} className={value===tab?'active':''} aria-current={value===tab?'page':undefined} onClick={()=>navigate(value)}><span aria-hidden="true">{['◫','▤','◈','▣'][index]}</span>{value}</button>)}</nav>
      <div className="side-bottom"><span>●</span> Synthetic data workspace</div>
    </aside>
    <div className="main">
      <header className="top"><span>Insurance workspace</span><button className="secondary account" onClick={()=>open('account')}>{user?user.name:'Sign in'} {user&&<small>{roleName(user.id)}</small>}</button></header>
      <main className="content">
        <div className="heading"><div><h1>{tab}</h1><p>{tab==='Overview'?'Your policies, claims and coverage in one place.':tab==='Claims'?'Submit evidence, follow decisions, and review settlements.':tab==='Quotes'?'Request cover and review quotes awaiting issue.':'Review coverage, premiums and effective dates.'}</p></div>
          {user&&tab==='Quotes'&&canQuote&&<button className="primary" onClick={()=>open('quote')}>Request quote</button>}
          {user&&tab==='Claims'&&role==='holder'&&<button className="primary" onClick={()=>open('claim')}>New claim</button>}
        </div>
        {message&&!modal&&<p className={'notice '+(failure?'error':'')} role={failure?'alert':'status'}>{message}</p>}
        {!user?<section className="hero"><div><p className="kicker">INSURANCE WORKSPACE</p><h2>Coverage you can<br/>keep track of.</h2><p>Manage cover, submit claim evidence, and follow each decision from review to settlement.</p><button className="light" onClick={()=>open('account')}>Sign in to the workspace</button></div><div className="shield" aria-hidden="true">✧</div></section>:<>
          {tab==='Overview'&&<>
            <section className="hero"><div><p className="kicker">{roleName(user.id).toUpperCase()}</p><h2>Welcome, {user.name.split(' ')[0]}.</h2><p>{role==='holder'?'Check your coverage or submit a claim for a covered incident.':'Review the items your role can access and record decisions.'}</p><button className="light" onClick={()=>navigate(role==='underwriter'||role==='agent'?'Quotes':role==='holder'?'Policies':'Claims')}>{role==='underwriter'||role==='agent'?'Open quotes':role==='holder'?'View policies':'Open claims'}</button></div><div className="shield" aria-hidden="true">✧</div></section>
            <div className="metrics">{[['Policies',policies.data?.length],['Quotes',quotes.data?.length],['Claims',claims.data?.length]].map(([label,count])=><div className="metric" key={label}><p>{label}</p><strong>{count??'–'}</strong></div>)}</div>
            {analytics.data&&<section className="panel"><h2>Claims analytics</h2><p>{analytics.data.total} claims in the reporting sample</p><div className="chips">{Object.entries(analytics.data.by_state).map(([state,count])=><span className="badge" key={state}>{states[state]} · {count}</span>)}</div></section>}
            <section className="panel"><h2>Recent claims</h2>{claims.data?.length?claims.data.slice(0,3).map(item=><button key={item.id} className="record" onClick={()=>{navigate('Claims');setDetail(item.id);}}><span>{item.name} · {item.incident}</span><span className="badge">{states[item.state]}</span></button>):<p>No claims in your workspace yet.</p>}</section>
          </>}
          {tab==='Policies'&&<section className="panel">
            {policies.isPending&&<p>Loading policies…</p>}{policies.error&&<p role="alert">{policies.error.message}</p>}
            {policies.data?.length===0&&<p>No policies in your workspace.</p>}
            {policies.data?.map(item=><article className="record policy" key={item.id}><div><h2>{item.name}</h2><p>{item.description}</p><p>{item.start_on} to {item.end_on}</p><div className="chips"><span>Premium {money(item.premium)}</span><span>Deductible {money(item.deductible)}</span><span>Limit {money(item.ceiling)}</span></div></div><div>{role==='holder'&&<button className="secondary" onClick={()=>open('claim',item.id)}>Start claim</button>}{canIssue&&<button className="secondary" onClick={()=>open('change',item.id)}>Record change</button>}</div></article>)}
          </section>}
          {tab==='Quotes'&&<section className="panel">
            {quotes.isPending&&<p>Loading quotes…</p>}{quotes.error&&<p role="alert">{quotes.error.message}</p>}
            {quotes.data?.length===0&&<p>No quotes in your workspace.</p>}
            {quotes.data?.map(item=><article className="record" key={item.id}><div><h2>{item.name}</h2><p>Starts {item.start_on} · {money(item.premium)}</p></div><div className="chips"><span className="badge">{states[item.status]}</span>{canIssue&&item.status==='pending'&&<button className="secondary" disabled={busy} onClick={()=>void run(async()=>{await request('/quotes/'+item.id+'/issue','POST');return 'Policy issued.';})}>Issue policy</button>}</div></article>)}
          </section>}
          {tab==='Claims'&&<section className="panel">
            {claims.isPending&&<p>Loading claims…</p>}{claims.error&&<p role="alert">{claims.error.message}</p>}
            {claims.data?.length===0&&<p>No claims in your workspace.</p>}
            {claims.data?.map(item=><article key={item.id} className="claim">
              <div className="record"><div><h2>{item.name}</h2><p>{item.incident} · {item.peril} · {money(item.amount)} requested</p></div><div className="chips"><span className={'badge '+item.state}>{states[item.state]}</span><button className="secondary" aria-expanded={detail===item.id} onClick={()=>setDetail(detail===item.id?null:item.id)}>{detail===item.id?'Close details':'View details'}</button></div></div>
              {detail===item.id&&<div className="detail">
                <p>{item.description}</p>{item.decision&&<p><strong>Decision note</strong> {item.decision}</p>}{item.benefit!==null&&<p><strong>Settlement amount</strong> {money(item.benefit)}</p>}
                {['holder','claims','admin'].includes(role)&&<><h3>Evidence</h3>{evidence.error&&<p role="alert">{evidence.error.message}</p>}{evidence.data?.length===0&&<p>No evidence uploaded.</p>}
                  {evidence.data?.map(file=><p key={file.id}><a href={'/api/v1/claims/'+item.id+'/evidence/'+file.id}>{file.name}</a></p>)}
                  {role==='holder'&&['draft','rejected'].includes(item.state)&&<label>Upload evidence (.txt)<input type="file" accept=".txt,text/plain" disabled={busy} onChange={event=>void upload(item.id,event.currentTarget.files?.[0])}/></label>}
                </>}
                {(item.state==='review'&&canReview||role==='holder'&&item.state==='rejected')&&<label>{item.state==='rejected'?'Appeal reason':'Decision note'}<textarea maxLength={250} value={notes[item.id]||''} onChange={e=>setNotes({...notes,[item.id]:e.target.value})}/></label>}
                <div className="chips actions">
                  {role==='holder'&&item.state==='draft'&&<button className="primary" disabled={busy} onClick={()=>act(item,'submit')}>Submit claim</button>}
                  {role==='holder'&&item.state==='rejected'&&<button className="primary" disabled={busy} onClick={()=>act(item,'appeal')}>Submit appeal</button>}
                  {canReview&&['submitted','appealed'].includes(item.state)&&<button className="primary" disabled={busy} onClick={()=>act(item,'assign')}>Assign to me</button>}
                  {canReview&&item.state==='review'&&(user.id===item.assigned||role==='admin')&&<><button className="primary" disabled={busy} onClick={()=>act(item,'approve')}>Approve</button><button className="secondary" disabled={busy} onClick={()=>act(item,'reject')}>Reject</button></>}
                  {['finance','admin'].includes(role)&&item.state==='approved'&&<button className="primary" disabled={busy} onClick={()=>act(item,'pay')}>Record simulated settlement</button>}
                </div>
                {role==='admin'&&<><h3>Audit history</h3>{audit.data?.map((entry,index)=><p key={index}>{entry.event} · {entry.actor} · {new Date(entry.created_at).toLocaleString()}</p>)}</>}
              </div>}
            </article>)}
          </section>}
        </>}
        <footer>InsureCore · Synthetic records and simulated settlements</footer>
      </main>
    </div>
    {modal&&<dialog ref={node=>{if(node&&!node.open)node.showModal();}} onCancel={event=>{event.preventDefault();setModal(null);}} aria-labelledby="dialog-title">
      <div className="dialog-head"><h2 id="dialog-title">{{account:'Sign in',quote:'Request quote',claim:'Start a claim',change:'Record policy change'}[modal]}</h2><button className="secondary" onClick={()=>setModal(null)}>Close</button></div>
      {message&&<p className={'notice '+(failure?'error':'')} role="alert">{message}</p>}
      {modal==='account'&&!user&&config?.registrationEnabled&&<PublicSignup busy={busy} submit={event=>submit(event,async form=>{
        const next=await request<Account>('/auth/register','POST',{account:form.get('account'),name:form.get('name'),password:form.get('password')});
        cache.setQueryData(['me'],next);setModal(null);navigate('Overview');return 'Signed in as '+next.name+'.';
      })}/>}
      {modal==='account'&&<form onSubmit={event=>submit(event,async()=>{
        const next=await request<Account>('/auth/login','POST',{account:config?.registrationEnabled&&!config.demo?username:account,password});
        cache.setQueryData(['me'],next);setPassword('');setModal(null);navigate('Overview');return 'Signed in as '+next.name+'.';
      })}>
        {config?.registrationEnabled&&!config.demo?<label>Username<input value={username} onChange={event=>setUsername(event.target.value)} autoComplete="username" required/></label>:<label>Account<select value={account} onChange={event=>setAccount(event.target.value)}>{accounts.map(([id,label])=><option value={id} key={id}>{label}</option>)}</select></label>}
        {config?.demo?<p>Choose a fictional account for the local demo.</p>:<label>Password<input type="password" value={password} onChange={event=>setPassword(event.target.value)} required/></label>}
        <div className="chips"><button className="primary" disabled={busy}>{user?'Switch account':'Sign in'}</button>
        {user&&<button type="button" className="secondary" disabled={busy} onClick={()=>void run(async()=>{await request('/auth/logout','POST');cache.setQueryData(['me'],null);setModal(null);navigate('Overview');return 'Signed out.';})}>Sign out</button>}</div>
      </form>}
      {modal==='quote'&&<form onSubmit={event=>submit(event,async form=>{
        await request('/quotes','POST',{product:form.get('product'),start:form.get('start'),owner:form.get('owner')||undefined});setModal(null);return 'Quote requested.';
      })}>
        <label>Product<select name="product" required>{products.data?.map(product=><option key={product.id} value={product.id}>{product.name} · {money(product.premium)}</option>)}</select></label>
        {role!=='holder'&&<label>Customer<select name="owner"><option value="holder">Maya Rao</option><option value="other">Dev Shah</option></select></label>}
        <label>Effective date<input name="start" type="date" defaultValue={date()} required/></label>
        <button className="primary" disabled={busy||!products.data?.length}>Request quote</button>
      </form>}
      {modal==='claim'&&<form onSubmit={event=>submit(event,async form=>{
        const amount=amountSchema.safeParse(form.get('amount'));if(!amount.success)throw new Error('Enter a positive amount up to ₹10,00,000.');
        const next=await request<{id:string}>('/claims','POST',{policy:form.get('policy'),incident:form.get('incident'),peril:form.get('peril'),description:form.get('description'),amount:Math.round(amount.data*100)});
        setModal(null);setTab('Claims');setDetail(next.id);return 'Draft saved. Upload evidence to submit it.';
      })}>
        <label>Policy<select name="policy" defaultValue={selected||policies.data?.[0]?.id} required>{policies.data?.map(item=><option key={item.id} value={item.id}>{item.name} · {item.start_on} to {item.end_on}</option>)}</select></label>
        <label>Incident date<input name="incident" type="date" max={date()} defaultValue={date()} required/></label>
        <label>Cause<select name="peril"><option value="water">Indoor water damage</option><option value="baggage">Checked baggage loss</option><option value="screen">Screen damage</option><option value="wear">Wear and tear</option></select></label>
        <label>Claimed amount (₹)<input name="amount" type="number" min="1" step=".01" required/></label>
        <label>Description<textarea name="description" minLength={8} maxLength={500} required/></label>
        <button className="primary" disabled={busy||!policies.data?.length}>Save claim draft</button>
      </form>}
      {modal==='change'&&<form onSubmit={event=>submit(event,async form=>{
        await request('/policies/'+selected+'/changes','POST',{kind:form.get('kind'),note:form.get('note')});setModal(null);return 'Policy change recorded.';
      })}><label>Change<select name="kind"><option value="endorsement">Endorsement</option><option value="renewal">Renewal</option></select></label><label>Note<textarea name="note" minLength={4} maxLength={200} required/></label><button className="primary" disabled={busy}>Record change</button></form>}
    </dialog>}
  </div>;
}
