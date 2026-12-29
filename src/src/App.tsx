import { useEffect, useMemo, useState } from 'react'
import { createClient, SupabaseClient } from '@supabase/supabase-js'
import {
  LayoutDashboard, CalendarDays, Wallet, ArrowLeftRight, CreditCard, Repeat2,
  ChartNoAxesCombined, Settings, Plus, Trash2, LogOut, ChevronLeft, ChevronRight,
  ArrowDownLeft, ArrowUpRight, RefreshCw, Cloud, CloudOff, Menu, X
} from 'lucide-react'

type Account = { id:string; name:string; kind:string; currency:string; opening_balance:number }
type Tx = { id:string; account_id:string; kind:'income'|'expense'; amount:number; currency:string; category:string; description:string; occurred_on:string }
type Transfer = { id:string; from_account_id:string; to_account_id:string; amount:number; currency:string; occurred_on:string; description:string }
type Recurring = { id:string; name:string; account_id:string; kind:'expense'|'income'; currency:string; total_amount:number|null; regular_amount:number; final_amount:number|null; terms:number; start_date:string; period:string; category:string; description:string; completed_terms:number }
type Debt = { id:string; name:string; currency:string; original_amount:number; remaining_amount:number; interest_rate:number; regular_payment:number; final_payment:number|null; terms:number|null; start_date:string|null; period:string|null; notes:string }
type Page = 'Dashboard'|'Calendar'|'Accounts'|'Transactions'|'Debts'|'Recurring Payments'|'Reports'|'Settings'
const currencies = ['AUD','IDR','USD','NZD','EUR','GBP','SGD','MYR','JPY']
const envUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const supabase: SupabaseClient | null = envUrl && envKey ? createClient(envUrl, envKey) : null
const today = () => new Date().toISOString().slice(0,10)
const uid = () => crypto.randomUUID()
const money = (n:number,c:string) => new Intl.NumberFormat(undefined,{style:'currency',currency:c,maximumFractionDigits:c==='IDR'?0:2}).format(n || 0)
const addPeriod = (date:string, period:string) => {
  const d = new Date(date+'T12:00:00')
  if (period==='daily') d.setDate(d.getDate()+1)
  else if (period==='weekly') d.setDate(d.getDate()+7)
  else if (period==='biweekly') d.setDate(d.getDate()+14)
  else if (period==='every3weeks') d.setDate(d.getDate()+21)
  else {
    const months = period==='monthly'?1:period==='bimonthly'?2:period==='quarterly'?3:period==='sixmonthly'?6:12
    const day=d.getDate(); d.setDate(1); d.setMonth(d.getMonth()+months)
    const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate()
    d.setDate(Math.min(day,last))
  }
  return d.toISOString().slice(0,10)
}
const blank = { accounts:[] as Account[], transactions:[] as Tx[], transfers:[] as Transfer[], recurring:[] as Recurring[], debts:[] as Debt[], baseCurrency:'AUD' }

export default function App() {
  const [user,setUser] = useState<any>(null)
  const [authReady,setAuthReady] = useState(false)
  const [email,setEmail] = useState('')
  const [password,setPassword] = useState('')
  const [authMode,setAuthMode] = useState<'in'|'up'>('in')
  const [data,setData] = useState(blank)
  const [page,setPage] = useState<Page>('Dashboard')
  const [modal,setModal] = useState('')
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  const [month,setMonth] = useState(new Date(new Date().getFullYear(),new Date().getMonth(),1))
  const [selectedDate,setSelectedDate] = useState(today())
  const [mobileNav,setMobileNav] = useState(false)
  const [form,setForm] = useState<any>({})
  const [filter,setFilter] = useState('all')
  const [search,setSearch] = useState('')

  useEffect(()=>{
    if (!supabase) { setAuthReady(true); return }
    supabase.auth.getSession().then(({data:{session}})=>{setUser(session?.user??null);setAuthReady(true)})
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_e,session)=>setUser(session?.user??null))
    return ()=>subscription.unsubscribe()
  },[])
  useEffect(()=>{ if(user) loadData() },[user])
  async function loadData() {
    if(!supabase||!user)return
    setBusy(true)
    const tables=['accounts','transactions','transfers','recurring_payments','debts','settings'] as const
    const results=await Promise.all(tables.map(t=>supabase!.from(t).select('*')))
    if(results.some(r=>r.error)){setNotice('Could not load cloud data. Check your Supabase schema and connection.');setBusy(false);return}
    const [a,t,tr,r,d,s]=results
    setData({accounts:a.data as Account[],transactions:t.data as Tx[],transfers:tr.data as Transfer[],recurring:r.data as Recurring[],debts:d.data as Debt[],baseCurrency:s.data?.[0]?.base_currency||'AUD'})
    setBusy(false)
  }
  async function save(table:string, row:any) {
    if(!supabase||!user){setNotice('Connect Supabase to save and synchronise your data.');return}
    const result=await supabase.from(table).upsert({...row,user_id:user.id}).select().single()
    if(result.error){setNotice(result.error.message);return}
    await loadData(); setModal(''); setNotice('Saved and synchronised.')
  }
  async function remove(table:string,id:string) {
    if(!supabase||!user)return
    if(!confirm('Delete this item? This cannot be undone.'))return
    const {error}=await supabase.from(table).delete().eq('id',id)
    if(error)setNotice(error.message);else {await loadData();setNotice('Deleted.')}
  }
  async function signIn(e:React.FormEvent) {
    e.preventDefault(); if(!supabase)return
    const fn=authMode==='in'?supabase.auth.signInWithPassword({email,password}):supabase.auth.signUp({email,password})
    const {error}=await fn; setNotice(error?error.message:(authMode==='in'?'Signed in.':'Check your email to confirm your account.'))
  }
  const accountBalance = (a:Account, through=today()) => {
    let v=Number(a.opening_balance)
    data.transactions.filter(x=>x.account_id===a.id&&x.occurred_on<=through).forEach(x=>v+=x.kind==='income'?Number(x.amount):-Number(x.amount))
    data.transfers.filter(x=>x.occurred_on<=through).forEach(x=>{if(x.from_account_id===a.id)v-=Number(x.amount);if(x.to_account_id===a.id)v+=Number(x.amount)})
    return v
  }
  const upcoming = useMemo(()=>{
    const list:any[]=[]
    data.recurring.forEach(r=>{
      for(let i=r.completed_terms;i<r.terms;i++){
        let date=r.start_date
        for(let j=0;j<i;j++)date=addPeriod(date,r.period)
        if(date>=today() && date<= '2032-12-31'){
          const last=i===r.terms-1
          let amount=last?(r.final_amount!=null?Number(r.final_amount):r.total_amount!=null?Math.max(0,Number(r.total_amount)-Number(r.regular_amount)*(r.terms-1)):Number(r.regular_amount)):Number(r.regular_amount)
          list.push({id:r.id+'-'+i,date,amount,currency:r.currency,kind:r.kind,account_id:r.account_id,name:r.name,category:r.category,term:i+1,terms:r.terms})
        }
      }
    })
    return list.sort((a,b)=>a.date.localeCompare(b.date))
  },[data.recurring])
  const daily = (date:string, accountId?:string) => {
    let total=0
    data.accounts.filter(a=>(!accountId||a.id===accountId)&&(accountId||a.currency===data.baseCurrency)).forEach(a=>total+=accountBalance(a,date))
    upcoming.filter(x=>x.date<=date&&(!accountId||x.account_id===accountId)&&x.currency===(accountId?data.accounts.find(a=>a.id===accountId)?.currency:data.baseCurrency)).forEach(x=>{total+=(x.kind==='income'?1:-1)*x.amount})
    return total
  }
  const totalNow = data.accounts.filter(a=>a.currency===data.baseCurrency).reduce((sum,a)=>sum+accountBalance(a),0)
  const totalDebt = data.debts.filter(d=>d.currency===data.baseCurrency).reduce((sum,d)=>sum+Number(d.remaining_amount),0)
  const currencyBalances = [...new Set(data.accounts.map(a=>a.currency))].map(c=>({currency:c,balance:data.accounts.filter(a=>a.currency===c).reduce((sum,a)=>sum+accountBalance(a),0)}))
  const debtCurrencies = [...new Set(data.debts.map(d=>d.currency))].map(c=>({currency:c,balance:data.debts.filter(d=>d.currency===c).reduce((sum,d)=>sum+Number(d.remaining_amount),0)}))
  const monthEvents=upcoming.filter(x=>x.date.startsWith(month.toISOString().slice(0,7)))
  const selectedEvents=upcoming.filter(x=>x.date===selectedDate)
  const nav=[['Dashboard',LayoutDashboard],['Calendar',CalendarDays],['Accounts',Wallet],['Transactions',ArrowLeftRight],['Debts',CreditCard],['Recurring Payments',Repeat2],['Reports',ChartNoAxesCombined],['Settings',Settings]] as const
  const open=(kind:string,initial:any={})=>{setForm(initial);setModal(kind)}
  const field=(label:string,key:string,type='text',placeholder='')=><label className="field">{label}<input type={type} placeholder={placeholder} value={form[key]??''} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>
  const selectField=(label:string,key:string,options:string[]) => <label className="field">{label}<select value={form[key]??options[0]} onChange={e=>setForm({...form,[key]:e.target.value})}>{options.map(o=><option key={o} value={o}>{o}</option>)}</select></label>
  const accountOptions=data.accounts.map(a=>a.id)
  const accountName=(id:string)=>data.accounts.find(a=>a.id===id)?.name||'Unknown account'
  const modalSave=async()=>{
    if(modal==='account')await save('accounts',{id:form.id||uid(),name:form.name,kind:form.kind||'bank',currency:form.currency||data.baseCurrency,opening_balance:Number(form.opening_balance||0)})
    if(modal==='transaction')await save('transactions',{id:form.id||uid(),account_id:form.account_id,kind:form.kind||'expense',amount:Number(form.amount),currency:form.currency||data.accounts.find(a=>a.id===form.account_id)?.currency||data.baseCurrency,category:form.category||'General',description:form.description||'',occurred_on:form.occurred_on||today()})
    if(modal==='transfer')await save('transfers',{id:uid(),from_account_id:form.from_account_id,to_account_id:form.to_account_id,amount:Number(form.amount),currency:form.currency||data.accounts.find(a=>a.id===form.from_account_id)?.currency||data.baseCurrency,occurred_on:form.occurred_on||today(),description:form.description||''})
    if(modal==='recurring'){
      const terms=Number(form.terms||1),regular=Number(form.regular_amount||0),total=form.total_amount===''||form.total_amount==null?null:Number(form.total_amount)
      const calculated=total==null?null:Math.max(0,Math.round((total-regular*(terms-1))*100)/100)
      await save('recurring_payments',{id:form.id||uid(),name:form.name,account_id:form.account_id,kind:form.kind||'expense',currency:form.currency||data.accounts.find(a=>a.id===form.account_id)?.currency||data.baseCurrency,total_amount:total,regular_amount:regular,final_amount:form.final_mode==='manual'?Number(form.final_amount):calculated,terms,start_date:form.start_date||today(),period:form.period||'monthly',category:form.category||'Bills',description:form.description||'',completed_terms:Number(form.completed_terms||0)})
    }
    if(modal==='debt')await save('debts',{id:form.id||uid(),name:form.name,currency:form.currency||data.baseCurrency,original_amount:Number(form.original_amount),remaining_amount:Number(form.remaining_amount),interest_rate:Number(form.interest_rate||0),regular_payment:Number(form.regular_payment||0),final_payment:form.final_payment===''?null:Number(form.final_payment),terms:form.terms?Number(form.terms):null,start_date:form.start_date||null,period:form.period||null,notes:form.notes||''})
  }
  const exportData=()=>{const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='finance-tracker-backup.json';a.click();URL.revokeObjectURL(a.href)}
  if(!authReady)return <div className="center">Loading finance tracker…</div>
  if(!supabase)return <div className="auth-wrap"><div className="auth-card"><div className="brand-mark">L</div><h1>Ledgerly</h1><p className="muted">Your personal finance and cash-flow forecast.</p><div className="warning">Supabase is not configured yet. Add your project URL and anon key to the GitHub Actions repository secrets. Follow the README setup guide.</div><p className="muted small">This build uses Supabase for secure cross-device synchronisation. Your data is not stored in GitHub.</p></div></div>
  if(!user)return <div className="auth-wrap"><form className="auth-card" onSubmit={signIn}><div className="brand-mark">L</div><h1>Ledgerly</h1><p className="muted">Sign in to access your synced finances.</p><label className="field">Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label className="field">Password<input type="password" minLength={6} required value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="primary full">{authMode==='in'?'Sign in':'Create account'}</button><button type="button" className="text-button" onClick={()=>setAuthMode(authMode==='in'?'up':'in')}>{authMode==='in'?'Create a new account':'Already have an account? Sign in'}</button>{notice&&<p className="small">{notice}</p>}</form></div>
  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav?'show':''}`}><div className="brand"><div className="brand-mark">L</div><div><b>Ledgerly</b><small>PERSONAL FINANCE</small></div><button className="close-nav" onClick={()=>setMobileNav(false)}><X size={18}/></button></div><div className="nav-label">WORKSPACE</div>{nav.map(([name,Icon])=><button key={name} className={`nav-item ${page===name?'active':''}`} onClick={()=>{setPage(name);setMobileNav(false)}}><Icon size={18}/>{name}</button>)}<div className="sidebar-bottom"><div className="sync-state"><Cloud size={16}/><span>Cloud sync enabled</span></div><button className="nav-item" onClick={()=>supabase.auth.signOut()}><LogOut size={18}/>Sign out</button></div></aside>
    <main className="main"><header className="topbar"><button className="hamburger" onClick={()=>setMobileNav(true)}><Menu/></button><div><div className="eyebrow">PERSONAL FINANCE</div><h2>{page}</h2></div><div className="top-actions"><span className="sync-pill"><Cloud size={15}/> Synced</span><button className="icon-btn" title="Refresh" onClick={loadData}><RefreshCw size={17}/></button><button className="primary" onClick={()=>open('transaction',{kind:'expense',occurred_on:today()})}><Plus size={16}/> Add transaction</button></div></header>
    {notice&&<div className="notice" onClick={()=>setNotice('')}>{notice} <X size={14}/></div>}
    {page==='Dashboard'&&<><div className="welcome"><div><h1>Your money, clearly.</h1><p>Here's your current financial position.</p></div><span className="date-chip">{new Date().toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</span></div><div className="stat-grid"><Stat title={`Balance in ${data.baseCurrency}`} value={money(totalNow,data.baseCurrency)} icon={<Wallet/>} tone="blue" foot={`${data.accounts.length} accounts and cash wallets`}/><Stat title={`Debt in ${data.baseCurrency}`} value={money(totalDebt,data.baseCurrency)} icon={<CreditCard/>} tone="rose" foot={`${data.debts.length} active debts`}/><Stat title="Upcoming payments" value={String(upcoming.filter(x=>x.date>=today()).length)} icon={<Repeat2/>} tone="amber" foot="Scheduled instalments remaining"/><Stat title="Next 30-day outflow" value={money(upcoming.filter(x=>x.kind==='expense'&&x.currency===data.baseCurrency&&x.date<=addPeriod(today(),'monthly')).reduce((s,x)=>s+x.amount,0),data.baseCurrency)} icon={<ArrowUpRight/>} tone="green" foot="Recurring payments only"/></div><section className="panel"><div className="panel-head"><div><h3>Currency balances</h3><p>Kept separate; no unverified FX conversion is applied.</p></div></div><div className="forecast-strip">{currencyBalances.length?currencyBalances.map(x=><div className="forecast-point" key={x.currency}><small>{x.currency} balance</small><b>{money(x.balance,x.currency)}</b><span>{data.accounts.filter(a=>a.currency===x.currency).length} accounts</span></div>):<span className="muted small">Add an account to see currency balances.</span>}</div></section><div className="two-col"><section className="panel"><div className="panel-head"><div><h3>Accounts overview</h3><p>Current balances by account currency</p></div><button className="link-btn" onClick={()=>setPage('Accounts')}>View all</button></div>{data.accounts.length?data.accounts.map(a=><div className="account-row" key={a.id}><div className="account-icon"><Wallet size={18}/></div><div className="grow"><b>{a.name}</b><small>{a.kind} · {a.currency}</small></div><strong>{money(accountBalance(a),a.currency)}</strong></div>):<Empty text="Add your first bank account or cash wallet." action={()=>open('account')}/>}</section><section className="panel"><div className="panel-head"><div><h3>Coming up</h3><p>Your next scheduled payments</p></div><button className="link-btn" onClick={()=>setPage('Calendar')}>Calendar</button></div>{upcoming.slice(0,5).length?upcoming.slice(0,5).map(x=><div className="event-row" key={x.id}><div className="event-date"><b>{new Date(x.date+'T12:00:00').getDate()}</b><small>{new Date(x.date+'T12:00:00').toLocaleDateString(undefined,{month:'short'})}</small></div><div className="grow"><b>{x.name}</b><small>{accountName(x.account_id)} · {x.term}/{x.terms}</small></div><strong className={x.kind==='expense'?'negative':'positive'}>{x.kind==='expense'?'−':'+'}{money(x.amount,x.currency)}</strong></div>):<Empty text="No scheduled payments yet." action={()=>open('recurring')}/>}</section></div><section className="panel"><div className="panel-head"><div><h3>Cash-flow outlook</h3><p>Forecast in your selected base currency. Different currencies are not converted automatically.</p></div><button className="link-btn" onClick={()=>setPage('Calendar')}>Open calendar</button></div><div className="forecast-strip">{[0,7,14,21,28].map(n=>{const dt=new Date();dt.setDate(dt.getDate()+n);const ds=dt.toISOString().slice(0,10);return <div className="forecast-point" key={n}><small>{dt.toLocaleDateString(undefined,{month:'short',day:'numeric'})}</small><b>{money(daily(ds),data.baseCurrency)}</b><span>Projected</span></div>})}</div></section></>}
    {page==='Accounts'&&<><div className="page-intro"><div><h1>Accounts & cash</h1><p>Track balances across bank accounts, savings and physical cash.</p></div><button className="primary" onClick={()=>open('account')}><Plus size={16}/> Add account</button></div><div className="account-grid">{data.accounts.map(a=><div className="panel account-card" key={a.id}><div className="card-top"><div className="account-icon"><Wallet/></div><button className="icon-btn danger" onClick={()=>remove('accounts',a.id)}><Trash2 size={16}/></button></div><h3>{a.name}</h3><p>{a.kind} · {a.currency}</p><h2>{money(accountBalance(a),a.currency)}</h2><small>Opening balance: {money(Number(a.opening_balance),a.currency)}</small></div>)}</div>{!data.accounts.length&&<Empty text="No accounts yet. Add an account to start tracking." action={()=>open('account')}/>}<section className="panel"><div className="panel-head"><h3>Move money between accounts</h3><button className="primary" onClick={()=>open('transfer')}><ArrowLeftRight size={16}/> New transfer</button></div><p className="muted small">Transfers change account balances but are not counted as income or spending.</p>{data.transfers.map(t=><div className="list-row" key={t.id}><div className="grow"><b>{accountName(t.from_account_id)} → {accountName(t.to_account_id)}</b><small>{t.occurred_on} · {t.description}</small></div><b>{money(t.amount,t.currency)}</b><button className="icon-btn danger" onClick={()=>remove('transfers',t.id)}><Trash2 size={15}/></button></div>)}</section></>}
    {page==='Transactions'&&<><div className="page-intro"><div><h1>Transactions</h1><p>Manually record income and expenses.</p></div><button className="primary" onClick={()=>open('transaction',{kind:'expense',occurred_on:today()})}><Plus size={16}/> Add transaction</button></div><div className="toolbar"><input placeholder="Search transactions…" value={search} onChange={e=>setSearch(e.target.value)}/><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All types</option><option value="income">Income</option><option value="expense">Expenses</option></select></div><section className="panel">{data.transactions.filter(t=>(filter==='all'||t.kind===filter)&&`${t.description} ${t.category} ${accountName(t.account_id)}`.toLowerCase().includes(search.toLowerCase())).sort((a,b)=>b.occurred_on.localeCompare(a.occurred_on)).map(t=><div className="list-row" key={t.id}><div className={`transaction-icon ${t.kind}`} >{t.kind==='income'?<ArrowDownLeft/>:<ArrowUpRight/>}</div><div className="grow"><b>{t.description||t.category}</b><small>{t.occurred_on} · {accountName(t.account_id)} · {t.category}</small></div><b className={t.kind==='income'?'positive':'negative'}>{t.kind==='income'?'+':'−'}{money(t.amount,t.currency)}</b><button className="icon-btn danger" onClick={()=>remove('transactions',t.id)}><Trash2 size={15}/></button></div>)}</section></>}
    {page==='Recurring Payments'&&<><div className="page-intro"><div><h1>Recurring payments</h1><p>Scheduled bills, subscriptions and finite instalment plans.</p></div><button className="primary" onClick={()=>open('recurring',{kind:'expense',period:'monthly',start_date:today(),terms:12,regular_amount:0})}><Plus size={16}/> Add schedule</button></div><section className="panel">{data.recurring.map(r=>{const last=r.final_amount??(r.total_amount!=null?Math.max(0,r.total_amount-r.regular_amount*(r.terms-1)):r.regular_amount);return <div className="list-row" key={r.id}><div className="recurring-icon"><Repeat2/></div><div className="grow"><b>{r.name}</b><small>{r.period} · {r.completed_terms}/{r.terms} paid · {accountName(r.account_id)}</small><small>Regular {money(r.regular_amount,r.currency)} · Final {money(last,r.currency)}</small></div><div className="right"><b>{money(last,r.currency)} final</b><small>{r.terms-r.completed_terms} remaining</small></div><button className="icon-btn danger" onClick={()=>remove('recurring_payments',r.id)}><Trash2 size={15}/></button></div>})}{!data.recurring.length&&<Empty text="No recurring payments configured." action={()=>open('recurring')}/>}</section></>}
    {page==='Debts'&&<><div className="page-intro"><div><h1>Debt tracker</h1><p>Track balances, interest and repayment details for every debt.</p></div><button className="primary" onClick={()=>open('debt')}><Plus size={16}/> Add debt</button></div><div className="stat-grid"><Stat title={`Debt in ${data.baseCurrency}`} value={money(totalDebt,data.baseCurrency)} icon={<CreditCard/>} tone="rose"/><Stat title="Debt records" value={String(data.debts.length)} icon={<ChartNoAxesCombined/>} tone="blue"/></div><section className="panel"><h3>Outstanding debt by currency</h3><div className="forecast-strip">{debtCurrencies.length?debtCurrencies.map(x=><div className="forecast-point" key={x.currency}><small>{x.currency}</small><b>{money(x.balance,x.currency)}</b></div>):<span className="muted small">No debts recorded.</span>}</div></section><section className="panel">{data.debts.map(d=><div className="debt-card" key={d.id}><div className="row-between"><div><h3>{d.name}</h3><p>{d.interest_rate}% interest · {d.currency}</p></div><button className="icon-btn danger" onClick={()=>remove('debts',d.id)}><Trash2 size={16}/></button></div><div className="debt-numbers"><div><small>Remaining</small><b>{money(d.remaining_amount,d.currency)}</b></div><div><small>Original</small><b>{money(d.original_amount,d.currency)}</b></div><div><small>Paid off</small><b>{Math.max(0,Math.min(100,(1-d.remaining_amount/Math.max(d.original_amount,1))*100)).toFixed(0)}%</b></div></div><div className="progress"><span style={{width:`${Math.max(0,Math.min(100,(1-d.remaining_amount/Math.max(d.original_amount,1))*100))}%`}}/></div><small>{d.notes||`Regular payment: ${money(d.regular_payment,d.currency)}`}</small></div>)}{!data.debts.length&&<Empty text="No debts recorded." action={()=>open('debt')}/>}</section></>}
    {page==='Calendar'&&<><div className="page-intro"><div><h1>Cash-flow calendar</h1><p>Projected balances and scheduled activity by day.</p></div><div className="calendar-controls"><button className="icon-btn" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()-1,1))}><ChevronLeft/></button><b>{month.toLocaleDateString(undefined,{month:'long',year:'numeric'})}</b><button className="icon-btn" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()+1,1))}><ChevronRight/></button></div></div><section className="panel"><div className="calendar-legend"><span><i className="dot income-dot"/>Income</span><span><i className="dot expense-dot"/>Payment</span><span>Projected end-of-day balance</span></div><div className="calendar-grid">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(x=><div className="weekday" key={x}>{x}</div>)}{Array.from({length:new Date(month.getFullYear(),month.getMonth(),1).getDay()},(_,i)=><div className="day empty-day" key={'e'+i}/>)}{Array.from({length:new Date(month.getFullYear(),month.getMonth()+1,0).getDate()},(_,i)=>{const d=new Date(month.getFullYear(),month.getMonth(),i+1).toISOString().slice(0,10);const ev=upcoming.filter(x=>x.date===d);return <button key={d} className={`day ${selectedDate===d?'selected':''} ${d===today()?'today':''}`} onClick={()=>setSelectedDate(d)}><b>{i+1}</b>{ev.slice(0,2).map(x=><span className={`day-event ${x.kind}`} key={x.id}>{x.kind==='expense'?'−':'+'}{money(x.amount,x.currency)}</span>)}<small>{money(daily(d),data.baseCurrency)}</small></button>})}</div></section><section className="panel"><div className="panel-head"><div><h3>{new Date(selectedDate+'T12:00:00').toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long'})}</h3><p>Scheduled items and projected balance</p></div><b>{money(daily(selectedDate),data.baseCurrency)}</b></div>{selectedEvents.length?selectedEvents.map(x=><div className="list-row" key={x.id}><div className="grow"><b>{x.name}</b><small>{accountName(x.account_id)} · instalment {x.term} of {x.terms}</small></div><b className={x.kind==='expense'?'negative':'positive'}>{x.kind==='expense'?'−':'+'}{money(x.amount,x.currency)}</b></div>):<p className="muted">No recurring payments scheduled for this date.</p>}</section></>}
    {page==='Reports'&&<><div className="page-intro"><div><h1>Reports</h1><p>Review manually recorded financial activity.</p></div><button className="secondary" onClick={exportData}>Export backup</button></div><div className="stat-grid"><Stat title="Income recorded" value={money(data.transactions.filter(t=>t.kind==='income'&&t.currency===data.baseCurrency).reduce((s,t)=>s+t.amount,0),data.baseCurrency)} icon={<ArrowDownLeft/>} tone="green"/><Stat title="Expenses recorded" value={money(data.transactions.filter(t=>t.kind==='expense'&&t.currency===data.baseCurrency).reduce((s,t)=>s+t.amount,0),data.baseCurrency)} icon={<ArrowUpRight/>} tone="rose"/><Stat title="Accounts" value={String(data.accounts.length)} icon={<Wallet/>} tone="blue"/><Stat title="Scheduled items" value={String(upcoming.length)} icon={<Repeat2/>} tone="amber"/></div><section className="panel"><h3>Currency note</h3><p className="muted">Your accounts can use different currencies. This starter version deliberately does not add AUD, IDR, USD and other currencies together as if they were the same value. The dashboard's base-currency totals are only meaningful when your accounts use that currency. Currency conversion and saved exchange-rate snapshots are a future enhancement.</p><button className="secondary" onClick={exportData}>Download JSON backup</button></section></>}
    {page==='Settings'&&<><div className="page-intro"><div><h1>Settings</h1><p>Manage your base currency and data backup.</p></div></div><section className="panel settings-panel"><h3>Display currency</h3><p className="muted">Used for dashboard summaries. Individual accounts retain their own currency.</p><select value={data.baseCurrency} onChange={async e=>{await supabase.from('settings').upsert({user_id:user.id,base_currency:e.target.value});setData({...data,baseCurrency:e.target.value})}}>{currencies.map(c=><option key={c}>{c}</option>)}</select><div className="divider"/><h3>Backup and portability</h3><p className="muted">Export your data as JSON for an offline backup. Cloud sync is provided by your Supabase project.</p><button className="secondary" onClick={exportData}>Export data backup</button></section></>}
    </main>
    {modal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal('')}}><div className="modal"><div className="modal-head"><h2>{modal==='account'?'Add account':modal==='transaction'?'Add transaction':modal==='transfer'?'Transfer money':modal==='recurring'?'Add recurring schedule':'Add debt'}</h2><button className="icon-btn" onClick={()=>setModal('')}><X/></button></div><div className="form-grid">
      {modal==='account'&&<>{field('Account name','name','text','e.g. NAB Everyday')}{selectField('Account type','kind',['bank','cash','savings','other'])}{selectField('Currency','currency',currencies)}{field('Opening balance','opening_balance','number','0.00')}</>}
      {modal==='transaction'&&<>{selectField('Type','kind',['expense','income'])}{selectField('Account','account_id',accountOptions)}{field('Amount','amount','number','0.00')}{selectField('Currency','currency',currencies)}{field('Category','category','text','Groceries, salary, rent…')}{field('Description','description','text','What was this for?')}{field('Date','occurred_on','date',today())}</>}
      {modal==='transfer'&&<>{selectField('From account','from_account_id',accountOptions)}{selectField('To account','to_account_id',accountOptions)}{field('Amount','amount','number','0.00')}{field('Date','occurred_on','date',today())}{field('Description','description','text','Optional note')}</>}
      {modal==='recurring'&&<>{field('Payment name','name','text','e.g. Phone plan')}{selectField('Account','account_id',accountOptions)}{selectField('Type','kind',['expense','income'])}{selectField('Currency','currency',currencies)}{field('Total amount (optional)','total_amount','number','e.g. 1150')}{field('Regular instalment','regular_amount','number','e.g. 200')}{field('Number of terms','terms','number','6')}{selectField('Payment frequency','period',['daily','weekly','biweekly','every3weeks','monthly','bimonthly','quarterly','sixmonthly','yearly'])}{field('First payment date','start_date','date',today())}{field('Completed terms','completed_terms','number','0')}{selectField('Final payment mode','final_mode',['auto','manual'])}{form.final_mode==='manual'&&field('Final payment amount','final_amount','number','150')}{field('Category','category','text','Bills, insurance, phone…')}<div className="calculation-preview">Final instalment preview: <b>{money(form.final_mode==='manual'?Number(form.final_amount||0):form.total_amount?Math.max(0,Number(form.total_amount)-Number(form.regular_amount||0)*(Number(form.terms||1)-1)):Number(form.regular_amount||0),form.currency||data.baseCurrency)}</b></div></>}
      {modal==='debt'&&<>{field('Debt name','name','text','e.g. Personal loan')}{selectField('Currency','currency',currencies)}{field('Original amount','original_amount','number','0')}{field('Remaining amount','remaining_amount','number','0')}{field('Interest rate (%)','interest_rate','number','0')}{field('Regular payment','regular_payment','number','0')}{field('Final payment (optional)','final_payment','number','')}{field('Number of terms (optional)','terms','number','')}{field('Start date','start_date','date',today())}{selectField('Payment frequency','period',['monthly','weekly','biweekly','quarterly','yearly'])}{field('Notes','notes','text','Optional details')}</>}
    </div><div className="modal-actions"><button className="secondary" onClick={()=>setModal('')}>Cancel</button><button className="primary" disabled={!form.name||!form.account_id&&modal!=='account'&&modal!=='debt'||!data.accounts.length&&modal!=='account'&&modal!=='debt'} onClick={modalSave}>Save</button></div></div></div>}
  </div>
}

function Stat({title,value,icon,tone,foot}:{title:string,value:string,icon:React.ReactNode,tone:string,foot?:string}){return <div className="stat-card"><div className={`stat-icon ${tone}`}>{icon}</div><small>{title}</small><h2>{value}</h2>{foot&&<p>{foot}</p>}</div>}
function Empty({text,action}:{text:string,action:()=>void}){return <div className="empty"><div className="empty-icon"><Wallet/></div><p>{text}</p><button className="secondary" onClick={action}><Plus size={15}/> Get started</button></div>}
