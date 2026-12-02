'use client';
import {useState,type FormEvent} from 'react';
import {QueryClient,QueryClientProvider,useQuery,useMutation,useQueryClient} from '@tanstack/react-query';
import {z} from 'zod';

type Session={token:string;role:string};
type Listing={id:string;label:string;monthlyRent:number;property:{title:string;area:string;address:string;description:string;latitude:number;longitude:number}};
type RecordRow={id:string;status:string;title?:string;unit?:Listing;invoices?:{id:string;due:string;amount:number;paid:boolean}[]};
const portals:Record<string,{title:string;tabs:string[]}>={
 owner:{title:'Owner portfolio',tabs:['applications','leases']},
 broker:{title:'Broker workspace',tabs:['listings','applications','leases']},
 prospective:{title:'Find your next home',tabs:['listings','applications','leases']},
 tenant:{title:'Tenant workspace',tabs:['leases','maintenance','listings']},
 facility:{title:'Facilities desk',tabs:['maintenance']},
 administrator:{title:'Operations console',tabs:['applications','leases','maintenance']},
};
const currency=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0});
async function api<T>(path:string,token?:string,body?:object):Promise<T>{
 const response=await fetch('/api/v1/'+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const result=await response.json();
 if(!response.ok)throw new Error(result.error?.message||'Service unavailable');
 return result.data;
}
function Workspace(){
 const [session,setSession]=useState<Session|null>(null);
 const [tab,setTab]=useState('listings');
 const [search,setSearch]=useState('');
 const [query,setQuery]=useState('');
 const [page,setPage]=useState(1);
 const [selected,setSelected]=useState<Listing|null>(null);
 const [success,setSuccess]=useState('');
 const cache=useQueryClient();
 const listings=useQuery({queryKey:['listings',query,page],queryFn:()=>api<Listing[]>('listings?q='+encodeURIComponent(query)+'&page='+page),enabled:tab==='listings',retry:false});
 const records=useQuery({queryKey:['records',session?.token,tab],queryFn:()=>api<RecordRow[]>(tab,session?.token),enabled:!!session&&tab!=='listings',retry:false});
 const login=useMutation({mutationFn:async(data:FormData)=>{
  const input=z.object({email:z.email(),password:z.string().min(1)}).safeParse(Object.fromEntries(data));
  if(!input.success)throw new Error('Enter a valid email and password.');
  return api<Session>('login',undefined,input.data);
 },onSuccess:value=>{setSession(value);setTab(portals[value.role]?.tabs[0]||'listings');}});
 const action=useMutation({mutationFn:({path,body}:{path:string;body:object})=>api(path,session?.token,body),onSuccess:()=>{setSuccess('Saved successfully.');void cache.invalidateQueries();}});
 function submit(event:FormEvent<HTMLFormElement>,path:string,fields:(data:FormData)=>object){
  event.preventDefault();setSuccess('');action.mutate({path,body:fields(new FormData(event.currentTarget))});
 }
 return <>
 <header><div className="shell bar"><div className="brand"><span aria-hidden="true">◇</span> PropertySphere</div><nav aria-label="Portal navigation">{(session?portals[session.role]?.tabs:['listings']).map(item=><button key={item} aria-current={tab===item?'page':undefined} onClick={()=>{setTab(item);setSelected(null);setSuccess('');action.reset();}}>{item}</button>)}</nav>{session?<button className="outline" onClick={()=>{void fetch('/api/v1/logout',{method:'POST',headers:{Authorization:'Bearer '+session.token}});setSession(null);setTab('listings');setSelected(null);cache.removeQueries({queryKey:['records']});}}>Sign out</button>:<a href="#signin">Sign in</a>}</div></header>
 <main className="shell">
 <section className="hero"><p className="eyebrow">PROPERTYSPHERE / RENTAL WORKSPACE</p><h1>{session?portals[session.role]?.title:'Find a place to call home.'}</h1><p>{tab==='listings'?'Explore available homes and compare monthly rent across neighbourhoods.':'Manage your rental activity in one place.'}</p></section>
 {tab==='listings'?<>
 <form className="search" onSubmit={event=>{event.preventDefault();setQuery(search.trim());setPage(1);setSelected(null);}}><label htmlFor="search">Neighbourhood or property</label><div><input id="search" value={search} onChange={event=>setSearch(event.target.value)} maxLength={100} placeholder="Try Indiranagar"/><button>Search</button></div></form>
 <h2>Available homes</h2>
 {listings.isPending?<p role="status">Loading homes…</p>:listings.isError?<p role="alert">{listings.error.message}</p>:!listings.data.length?<p>No homes on this page. Try a different search.</p>:<div className="cards">{listings.data.map(home=><article key={home.id}><div className="listing-art" aria-hidden="true">⌂</div><div className="card-body"><p className="eyebrow">{home.property.area}</p><h3>{home.property.title}</h3><p>{home.label} · {currency.format(home.monthlyRent)} / month</p><button className="outline" onClick={()=>setSelected(home)}>View home</button></div></article>)}</div>}
 <div className="pagination"><button className="outline" disabled={page===1} onClick={()=>{setPage(page-1);setSelected(null);}}>Previous</button><span>Page {page}</span><button className="outline" disabled={listings.data?.length!==12} onClick={()=>{setPage(page+1);setSelected(null);}}>Next</button></div>
 {selected&&<article className="panel"><h2>{selected.property.title}</h2><p>{selected.property.address}</p><p>{selected.property.description}</p><a target="_blank" rel="noreferrer" href={'https://www.openstreetmap.org/?mlat='+selected.property.latitude+'&mlon='+selected.property.longitude+'#map=16/'+selected.property.latitude+'/'+selected.property.longitude}>View on OpenStreetMap</a>{session&&['prospective','tenant'].includes(session.role)&&<button disabled={action.isPending} onClick={()=>{setSuccess('');action.mutate({path:'applications',body:{unitId:selected.id}});}}>Submit application</button>}</article>}
 </>:<>
 <h2 className="capitalize">{tab}</h2>
 {records.isPending?<p role="status">Loading records…</p>:records.isError?<p role="alert">{records.error.message}</p>:!records.data.length?<p>No {tab} yet.</p>:<div className="cards">{records.data.map(row=><article className="panel" key={row.id}><p className="eyebrow">{row.status.replaceAll('_',' ')}</p><h3>{row.unit?.property.title||row.title||'Rental record'}</h3>
 {tab==='applications'&&row.status==='SUBMITTED'&&session&&['owner','broker','administrator'].includes(session.role)&&<form onSubmit={event=>submit(event,'applications/'+row.id+'/approve',d=>({start:d.get('start'),end:d.get('end'),deposit:Number(d.get('deposit'))}))}><label>Start <input name="start" type="date" required/></label><label>End <input name="end" type="date" required/></label><label>Deposit <input name="deposit" type="number" min="0" required/></label><button disabled={action.isPending}>Approve</button></form>}
 {tab==='leases'&&row.status==='PENDING_SIGNATURE'&&session&&['prospective','tenant'].includes(session.role)&&<button disabled={action.isPending} onClick={()=>action.mutate({path:'leases/'+row.id+'/simulate-signature',body:{}})}>Simulate signing</button>}
 {row.invoices?.length? <ul>{row.invoices.map(invoice=><li key={invoice.id}>{invoice.due.slice(0,10)} · {currency.format(invoice.amount)} · {invoice.paid?'Paid':'Due'}</li>)}</ul>:null}
 {tab==='leases'&&row.status==='ACTIVE'&&session&&['prospective','tenant'].includes(session.role)&&<form onSubmit={event=>submit(event,'maintenance',d=>({leaseId:row.id,title:d.get('title'),description:d.get('description')}))}><label>Issue <input name="title" required maxLength={500}/></label><label>Description <textarea name="description" required maxLength={500}/></label><button disabled={action.isPending}>Request maintenance</button></form>}
 </article>)}</div>}
 </>}
 {action.isError&&<p role="alert">{action.error.message}</p>}{success&&<p role="status">{success}</p>}
 {!session&&<form id="signin" className="panel sign" onSubmit={event=>{event.preventDefault();login.mutate(new FormData(event.currentTarget));}}><h2>Sign in</h2><label>Email <input type="email" name="email" required autoComplete="username"/></label><label>Password <input type="password" name="password" required autoComplete="current-password"/></label><button disabled={login.isPending}>{login.isPending?'Signing in…':'Sign in'}</button>{login.isError&&<p role="alert">{login.error.message}</p>}</form>}
 </main><footer className="shell">PropertySphere</footer>
 </>;
}
export default function Home(){const [client]=useState(()=>new QueryClient());return <QueryClientProvider client={client}><Workspace/></QueryClientProvider>;}
