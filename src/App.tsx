import { useEffect, useMemo, useState } from 'react'
import { createClient, SupabaseClient } from '@supabase/supabase-js'
import {
  LayoutDashboard, CalendarDays, Wallet, ArrowLeftRight, CreditCard, Repeat2,
  ChartNoAxesCombined, Settings, Plus, Trash2, LogOut, ChevronLeft, ChevronRight,
  ArrowDownLeft, ArrowUpRight, RefreshCw, Cloud, CloudOff, Menu, X, Check, Pencil
} from 'lucide-react'
import Reports from './Reports'
import { readBackup } from './backup'
import SendCard from './SendCard'
import { useFx, about, roundEstimate, Converter } from './fx'

type Account = { id:string; name:string; kind:string; currency:string; opening_balance:number }
type Tx = { id:string; account_id:string; kind:'income'|'expense'; amount:number; currency:string; category:string; description:string; occurred_on:string; debt_id?:string|null; debt_amount?:number|null }
type Transfer = { id:string; from_account_id:string; to_account_id:string; amount:number; to_amount?:number|null; currency:string; occurred_on:string; description:string }
type Recurring = { id:string; name:string; account_id:string; to_account_id?:string|null; kind:'expense'|'income'|'transfer'; currency:string; total_amount:number|null; regular_amount:number; final_amount:number|null; terms:number|null; start_date:string; period:string; category:string; description:string; completed_terms:number; debt_id?:string|null; from_debt?:boolean; next_amount?:number }
type Debt = { id:string; name:string; currency:string; original_amount:number; remaining_amount:number; interest_rate:number; regular_payment:number; final_payment:number|null; terms:number|null; start_date:string|null; period:string|null; notes:string; account_id?:string|null; completed_terms?:number }
type Page = 'Dashboard'|'Calendar'|'Accounts'|'Transactions'|'Debts'|'Recurring Payments'|'Reports'|'Settings'
const currencies = ['AUD','IDR','USD','NZD','EUR','GBP','SGD','MYR','JPY']
const envUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const siteUrl = window.location.origin+import.meta.env.BASE_URL
// Read before Supabase starts, because it clears these details from the address.
const linkInfo = new URLSearchParams(window.location.hash.slice(1))
const cameFromReset = linkInfo.get('type')==='recovery'
const linkFailed = linkInfo.has('error')
const supabase: SupabaseClient | null = envUrl && envKey ? createClient(envUrl, envKey) : null
// Dates are handled in the device's own time zone (never UTC), as YYYY-MM-DD.
const iso = (d:Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
const today = () => iso(new Date())
const plusDays = (date:string,n:number) => { const d=new Date(date+'T12:00:00'); d.setDate(d.getDate()+n); return iso(d) }
const niceDate = (date:string) => new Date(date+'T12:00:00').toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})
const plural = (n:number,one:string,many=one+'s') => `${n} ${n===1?one:many}`
const uid = () => crypto.randomUUID()
const money = (n:number,c:string) => new Intl.NumberFormat(undefined,{style:'currency',currency:c,maximumFractionDigits:c==='IDR'?0:2}).format(n || 0)
const periodDays:Record<string,number> = { daily:1, weekly:7, biweekly:14, every3weeks:21 }
// "days:28" means every 28 days.
const daysIn = (period:string) => periodDays[period] ?? (/^days:[1-9]\d{0,2}$/.test(period)?Number(period.slice(5)):0)
const periodMonths:Record<string,number> = { monthly:1, bimonthly:2, quarterly:3, sixmonthly:6, yearly:12 }
// Date of payment number `n` (0 = first). Always counted from the start date, so the 31st never drifts to the 28th.
const occurrence = (start:string, period:string, n:number) => {
  if (daysIn(period)) return plusDays(start, daysIn(period)*n)
  const d = new Date(start+'T12:00:00'), day = d.getDate()
  d.setDate(1); d.setMonth(d.getMonth()+(periodMonths[period]||12)*n)
  d.setDate(Math.min(day, new Date(d.getFullYear(),d.getMonth()+1,0).getDate()))
  return iso(d)
}
// Amount of payment number `n` (0 = first). Ongoing schedules (terms = null) have no final payment.
const paymentAmount = (r:Recurring, n:number) => {
  if (r.next_amount!=null && n===r.completed_terms) return r.next_amount
  if (r.terms==null || n!==r.terms-1) return Number(r.regular_amount)
  if (r.final_amount!=null) return Number(r.final_amount)
  return r.total_amount!=null ? Math.max(0,Number(r.total_amount)-Number(r.regular_amount)*(r.terms-1)) : Number(r.regular_amount)
}
const isFinished = (r:Recurring) => r.terms!=null && r.completed_terms>=r.terms
// The same schedule + payment number always gives the same transaction id, so a payment can never be recorded twice.
const paymentId = async (scheduleId:string, term:number) => {
  const h=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(scheduleId+':'+term)))].map(b=>b.toString(16).padStart(2,'0')).join('')
  return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`
}
const labels:Record<string,string> = {
  bank:'Bank', cash:'Cash', savings:'Savings', other:'Other', expense:'Expense', income:'Income', transfer:'Transfer between accounts',
  daily:'Daily', weekly:'Weekly', biweekly:'Every 2 weeks', every3weeks:'Every 3 weeks', monthly:'Monthly', bimonthly:'Every 2 months',
  quarterly:'Every 3 months', sixmonthly:'Every 6 months', yearly:'Yearly', auto:'Work it out for me', manual:'Enter it myself',
  custom:'Other number of days',
  ongoing:'Ongoing (no end date)', fixed:'Fixed number of payments'
}
const label = (v:string) => labels[v] ?? (v.startsWith('days:')?`Every ${plural(daysIn(v),'day')}`:v)
const needsUpdate = (n:number) => `Your database needs a small update first. In Supabase, open SQL Editor and run the file supabase/update-${n}.sql, then try again.`
const friendly = (e:{code?:string;message:string}) => {
  if (e.code==='PGRST204') return needsUpdate(/of 'debts'/.test(e.message)?5:/debt_/.test(e.message)?2:/to_account_id/.test(e.message)?3:1)
  if (e.code==='23514' && e.message.includes('recurring_payments_kind_check')) return needsUpdate(3)
  if (e.code==='23514' && e.message.includes('recurring_payments_period_check')) return needsUpdate(4)
  if (e.code==='23502' && e.message.includes('"terms"')) return needsUpdate(1)
  if (e.code==='42501') return 'Supabase refused permission. Run supabase/schema.sql in the Supabase SQL Editor, then try again.'
  if (/fetch|network/i.test(e.message)) return 'Could not reach the cloud. Check your internet connection and try again.'
  return 'Could not save: '+e.message
}
const shortMoney = (n:number) => new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(n || 0)
const commonCategories = { expense:['Rent','Food','Gas','Bills','Transport','Eating out','Health','Shopping','Entertainment','Insurance','Debt payment'], income:['Salary','Interest','Refund','Gift'] }
const tinyMoney = (n:number,c:string) => new Intl.NumberFormat('en',{style:'currency',currency:c,currencyDisplay:'narrowSymbol',notation:'compact',maximumFractionDigits:1}).format(n || 0).replace(/\s/g,'')
const blank = { accounts:[] as Account[], transactions:[] as Tx[], transfers:[] as Transfer[], recurring:[] as Recurring[], debts:[] as Debt[], baseCurrency:'AUD' }

export default function App() {
  const [user,setUser] = useState<any>(null)
  const [authReady,setAuthReady] = useState(false)
  const [email,setEmail] = useState('')
  const [password,setPassword] = useState('')
  const [authMode,setAuthMode] = useState<'in'|'up'|'forgot'>('in')
  const [resetting,setResetting] = useState(cameFromReset)
  const [data,setData] = useState(blank)
  const [page,setPage] = useState<Page>('Dashboard')
  const [modal,setModal] = useState('')
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState(linkFailed?'That email link has expired or was already used. Please request a new one.':'')
  const [month,setMonth] = useState(new Date(new Date().getFullYear(),new Date().getMonth(),1))
  const [selectedDate,setSelectedDate] = useState(today())
  const [mobileNav,setMobileNav] = useState(false)
  const [form,setForm] = useState<any>({})
  const [filter,setFilter] = useState('all')
  const [search,setSearch] = useState('')
  const [formError,setFormError] = useState('')
  const [sync,setSync] = useState<'loading'|'ok'|'error'>('loading')
  const [loaded,setLoaded] = useState(false)
  // Currencies in use, main one first. Rates are only fetched when there is more than one.
  const used = [...new Set([data.baseCurrency,...data.accounts.map(a=>a.currency),...data.debts.map(d=>d.currency),...data.recurring.map(r=>r.currency)])]
  const fx = useFx(currencies,loaded&&used.length>1)
  // A small "about" figure in the main currency, shown only beside amounts in another currency.
  const approx = (n:number,from:string,to=data.baseCurrency) => { const v=from===to||!n?null:fx?.convert(n,from,to); return v==null?'':about(v,to) }
  const approxTag = (n:number,from:string) => { const text=approx(n,from); return text?<small className="approx" title={`Estimate using the ${niceDate(fx!.date)} exchange rate`}>{text}</small>:null }

  useEffect(()=>{
    if (!supabase) { setAuthReady(true); return }
    const keep=(next:any)=>setUser((prev:any)=>prev?.id===next?.id?prev:next??null)
    supabase.auth.getSession().then(({data:{session}})=>{keep(session?.user);setAuthReady(true)})
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{if(event==='PASSWORD_RECOVERY')setResetting(true);keep(session?.user)})
    return ()=>subscription.unsubscribe()
  },[])
  useEffect(()=>{ setData(blank);setLoaded(false);setSync('loading');setModal(''); if(user) loadData() },[user])
  // Supabase returns at most 1,000 rows per request, so keep asking until everything has arrived.
  async function fetchAll(table:string) {
    const rows:any[]=[]
    for(;;){
      const {data:part,error}=await supabase!.from(table).select('*').order(table==='settings'?'user_id':'id').range(rows.length,rows.length+999)
      if(error)throw error
      rows.push(...part)
      if(part.length<1000)return rows
    }
  }
  async function loadData() {
    if(!supabase||!user)return false
    setSync('loading')
    try{
      const [a,t,tr,r,d,s]=await Promise.all(['accounts','transactions','transfers','recurring_payments','debts','settings'].map(fetchAll))
      setData({accounts:a,transactions:t,transfers:tr,recurring:r,debts:d,baseCurrency:s[0]?.base_currency||'AUD'})
      setLoaded(true);setSync('ok');return true
    }catch{setSync('error');return false}
  }
  const finish=async(message:string)=>{ setModal(''); setNotice(await loadData()?message:message+' The latest data could not be reloaded, so press the refresh button.') }
  async function save(table:string, row:any, message='Saved.') {
    if(!supabase||!user)return
    const {error}=await supabase.from(table).upsert({...row,user_id:user.id})
    if(error){setFormError(friendly(error));return}
    await finish(message)
  }
  async function remove(table:string,id:string,message:string) {
    if(!supabase||!user)return
    // If this entry came from "Mark as paid" or "Mark as sent", deleting it puts that payment back to unpaid.
    let paid:Recurring|undefined
    if(table==='transactions'||table==='transfers')for(const r of [...data.recurring,...debtSchedules(true)])if(r.completed_terms>0&&await paymentId(r.id,r.completed_terms)===id)paid=r
    if(!confirm(message+(paid?`\n\nThis will also mark the latest "${paid.name}" ${paid.kind==='transfer'?'transfer as not sent':'payment as unpaid'}.`:'')+'\n\nThis cannot be undone.'))return
    const {error}=await supabase.from(table).delete().eq('id',id)
    if(error){setNotice(friendly(error).replace('Could not save','Could not delete'));return}
    if(paid){
      const undo=await supabase.from(paid.from_debt?'debts':'recurring_payments').update({completed_terms:paid.completed_terms-1}).eq('id',paid.id)
      if(undo.error){await finish(`Deleted, but "${paid.name}" still counts this payment as paid.`);return}
    }
    await finish('Deleted.')
  }
  const removeAccount=(a:Account)=>{
    const tx=data.transactions.filter(x=>x.account_id===a.id).length, tr=data.transfers.filter(x=>x.from_account_id===a.id||x.to_account_id===a.id).length, rc=data.recurring.filter(x=>x.account_id===a.id||x.to_account_id===a.id).length
    const lost=[tx&&plural(tx,'transaction'),tr&&plural(tr,'transfer')+' (this also changes the balance of the other account)',rc&&plural(rc,'recurring schedule')].filter(Boolean), stops=data.debts.filter(d=>d.account_id===a.id).map(d=>d.name)
    remove('accounts',a.id,`Delete "${a.name}"?`+(lost.length?`\n\nThis also permanently deletes:\n- ${lost.join('\n- ')}`:'')+(stops.length?`\n\nThese debts are paid from it and will leave the calendar until you choose another account: ${stops.join(', ')}`:''))
  }
  async function signIn(e:React.FormEvent) {
    e.preventDefault(); if(!supabase||busy)return
    setBusy(true);setNotice('')
    const {error}=authMode==='in'?await supabase.auth.signInWithPassword({email,password})
      :authMode==='up'?await supabase.auth.signUp({email,password,options:{emailRedirectTo:siteUrl}})
      :await supabase.auth.resetPasswordForEmail(email,{redirectTo:siteUrl})
    setBusy(false);if(!error)setPassword('')
    setNotice(error?(error.status===429?'Too many emails were sent recently. Please wait an hour and try again.':error.message):authMode==='in'?'':authMode==='up'?'Check your email to confirm your account.':'If that email has an account, a reset link is on its way. Check your spam folder too.')
  }
  async function setNewPassword(e:React.FormEvent) {
    e.preventDefault(); if(!supabase||busy)return
    setBusy(true);setNotice('')
    const {error}=await supabase.auth.updateUser({password})
    setBusy(false)
    if(error){setNotice(error.message);return}
    setPassword('');setResetting(false);setNotice('Your password has been changed.')
  }
  const accountBalance = (a:Account, through=today()) => {
    let v=Number(a.opening_balance)
    data.transactions.filter(x=>x.account_id===a.id&&x.occurred_on<=through).forEach(x=>v+=x.kind==='income'?Number(x.amount):-Number(x.amount))
    data.transfers.filter(x=>x.occurred_on<=through).forEach(x=>{if(x.from_account_id===a.id)v-=Number(x.amount);if(x.to_account_id===a.id)v+=Number(x.to_amount??x.amount)})
    return v
  }
  const now=today()
  const monthEnd=iso(new Date(month.getFullYear(),month.getMonth()+1,0))
  const horizon=[plusDays(now,366),monthEnd].sort()[1]
  // Every unpaid payment up to the horizon. `due` is when it hits the forecast: overdue payments count from today.
  // Payments linked to a debt come off its stored balance, so editing or deleting one always keeps the debt right.
  const cents=(n:number)=>Math.round(n*100)/100
  const debtPaid=(id:string,through=now)=>data.transactions.filter(t=>t.debt_id===id&&t.occurred_on<=through).reduce((s,t)=>s+Number(t.debt_amount||0),0)
  const debtLeft=(d:Debt,through=now)=>Math.max(0,cents(Number(d.remaining_amount)-debtPaid(d.id,through)))
  const debtOf=(id?:string|null)=>id?data.debts.find(d=>d.id===id):undefined
  // A recurring payment that already pays this debt. While it exists it is used instead, so nothing shows twice.
  const debtRecurring=(d:Debt)=>data.recurring.find(r=>r.debt_id===d.id&&r.kind==='expense'&&!isFinished(r))
  // A debt with an account, a payment amount and a first date acts as its own schedule.
  const debtSchedule=(d:Debt):Recurring|null=>{
    if(!d.account_id||!d.start_date||!d.period||!(Number(d.regular_payment)>0))return null
    const s:Recurring={id:d.id,name:d.name,account_id:d.account_id,kind:'expense',currency:d.currency,total_amount:null,regular_amount:Number(d.regular_payment),final_amount:d.final_payment,terms:d.terms,start_date:d.start_date,period:d.period,category:'Debt payment',description:'',completed_terms:d.completed_terms||0,debt_id:d.id,from_debt:true}
    return {...s,next_amount:debtCapped(d)?Math.min(paymentAmount(s,s.completed_terms),debtLeft(d,'9999')):undefined}
  }
  // Payments stop when nothing is left. With interest and a set number of payments, the plan itself decides.
  const debtCapped=(d:Debt)=>d.terms==null||!Number(d.interest_rate)
  const debtSchedules=(all=false)=>data.debts.filter(d=>all||(debtLeft(d,'9999')>0&&!debtRecurring(d))).map(debtSchedule).filter((r):r is Recurring=>!!r)
  const upcoming = useMemo(()=>{
    const list:any[]=[]
    const schedules=[...data.recurring,...debtSchedules()]
    schedules.forEach(r=>{
      const debt=r.from_debt?debtOf(r.debt_id):undefined
      let left=debt&&debtCapped(debt)?debtLeft(debt,'9999'):Infinity
      for(let i=r.completed_terms;r.terms==null||i<r.terms;i++){
        const date=occurrence(r.start_date,r.period,i)
        if(date>horizon||left<=0)break
        const amount=cents(Math.min(paymentAmount(r,i),left)); left=cents(left-amount)
        list.push({id:r.id+'-'+i,schedule:r,date,due:date<now?now:date,overdue:date<now,next:i===r.completed_terms,amount,currency:r.currency,kind:r.kind,account_id:r.account_id,name:r.name,category:r.category,count:r.terms==null?`Payment ${i+1}`:`${i+1} of ${r.terms}`})
      }
    })
    return list.sort((a,b)=>a.date.localeCompare(b.date))
  },[data.recurring,data.debts,data.transactions,horizon,now])
  const next30=upcoming.filter(x=>x.kind==='expense'&&x.due<=plusDays(now,30))
  const overdue=upcoming.filter(x=>x.overdue)
  // How one scheduled item changes the money held in currency `c`. Money received in another currency is an estimate.
  const currencyOf=(id?:string|null)=>data.accounts.find(a=>a.id===id)?.currency
  const flow=(x:any,c:string)=>{
    if(x.kind!=='transfer')return x.currency===c&&currencyOf(x.account_id)===c?(x.kind==='income'?1:-1)*x.amount:0
    const out=currencyOf(x.account_id), into=currencyOf(x.schedule.to_account_id)
    return (out===c?-x.amount:0)+(into===c?(out===c?x.amount:fx?.convert(x.amount,x.currency,c)??0):0)
  }
  const held=(c:string,date=now)=>data.accounts.filter(a=>a.currency===c).reduce((sum,a)=>sum+accountBalance(a,date),0)
  const daily=(date:string,c=data.baseCurrency)=>held(c,date)+upcoming.filter(x=>x.due<=date).reduce((sum,x)=>sum+flow(x,c),0)
  const totalNow = data.accounts.filter(a=>a.currency===data.baseCurrency).reduce((sum,a)=>sum+accountBalance(a),0)
  const totalDebt = data.debts.filter(d=>d.currency===data.baseCurrency).reduce((sum,d)=>sum+debtLeft(d),0)
  const currencyBalances = [...new Set(data.accounts.map(a=>a.currency))].map(c=>({currency:c,balance:data.accounts.filter(a=>a.currency===c).reduce((sum,a)=>sum+accountBalance(a),0)}))
  const debtCurrencies = [...new Set(data.debts.map(d=>d.currency))].map(c=>({currency:c,balance:data.debts.filter(d=>d.currency===c).reduce((sum,d)=>sum+debtLeft(d),0)}))
  const selectedEvents=upcoming.filter(x=>x.date===selectedDate)
  const recorded=data.transactions.filter(t=>t.occurred_on===selectedDate)
  const moved=data.transfers.filter(t=>t.occurred_on===selectedDate)
  const monthEvents=upcoming.filter(x=>x.date.slice(0,7)===monthEnd.slice(0,7))
  // Scheduled items already paid, received or sent stay on the calendar with a tick.
  const scheduleNames=new Set(data.recurring.map(r=>r.name))
  const ticked=[...data.transactions.filter(t=>t.debt_id||scheduleNames.has(t.description)).map(t=>({id:t.id,date:t.occurred_on,name:t.description,amount:Number(t.amount),currency:t.currency})),...data.transfers.filter(t=>scheduleNames.has(t.description)).map(t=>({id:t.id,date:t.occurred_on,name:t.description,amount:Number(t.amount),currency:t.currency}))]
  const monthTotal=(kind:string)=>used.map(c=>[c,monthEvents.filter(x=>x.kind===kind&&x.currency===c).reduce((s,x)=>s+x.amount,0)] as const).filter(([,n])=>n>0).map(([c,n])=>money(n,c)).join(' and ')
  const nav=[['Dashboard',LayoutDashboard],['Calendar',CalendarDays],['Accounts',Wallet],['Transactions',ArrowLeftRight],['Debts',CreditCard],['Recurring Payments',Repeat2],['Reports',ChartNoAxesCombined],['Settings',Settings]] as const
  const accountOf=(id:string)=>data.accounts.find(a=>a.id===id)
  const open=(kind:string,initial:any={})=>{
    const needs=kind==='transfer'?2:['transaction','recurring','debtpay'].includes(kind)?1:0
    if(data.accounts.length<needs){setNotice(needs===2?'You need at least two accounts to make a transfer.':'Add an account first, then you can record this.');kind='account';initial={}}
    // Everything a form shows is stored from the start, so what you see is always what gets saved.
    const first=data.accounts[0], base={id:uid(),currency:data.baseCurrency}
    const defaults:any={
      account:{...base,kind:'bank'},
      transaction:{id:uid(),kind:'expense',account_id:first?.id,occurred_on:today()},
      transfer:{id:uid(),from_account_id:first?.id,to_account_id:data.accounts[1]?.id,occurred_on:today()},
      recurring:{id:uid(),kind:'expense',account_id:first?.id,currency:first?.currency,period:'monthly',duration:'ongoing',terms:12,start_date:today(),final_mode:'auto'},
      debt:{...base,period:'monthly',account_id:accountFor(data.baseCurrency)},
      pay:{},
      debtpay:{id:uid(),occurred_on:today()}
    }
    setFormError('');setForm({...defaults[kind],...initial});setModal(kind)
  }
  const openPay=(r:Recurring)=>{
    const date=occurrence(r.start_date,r.period,r.completed_terms), same=accountOf(r.account_id)?.currency===r.currency, debt=debtOf(r.debt_id), due=paymentAmount(r,r.completed_terms)
    open('pay',{schedule:r,amount:same?due:'',occurred_on:date<today()?date:today(),...(r.kind==='transfer'?{from_account_id:r.account_id,to_account_id:r.to_account_id}:{}),...(debt&&r.kind!=='transfer'?{debt_id:debt.id,debt_amount:debt.currency===r.currency?Math.min(due,debtLeft(debt,'9999')):''}:{})})
  }
  const accountFor=(currency:string)=>data.accounts.find(a=>a.currency===currency)?.id||''
  const editDebt=(d:Debt,schedule=false)=>{
    const days=d.period?.startsWith('days:')&&d.period!=='days:28', period=d.period||'monthly'
    // "Remaining today" already takes earlier payments into account, so a debt getting its first schedule starts from the next date.
    let made=d.completed_terms||0
    if(!d.account_id&&!made&&d.start_date)while(made<5000&&(d.terms==null||made<d.terms)&&occurrence(d.start_date,period,made)<today())made++
    open('debt',{...d,remaining_amount:debtLeft(d),account_id:d.account_id||(schedule?accountFor(d.currency)||data.accounts[0]?.id||'':''),completed_terms:made,...(days?{period:'custom',custom_days:daysIn(period)}:{period}),editing:true})
  }
  // Moves a linked recurring payment into the debt itself, then removes the recurring one.
  const moveIntoDebt=async(d:Debt,r:Recurring)=>{
    if(!supabase||!confirm(`Move "${r.name}" into the debt "${d.name}"?\n\nThe dates, amount and account stay the same. It will leave Recurring Payments and be managed from Debts. Payments you already recorded are kept.`))return
    const {error}=await supabase.from('debts').update({account_id:r.account_id,completed_terms:r.completed_terms,regular_payment:r.regular_amount,final_payment:r.terms==null?null:paymentAmount(r,r.terms-1),terms:r.terms,start_date:r.start_date,period:r.period}).eq('id',d.id)
    if(error){setNotice(friendly(error));return}
    const gone=await supabase.from('recurring_payments').delete().eq('id',r.id)
    await finish(gone.error?'The debt has its schedule, but the old recurring payment could not be removed. Please delete it in Recurring Payments.':'Moved. This debt now has its own schedule.')
  }
  const openDebtPay=(d:Debt)=>{
    const last=d.account_id?undefined:data.transactions.filter(t=>t.debt_id===d.id).sort((a,b)=>b.occurred_on.localeCompare(a.occurred_on))[0]
    // Start with the account that paid this debt last time.
    const account=accountOf(d.account_id||last?.account_id||'')||data.accounts.find(a=>a.currency===d.currency)||data.accounts[0], usual=Math.min(Number(d.regular_payment)||0,debtLeft(d,'9999'))||''
    open('debtpay',{debt_id:d.id,account_id:account?.id,amount:account?.currency===d.currency?usual:'',debt_amount:usual})
  }
  const editRecurring=(r:Recurring)=>{
    const byTotal=r.terms!=null&&r.total_amount!=null?cents(Number(r.total_amount)-Number(r.regular_amount)*(r.terms-1)):null
    open('recurring',{...r,...(r.period.startsWith('days:')&&r.period!=='days:28'?{period:'custom',custom_days:daysIn(r.period)}:{}),editing:true,duration:r.terms==null?'ongoing':'fixed',terms:r.terms??12,final_mode:r.final_amount==null||Number(r.final_amount)===byTotal?'auto':'manual'})
  }
  const editButton=(name:string,action:()=>void)=><button className="icon-btn" title="Edit" aria-label={`Edit ${name}`} onClick={action}><Pencil size={15}/></button>
  // An account's currency is fixed once it has entries, because their amounts are in that currency.
  const accountInUse=(id:string)=>data.transactions.some(t=>t.account_id===id)||data.transfers.some(t=>t.from_account_id===id||t.to_account_id===id)||data.recurring.some(r=>r.account_id===id||r.to_account_id===id)
  const debtInUse=(id:string)=>data.transactions.some(t=>t.debt_id===id)||data.recurring.some(r=>r.debt_id===id)
  // Suggest categories already in use, and reuse their spelling so "groceries" and "Groceries" stay one category.
  const categoryList=(()=>{const seen=new Map<string,string>();[...data.transactions.filter(t=>t.kind===form.kind).map(t=>t.category),...data.recurring.filter(r=>r.kind===form.kind).map(r=>r.category),...(commonCategories[form.kind as 'expense'|'income']||[])].forEach(c=>{const k=c.trim().toLowerCase();if(k&&!seen.has(k))seen.set(k,c.trim())});return [...seen.values()].sort((a,b)=>a.localeCompare(b))})()
  const tidyCategory=(fallback:string)=>{const typed=form.category?.trim();return !typed?fallback:categoryList.find(c=>c.toLowerCase()===typed.toLowerCase())??typed}
  // A real list on every device. Phones do not show a list for a text box with suggestions.
  const categoryField=()=>{
    const typed=(form.category??'').trim(), match=categoryList.find(c=>c.toLowerCase()===typed.toLowerCase())
    if(form.newCategory)return <div><label className="field">New category<input autoFocus autoComplete="off" placeholder="e.g. Pets" value={form.category??''} onChange={e=>setForm({...form,category:e.target.value})}/></label><button type="button" className="link-btn back-to-list" onClick={()=>setForm({...form,newCategory:false,category:''})}>Choose from the list instead</button></div>
    return <label className="field">Category<select value={match??typed} onChange={e=>setForm({...form,...(e.target.value==='__new'?{newCategory:true,category:''}:{category:e.target.value})})}><option value="">Choose a category</option>{typed&&!match&&<option value={typed}>{typed}</option>}{categoryList.map(c=><option key={c} value={c}>{c}</option>)}<option value="__new">Add a new category…</option></select></label>
  }
  const linkedDebt=['transaction','pay','debtpay'].includes(modal)?debtOf(form.debt_id):undefined
  const payAccount=accountOf(modal==='pay'?form.schedule?.account_id:form.account_id)
  const debtFields=()=>linkedDebt&&<>{withHint(field(`Taken off the debt (${linkedDebt.currency})`,'debt_amount','number','0.00'),estimate('debt_amount',num('amount'),payAccount?.currency,linkedDebt.currency,debtRoom()))}<div className="calculation-preview">{linkedDebt.name}: {money(debtRoom(),linkedDebt.currency)} left before this payment, <b>{money(Math.max(0,cents(debtRoom()-(num('debt_amount')||0))),linkedDebt.currency)}</b> after. If part of the payment is interest or fees, lower the amount taken off.</div></>
  // What is still owed, ignoring the payment being edited.
  const debtRoom=()=>linkedDebt?cents(debtLeft(linkedDebt,'9999')+(form.editing?Number(data.transactions.find(t=>t.id===form.id)?.debt_amount||0):0)):0
  // Under an amount in another currency: an estimate from the matching amount, with a button to use it.
  const estimate=(key:string,n:number|null,fromC?:string,toC?:string,most=Infinity)=>{
    const v=n&&fromC&&toC&&fromC!==toC?fx?.convert(n,fromC,toC):null
    if(v==null)return null
    const guess=roundEstimate(v,toC!), value=Math.min(guess,most)
    return <div className="estimate"><span>{about(guess,toC!)} for {money(n!,fromC!)}</span>{num(key)!==value&&<button type="button" className="link-btn" onClick={()=>setForm({...form,[key]:value,...(key==='debt_amount'?{debtTouched:true}:{})})}>Use this</button>}</div>
  }
  const withHint=(input:React.ReactNode,hint:React.ReactNode)=>hint?<div>{input}{hint}</div>:input
  const field=(text:string,key:string,type='text',placeholder='')=><label className="field">{text}<input type={type} {...(type==='number'?{inputMode:'decimal' as const,step:'any'}:{})} placeholder={placeholder} value={form[key]??''} onChange={e=>setForm({...form,[key]:e.target.value,...(key==='debt_amount'?{debtTouched:true}:key==='amount'&&linkedDebt&&!form.debtTouched&&!form.editing&&linkedDebt.currency===payAccount?.currency?{debt_amount:e.target.value}:{})})}/></label>
  // Changing to an account in another currency clears the amount, so rupiah can never be saved as dollars.
  const otherCurrency=(key:string,id:string)=>{
    const next=accountOf(id)?.currency
    if(!next||!key.endsWith('account_id')||next===accountOf(form[key])?.currency)return {}
    if(modal==='transfer')return key==='from_account_id'?{amount:''}:{to_amount:''}
    if(modal==='debtpay')return {amount:next===linkedDebt?.currency?form.debt_amount:''}
    return modal==='transaction'?{amount:''}:{}
  }
  const selectField=(text:string,key:string,options:string[],show:(v:string)=>string=label) => <label className="field">{text}<select value={form[key]??options[0]} onChange={e=>setForm({...form,[key]:e.target.value,...(modal==='recurring'&&key==='account_id'?{currency:accountOf(e.target.value)?.currency,...(form.to_account_id===e.target.value?{to_account_id:otherOf(e.target.value)}:{})}:{}),...(modal==='recurring'&&key==='kind'&&e.target.value==='transfer'?{currency:accountOf(form.account_id)?.currency,to_account_id:form.to_account_id||otherOf(form.account_id)}:{}),...otherCurrency(key,e.target.value),...(modal==='debt'&&key==='currency'?{account_id:accountFor(e.target.value)}:{})})}>{options.map(o=><option key={o} value={o}>{show(o)}</option>)}</select></label>
  const accountOptions=data.accounts.map(a=>a.id)
  const accountName=(id:string)=>accountOf(id)?.name||'Unknown account'
  const accountLabel=(id:string)=>`${accountName(id)} (${accountOf(id)?.currency})`
  const otherOf=(id?:string)=>(data.accounts.find(a=>a.id!==id&&a.currency!==accountOf(id||'')?.currency)||data.accounts.find(a=>a.id!==id))?.id
  const route=(r:{account_id:string;to_account_id?:string|null})=>r.to_account_id?`${accountName(r.account_id)} → ${accountName(r.to_account_id)}`:accountName(r.account_id)
  const sign=(kind:string)=>kind==='expense'?'−':kind==='income'?'+':''
  const tone=(kind:string)=>kind==='expense'?'negative':kind==='income'?'positive':'neutral'
  const where=(x:any)=>x.kind==='transfer'?route(x.schedule):`${x.kind==='expense'?'Pay from':'Goes into'} ${accountName(x.account_id)}`
  const eventAmount=(x:any)=>{const into=x.kind==='transfer'?accountOf(x.schedule.to_account_id)?.currency:undefined;return <>{sign(x.kind)}{money(x.amount,x.currency)}{into?into!==x.currency&&<small className="approx">{approx(x.amount,x.currency,into)}</small>:approxTag(x.amount,x.currency)}</>}
  const kindIcon=(kind:string)=>kind==='income'?<ArrowDownLeft/>:kind==='expense'?<ArrowUpRight/>:<ArrowLeftRight/>
  const planTransfer=()=>{const start=(data.accounts.find(a=>a.currency===data.baseCurrency)||data.accounts[0]);if(data.accounts.length<2){open('transfer');return};open('recurring',{kind:'transfer',account_id:start.id,to_account_id:otherOf(start.id),currency:start.currency})}
  const payButton=(r:Recurring)=><button className="pay-btn" onClick={()=>openPay(r)}><Check size={13}/>{r.kind==='income'?'Mark received':r.kind==='transfer'?'Mark as sent':'Mark as paid'}</button>
  const num=(key:string)=>form[key]===''||form[key]==null?null:Number(form[key])
  const from=accountOf(form.from_account_id), to=accountOf(form.to_account_id)
  const sending=modal==='transfer'||(modal==='pay'&&form.schedule?.kind==='transfer')
  const crossCurrency=sending&&!!from&&!!to&&from.currency!==to.currency
  const planned=modal==='recurring'&&form.kind==='transfer'
  const terms=modal==='debt'||form.duration==='fixed'?num('terms'):null
  const autoFinal=()=>{const total=num('total_amount'),regular=num('regular_amount')||0;return total==null?regular:Math.round((total-regular*((terms||1)-1))*100)/100}
  // Payments of a new schedule that were due before today and have not been entered as already paid.
  const repeat=form.period==='custom'?`days:${num('custom_days')}`:form.period||'', repeatOk=!!(daysIn(repeat)||periodMonths[repeat])
  const missed=()=>{let n=0;if(form.start_date&&repeatOk)while(n<5000&&(terms==null||n<terms)&&occurrence(form.start_date,repeat,n)<today())n++;return Math.max(0,n-(num('completed_terms')||0))}
  const missedNote=()=>{const n=missed();return n>0&&<div className="warning wide-field">{plural(n,'payment')} will show as overdue because the first date is in the past. <button type="button" className="link-btn" onClick={()=>setForm({...form,completed_terms:n+(num('completed_terms')||0)})}>I have already paid {n===1?'it':'them'}</button></div>}
  // The payment line on a debt: what is due next, or how to get it onto the calendar.
  const debtPlan=(d:Debt)=>{
    if(!debtLeft(d))return <div><small className="positive">Paid off</small></div>
    const record=(text:string)=><button className="pay-btn plain" onClick={()=>openDebtPay(d)}><Plus size={13}/>{text}</button>
    const linked=debtRecurring(d), plan=linked||debtSchedule(d)
    if(!plan)return <><div className="debt-next muted">Not in your calendar yet. Choose the account you pay it from and the payment dates.</div><div className="debt-actions"><button className="pay-btn" onClick={()=>editDebt(d,true)}><CalendarDays size={13}/>Schedule payments</button>{record('Record a payment')}</div></>
    const made=`${plan.completed_terms}${plan.terms==null?'':' of '+plan.terms} paid`
    if(isFinished(plan))return <><div className="debt-next muted">All {plan.terms} scheduled payments are done, but {money(debtLeft(d),d.currency)} is still left.</div><div className="debt-actions">{record('Record a payment')}</div></>
    const date=occurrence(plan.start_date,plan.period,plan.completed_terms)
    return <><div className="debt-next">{date<now&&<em className="overdue">Overdue</em>}Next: <b>{money(paymentAmount(plan,plan.completed_terms),plan.currency)}</b> on <b>{niceDate(date)}</b><small>{label(plan.period)} from {accountName(plan.account_id)} · {made}</small></div><div className="debt-actions">{payButton(plan)}{record('Extra payment')}</div>{linked&&<small className="debt-linked">Scheduled by the recurring payment "{linked.name}".{linked.currency===d.currency&&<button className="link-btn" onClick={()=>moveIntoDebt(d,linked)}>Manage it here instead</button>}</small>}</>
  }
  const problem=():string=>{
    const positive=(key:string)=>(num(key)||0)>0, whole=(key:string)=>Number.isInteger(num(key))
    if(['account','recurring','debt'].includes(modal)&&!planned&&!form.name?.trim())return 'Please enter a name.'
    if(['transaction','transfer','pay','debtpay'].includes(modal)){
      if(!positive('amount'))return 'Please enter an amount above 0.'
      if(!form.occurred_on)return 'Please choose a date.'
    }
    if(linkedDebt){
      if(num('debt_amount')==null||num('debt_amount')!<0)return 'Please enter how much came off the debt (0 if none).'
      if(num('debt_amount')!>debtRoom())return `Only ${money(debtRoom(),linkedDebt.currency)} is left on this debt. Lower the amount taken off.`
    }
    if(sending){
      if(form.from_account_id===form.to_account_id)return 'Please choose two different accounts.'
      if(crossCurrency&&!positive('to_amount'))return `Please enter how much ${to!.currency} arrived in ${to!.name}.`
    }
    if(modal==='recurring'){
      if(planned&&form.account_id===form.to_account_id)return 'Please choose two different accounts.'
      if(!positive('regular_amount'))return 'Please enter a payment amount above 0.'
      if(!repeatOk)return 'Please enter a whole number of days, from 1 to 999.'
      if(!form.start_date)return 'Please choose the first payment date.'
      if(num('completed_terms')!=null&&(!whole('completed_terms')||num('completed_terms')!<0))return 'Payments already made must be a whole number.'
      if(form.duration==='fixed'){
        if(!whole('terms')||terms!<1)return 'Please enter how many payments there are in total.'
        if((num('completed_terms')||0)>terms!)return 'Payments already made cannot be more than the number of payments.'
        if(form.final_mode==='manual'&&(num('final_amount')==null||num('final_amount')!<0))return 'Please enter the final payment amount.'
        if(form.final_mode!=='manual'&&autoFinal()<0)return 'The regular payments already add up to more than the total amount.'
      }
    }
    if(modal==='debt'&&form.account_id){
      if(!positive('regular_payment'))return 'Please enter the regular payment, or choose "Do not schedule payments".'
      if(!repeatOk)return 'Please enter a whole number of days, from 1 to 999.'
      if(!form.start_date)return 'Please choose the first payment date, or choose "Do not schedule payments".'
      if(num('completed_terms')!=null&&(!whole('completed_terms')||num('completed_terms')!<0))return 'Payments already made must be a whole number.'
      if(terms!=null&&(num('completed_terms')||0)>terms)return 'Payments already made cannot be more than the number of payments.'
    }
    if(modal==='debt'){
      if(!positive('original_amount'))return 'Please enter the original amount.'
      if(num('remaining_amount')==null||num('remaining_amount')!<0)return 'Please enter the remaining amount (0 if it is paid off).'
      if(num('terms')!=null&&(!whole('terms')||num('terms')!<1))return 'Number of payments must be a whole number.'
    }
    return ''
  }
  // Only sent when used, so everything else still saves if update-2.sql has not been run yet.
  const debtPart=()=>linkedDebt?{debt_id:linkedDebt.id,debt_amount:num('debt_amount')}:{}
  const recordPayment=async()=>{
    const r=form.schedule as Recurring, term=r.completed_terms+1
    const added=r.kind==='transfer'
      ?await supabase!.from('transfers').upsert({id:await paymentId(r.id,term),user_id:user.id,from_account_id:r.account_id,to_account_id:r.to_account_id,amount:num('amount'),currency:from!.currency,occurred_on:form.occurred_on,description:r.name,...(crossCurrency?{to_amount:num('to_amount')}:{})})
      :await supabase!.from('transactions').upsert({id:await paymentId(r.id,term),user_id:user.id,account_id:r.account_id,kind:r.kind,amount:num('amount'),currency:accountOf(r.account_id)?.currency||r.currency,category:r.category,description:r.name,occurred_on:form.occurred_on,...debtPart()})
    if(added.error){setFormError(friendly(added.error));return}
    const moved=await supabase!.from(r.from_debt?'debts':'recurring_payments').update({completed_terms:term}).eq('id',r.id)
    if(moved.error){setFormError('The entry was saved but the schedule was not updated. Press Save again to finish (it will not be recorded twice).');return}
    await finish(`${r.name} recorded.`)
  }
  const modalSave=async()=>{
    if(busy)return
    const issue=problem(); setFormError(issue); if(issue)return
    setBusy(true)
    try{
      const f=form
      if(modal==='account')await save('accounts',{id:f.id,name:f.name.trim(),kind:f.kind,currency:f.currency,opening_balance:num('opening_balance')||0})
      if(modal==='transaction')await save('transactions',{id:f.id,account_id:f.account_id,kind:f.kind,amount:num('amount'),currency:accountOf(f.account_id)!.currency,category:tidyCategory('General'),description:f.description?.trim()||'',occurred_on:f.occurred_on,...debtPart()})
      if(modal==='debtpay')await save('transactions',{id:f.id,account_id:f.account_id,kind:'expense',amount:num('amount'),currency:payAccount!.currency,category:'Debt payment',description:linkedDebt!.name,occurred_on:f.occurred_on,...debtPart()},'Payment recorded.')
      if(modal==='transfer')await save('transfers',{id:f.id,from_account_id:f.from_account_id,to_account_id:f.to_account_id,amount:num('amount'),currency:from!.currency,occurred_on:f.occurred_on,description:f.description?.trim()||'',...(crossCurrency?{to_amount:num('to_amount')}:f.to_amount!=null?{to_amount:null}:{})})
      if(modal==='recurring'){
        const fixed=f.duration==='fixed', total=fixed?num('total_amount'):null
        await save('recurring_payments',{id:f.id,name:f.name?.trim()||`Transfer to ${accountName(f.to_account_id)}`,...(planned?{to_account_id:f.to_account_id}:f.to_account_id&&f.editing?{to_account_id:null}:{}),account_id:f.account_id,kind:f.kind,currency:f.currency,total_amount:total,regular_amount:num('regular_amount'),final_amount:!fixed?null:f.final_mode==='manual'?num('final_amount'):total==null?null:autoFinal(),terms:fixed?terms:null,start_date:f.start_date,period:repeat,category:planned?'Transfer':tidyCategory('Bills'),description:f.description||'',completed_terms:num('completed_terms')||0,...(f.debt_id&&f.kind==='expense'?{debt_id:f.debt_id}:f.editing&&f.debt_id!==undefined?{debt_id:null}:{})})
      }
      if(modal==='debt')await save('debts',{id:f.id,name:f.name.trim(),currency:f.currency,original_amount:num('original_amount'),remaining_amount:cents(num('remaining_amount')!+(f.editing?debtPaid(f.id):0)),interest_rate:num('interest_rate')||0,regular_payment:num('regular_payment')||0,final_payment:num('final_payment'),terms:num('terms'),start_date:f.start_date||null,period:repeatOk?repeat:'monthly',notes:f.notes||'',...(f.account_id?{account_id:f.account_id,completed_terms:num('completed_terms')||0}:f.editing&&data.debts.find(d=>d.id===f.id)?.account_id?{account_id:null}:{})})
      if(modal==='pay')await recordPayment()
    }catch(e:any){setFormError(friendly({message:String(e?.message||e)}))}finally{setBusy(false)}
  }
  const syncText=sync==='ok'?'Synced':sync==='loading'?'Syncing…':'Not synced', SyncIcon=sync==='error'?CloudOff:Cloud
  const exportData=()=>{const blob=new Blob([JSON.stringify({exported_at:new Date().toISOString(),...data},null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`finance-tracker-backup-${today()}.json`;a.click();URL.revokeObjectURL(a.href)}
  async function importData(e:React.ChangeEvent<HTMLInputElement>) {
    const input=e.target, file=input.files?.[0]
    if(!file||!supabase||!user||busy)return
    setBusy(true);setNotice('')
    let started=false
    try{
      const backup=readBackup(await file.text(),currencies)
      if(!confirm(`Restore this backup?\n\nIt contains:\n${backup.counts}\n\nThese entries go back to how they were in the backup, replacing any changes you made to them since. Anything you added since the backup is kept.`))return
      started=true
      for(const {table,rows} of backup.tables)for(let i=0;i<rows.length;i+=500){
        const {error}=await supabase.from(table).upsert(rows.slice(i,i+500).map(r=>({...r,user_id:user.id})))
        if(error)throw new Error(friendly(error))
      }
      if(backup.baseCurrency){const {error}=await supabase.from('settings').upsert({user_id:user.id,base_currency:backup.baseCurrency});if(error)throw new Error(friendly(error))}
      await finish('Backup restored.')
    }catch(err:any){
      const why=String(err?.message||err)
      if(started){await loadData();setNotice(`The restore stopped partway. ${why} You can safely choose the same file again to finish.`)}else setNotice(why)
    }finally{input.value='';setBusy(false)}
  }
  if(!authReady)return <div className="center">Loading finance tracker…</div>
  if(!supabase)return <div className="auth-wrap"><div className="auth-card"><div className="brand-mark">L</div><h1>Ledgerly</h1><p className="muted">Your personal finance and cash-flow forecast.</p><div className="warning">Supabase is not configured yet. Add your project URL and anon key to the GitHub Actions repository secrets. Follow the README setup guide.</div><p className="muted small">This build uses Supabase for secure cross-device synchronisation. Your data is not stored in GitHub.</p></div></div>
  if(user&&resetting)return <div className="auth-wrap"><form className="auth-card" onSubmit={setNewPassword}><div className="brand-mark">L</div><h1>New password</h1><p className="muted">Choose a new password for {user.email}.</p><label className="field">New password<input type="password" autoComplete="new-password" minLength={6} required value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="primary full" disabled={busy}>{busy?'Saving…':'Save password'}</button>{notice&&<p className="small" role="alert">{notice}</p>}</form></div>
  const switchAuth=(mode:'in'|'up'|'forgot')=>{setAuthMode(mode);setNotice('')}
  if(!user)return <div className="auth-wrap"><form className="auth-card" onSubmit={signIn}><div className="brand-mark">L</div><h1>Ledgerly</h1><p className="muted">{authMode==='forgot'?'Enter your email and we will send you a link to choose a new password.':'Sign in to access your synced finances.'}</p><label className="field">Email<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>{authMode!=='forgot'&&<label className="field">Password<input type="password" autoComplete={authMode==='in'?'current-password':'new-password'} minLength={6} required value={password} onChange={e=>setPassword(e.target.value)}/></label>}<button className="primary full" disabled={busy}>{busy?'Please wait…':authMode==='in'?'Sign in':authMode==='up'?'Create account':'Send reset link'}</button>{authMode==='in'&&<button type="button" className="text-button" onClick={()=>switchAuth('forgot')}>Forgot password?</button>}<button type="button" className="text-button" onClick={()=>switchAuth(authMode==='in'?'up':'in')}>{authMode==='in'?'Create a new account':'Back to sign in'}</button>{notice&&<p className="small" role="alert">{notice}</p>}</form></div>
  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav?'show':''}`}><div className="brand"><div className="brand-mark">L</div><div><b>Ledgerly</b><small>PERSONAL FINANCE</small></div><button className="close-nav" onClick={()=>setMobileNav(false)}><X size={18}/></button></div><div className="nav-label">WORKSPACE</div>{nav.map(([name,Icon])=><button key={name} className={`nav-item ${page===name?'active':''}`} onClick={()=>{setPage(name);setMobileNav(false)}}><Icon size={18}/>{name}</button>)}<div className="sidebar-bottom"><div className={`sync-state ${sync}`}><SyncIcon size={16}/><span>{syncText}</span></div><button className="nav-item" onClick={()=>supabase.auth.signOut()}><LogOut size={18}/>Sign out</button></div></aside>
    <main className="main"><header className="topbar"><button className="hamburger" aria-label="Open menu" onClick={()=>setMobileNav(true)}><Menu/></button><div><div className="eyebrow">PERSONAL FINANCE</div><h2>{page}</h2></div><div className="top-actions"><span className={`sync-pill ${sync}`}><SyncIcon size={15}/> {syncText}</span><button className="icon-btn" title="Refresh" aria-label="Refresh" onClick={()=>loadData()}><RefreshCw size={17}/></button><button className="primary" disabled={!loaded} onClick={()=>open('transaction')}><Plus size={16}/> Add transaction</button></div></header>
    {notice&&<div className="notice" onClick={()=>setNotice('')}>{notice} <X size={14}/></div>}
    {sync==='error'&&<div className="notice problem"><span>{loaded?'Could not refresh. You may be looking at older data.':'Could not load your data, so nothing is shown. Your saved data has not been changed.'}</span><button className="link-btn" onClick={()=>loadData()}>Try again</button></div>}
    {!loaded&&sync==='loading'&&<div className="empty">Loading your data…</div>}
    {loaded&&<>
    {page==='Dashboard'&&<><div className="welcome"><div><h1>Your money, clearly.</h1><p>Here's your current financial position.</p></div><span className="date-chip">{new Date().toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</span></div><div className="stat-grid"><Stat title={`Balance in ${data.baseCurrency}`} value={money(totalNow,data.baseCurrency)} icon={<Wallet/>} tone="blue" foot={plural(data.accounts.filter(a=>a.currency===data.baseCurrency).length,'account')+' in '+data.baseCurrency}/><Stat title={`Debt in ${data.baseCurrency}`} value={money(totalDebt,data.baseCurrency)} icon={<CreditCard/>} tone="rose" foot={debtCurrencies.filter(x=>x.currency!==data.baseCurrency&&x.balance>0).map(x=>'Also '+money(x.balance,x.currency)).join(', ')||plural(data.debts.filter(d=>d.currency===data.baseCurrency&&debtLeft(d)>0).length,'active debt')}/><Stat title="Upcoming payments" value={String(next30.length)} icon={<Repeat2/>} tone="amber" foot={overdue.length?`Next 30 days, ${overdue.length} overdue`:'Due in the next 30 days'}/><Stat title="Next 30-day outflow" value={money(next30.filter(x=>x.currency===data.baseCurrency).reduce((s,x)=>s+x.amount,0),data.baseCurrency)} icon={<ArrowUpRight/>} tone="green" foot="Scheduled payments only"/></div>{used.filter(c=>c!==data.baseCurrency&&data.accounts.some(a=>a.currency===c)).map(c=>{const elsewhere=upcoming.filter(x=>x.kind==='expense'&&x.next&&x.currency===c&&currencyOf(x.account_id)!==c);return <SendCard key={c} currency={c} base={data.baseCurrency} now={now} until={plusDays(now,30)} balanceOn={date=>held(c,date)} events={upcoming.filter(x=>flow(x,c)!==0).map(x=>({due:x.due,name:x.name,change:flow(x,c),transfer:x.kind==='transfer'}))} hasDebt={data.debts.some(d=>d.currency===c&&debtLeft(d)>0)} elsewhere={elsewhere.map(x=>`${x.name} (${accountName(x.account_id)})`)} fx={fx} money={money} niceDate={niceDate} onSend={short=>{const start=data.accounts.find(a=>a.currency===data.baseCurrency)||data.accounts.find(a=>a.currency!==c);open('transfer',{from_account_id:start?.id,to_account_id:data.accounts.find(a=>a.currency===c)?.id,...(short&&start?.currency!==c?{to_amount:short}:{})})}} onPlan={planTransfer} onSchedule={()=>setPage('Debts')} onElsewhere={()=>setPage(elsewhere.every(x=>x.schedule.from_debt)?'Debts':'Recurring Payments')}/>})}<section className="panel"><div className="panel-head"><div><h3>Currency balances</h3><p>Kept separate and never added together.</p></div></div><div className="forecast-strip">{currencyBalances.length?currencyBalances.map(x=><div className="forecast-point" key={x.currency}><small>{x.currency} balance</small><b>{money(x.balance,x.currency)}</b>{approxTag(x.balance,x.currency)}<span>{plural(data.accounts.filter(a=>a.currency===x.currency).length,'account')}</span></div>):<span className="muted small">Add an account to see currency balances.</span>}</div></section><div className="two-col"><section className="panel"><div className="panel-head"><div><h3>Accounts overview</h3><p>Current balances by account currency</p></div><button className="link-btn" onClick={()=>setPage('Accounts')}>View all</button></div>{data.accounts.length?data.accounts.map(a=><div className="account-row" key={a.id}><div className="account-icon"><Wallet size={18}/></div><div className="grow"><b>{a.name}</b><small>{label(a.kind)} · {a.currency}</small></div><strong>{money(accountBalance(a),a.currency)}</strong></div>):<Empty text="Add your first bank account or cash wallet." action={()=>open('account')}/>}</section><section className="panel"><div className="panel-head"><div><h3>Coming up</h3><p>Your next scheduled payments</p></div><button className="link-btn" onClick={()=>setPage('Calendar')}>Calendar</button></div>{upcoming.slice(0,5).length?upcoming.slice(0,5).map(x=><div className="event-row" key={x.id}><div className="event-date"><b>{new Date(x.date+'T12:00:00').getDate()}</b><small>{new Date(x.date+'T12:00:00').toLocaleDateString(undefined,{month:'short'})}</small></div><div className="grow"><b>{x.name}</b><small>{x.overdue&&<em className="overdue">Overdue</em>}{route(x.schedule)} · {x.count}</small>{x.next&&payButton(x.schedule)}</div><strong className={tone(x.kind)}>{eventAmount(x)}</strong></div>):<Empty text="No scheduled payments yet." action={()=>open('recurring')}/>}</section></div><section className="panel"><div className="panel-head"><div><h3>Cash-flow outlook</h3><p>Forecast in your selected base currency. Different currencies are not converted automatically.</p></div><button className="link-btn" onClick={()=>setPage('Calendar')}>Open calendar</button></div><div className="forecast-strip">{[0,7,14,21,28].map(n=>{const ds=plusDays(now,n),dt=new Date(ds+'T12:00:00');return <div className="forecast-point" key={n}><small>{dt.toLocaleDateString(undefined,{month:'short',day:'numeric'})}</small><b>{money(daily(ds),data.baseCurrency)}</b><span>Projected</span></div>})}</div></section></>}
    {page==='Accounts'&&<><div className="page-intro"><div><h1>Accounts & cash</h1><p>Track balances across bank accounts, savings and physical cash.</p></div><button className="primary" onClick={()=>open('account')}><Plus size={16}/> Add account</button></div><div className="account-grid">{data.accounts.map(a=><div className="panel account-card" key={a.id}><div className="card-top"><div className="account-icon"><Wallet/></div><div>{editButton(a.name,()=>open('account',{...a,editing:true}))}<button className="icon-btn danger" aria-label={`Delete ${a.name}`} onClick={()=>removeAccount(a)}><Trash2 size={16}/></button></div></div><h3>{a.name}</h3><p>{label(a.kind)} · {a.currency}</p><h2>{money(accountBalance(a),a.currency)}</h2>{approxTag(accountBalance(a),a.currency)}<small>Opening balance: {money(Number(a.opening_balance),a.currency)}</small></div>)}</div>{!data.accounts.length&&<Empty text="No accounts yet. Add an account to start tracking." action={()=>open('account')}/>}<section className="panel"><div className="panel-head"><h3>Move money between accounts</h3><div className="backup-actions"><button className="secondary" onClick={planTransfer}><Repeat2 size={15}/> Plan a regular transfer</button><button className="primary" onClick={()=>open('transfer')}><ArrowLeftRight size={16}/> New transfer</button></div></div><p className="muted small">Transfers change account balances but are not counted as income or spending.</p>{data.transfers.map(t=><div className="list-row" key={t.id}><div className="grow"><b>{accountName(t.from_account_id)} → {accountName(t.to_account_id)}</b><small>{niceDate(t.occurred_on)}{t.description&&` · ${t.description}`}</small></div><b>{money(t.amount,t.currency)}{t.to_amount!=null&&` → ${money(t.to_amount,accountOf(t.to_account_id)?.currency||t.currency)}`}</b><div className="row-actions">{editButton('transfer',()=>open('transfer',{...t,editing:true}))}<button className="icon-btn danger" aria-label="Delete transfer" onClick={()=>remove('transfers',t.id,'Delete this transfer? Both account balances will change back.')}><Trash2 size={15}/></button></div></div>)}</section></>}
    {page==='Transactions'&&<><div className="page-intro"><div><h1>Transactions</h1><p>Manually record income and expenses.</p></div></div><div className="toolbar"><input placeholder="Search transactions…" value={search} onChange={e=>setSearch(e.target.value)}/><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All types</option><option value="income">Income</option><option value="expense">Expenses</option></select></div><section className="panel">{data.transactions.filter(t=>(filter==='all'||t.kind===filter)&&`${t.description} ${t.category} ${accountName(t.account_id)}`.toLowerCase().includes(search.toLowerCase())).sort((a,b)=>b.occurred_on.localeCompare(a.occurred_on)).map(t=><div className="list-row" key={t.id}><div className={`transaction-icon ${t.kind}`} >{t.kind==='income'?<ArrowDownLeft/>:<ArrowUpRight/>}</div><div className="grow"><b>{t.description||t.category}</b><small>{niceDate(t.occurred_on)} · {accountName(t.account_id)} · {t.category}</small></div><b className={t.kind==='income'?'positive':'negative'}>{t.kind==='income'?'+':'−'}{money(t.amount,t.currency)}</b><div className="row-actions">{editButton(t.description||t.category,()=>open('transaction',{...t,editing:true}))}<button className="icon-btn danger" aria-label="Delete transaction" onClick={()=>remove('transactions',t.id,`Delete "${t.description||t.category}" (${money(t.amount,t.currency)})?`)}><Trash2 size={15}/></button></div></div>)}{!data.transactions.length&&<Empty text="No transactions yet." action={()=>open('transaction')}/>}</section></>}
    {page==='Recurring Payments'&&<><div className="page-intro"><div><h1>Recurring payments</h1><p>Rent, bills, subscriptions and regular transfers.</p></div><button className="primary" onClick={()=>open('recurring')}><Plus size={16}/> Add schedule</button></div><section className="panel">{data.recurring.map(r=>{const done=isFinished(r),date=occurrence(r.start_date,r.period,r.completed_terms),late=!done&&date<now;return <div className="list-row" key={r.id}><div className="recurring-icon">{r.kind==='transfer'?<ArrowLeftRight/>:<Repeat2/>}</div><div className="grow"><b>{r.name}</b><small>{label(r.period)} · {r.terms==null?`Ongoing · ${r.completed_terms} ${r.kind==='transfer'?'sent':'paid'}`:`${r.completed_terms} of ${r.terms} ${r.kind==='transfer'?'sent':'paid'}`} · {route(r)}</small>{r.terms!=null&&<small>Final payment {money(paymentAmount(r,r.terms-1),r.currency)}</small>}{!done&&payButton(r)}</div><div className="right"><b>{money(done?r.regular_amount:paymentAmount(r,r.completed_terms),r.currency)}</b>{!done&&approxTag(paymentAmount(r,r.completed_terms),r.currency)}<small>{done?'Finished':<>{late&&<em className="overdue">Overdue</em>}{late?'':'Next: '}{niceDate(date)}</>}</small></div><div className="row-actions">{editButton(r.name,()=>editRecurring(r))}<button className="icon-btn danger" aria-label={`Delete ${r.name}`} onClick={()=>remove('recurring_payments',r.id,`Delete the "${r.name}" schedule? ${r.kind==='transfer'?'Transfers you already recorded stay in Accounts.':'Payments you already recorded stay in Transactions.'}`)}><Trash2 size={15}/></button></div></div>})}{!data.recurring.length&&<Empty text="No recurring payments configured." action={()=>open('recurring')}/>}</section></>}
    {page==='Debts'&&<><div className="page-intro"><div><h1>Debt tracker</h1><p>What you owe, and when each payment is due.</p></div><button className="primary" onClick={()=>open('debt')}><Plus size={16}/> Add debt</button></div><div className="stat-grid"><Stat title={`Debt in ${data.baseCurrency}`} value={money(totalDebt,data.baseCurrency)} icon={<CreditCard/>} tone="rose"/><Stat title="Debt records" value={String(data.debts.length)} icon={<ChartNoAxesCombined/>} tone="blue"/></div>{fx&&used.length>1&&<Converter fx={fx} currencies={used} base={data.baseCurrency} niceDate={niceDate}/>}<section className="panel"><h3>Outstanding debt by currency</h3><div className="forecast-strip">{debtCurrencies.length?debtCurrencies.map(x=><div className="forecast-point" key={x.currency}><small>{x.currency}</small><b>{money(x.balance,x.currency)}</b>{approxTag(x.balance,x.currency)}</div>):<span className="muted small">No debts recorded.</span>}</div></section><section className="panel">{data.debts.map(d=><div className="debt-card" key={d.id}><div className="row-between"><div><h3>{d.name}</h3><p>{Number(d.interest_rate)}% interest · {d.currency}</p></div><div className="row-actions">{editButton(d.name,()=>editDebt(d))}<button className="icon-btn danger" aria-label={`Delete ${d.name}`} onClick={()=>remove('debts',d.id,`Delete "${d.name}"? Payments you already recorded stay in Transactions.`)}><Trash2 size={16}/></button></div></div><div className="debt-numbers"><div><small>Remaining</small><b>{money(debtLeft(d),d.currency)}</b>{approxTag(debtLeft(d),d.currency)}</div><div><small>Original</small><b>{money(d.original_amount,d.currency)}</b></div><div><small>Paid off</small><b>{Math.max(0,Math.min(100,(1-debtLeft(d)/Math.max(d.original_amount,1))*100)).toFixed(0)}%</b></div></div><div className="progress"><span style={{width:`${Math.max(0,Math.min(100,(1-debtLeft(d)/Math.max(d.original_amount,1))*100))}%`}}/></div><small>{[Number(d.regular_payment)>0&&!debtSchedule(d)&&!debtRecurring(d)&&`Regular payment: ${money(d.regular_payment,d.currency)} ${approx(Number(d.regular_payment),d.currency)}`.trim(),d.notes].filter(Boolean).join(' · ')}</small>{debtPlan(d)}{(()=>{const paid=data.transactions.filter(t=>t.debt_id===d.id).sort((a,b)=>b.occurred_on.localeCompare(a.occurred_on));return paid.length>0&&<details className="debt-history"><summary>{plural(paid.length,'payment')} recorded</summary>{paid.map(t=><div key={t.id}><span>{niceDate(t.occurred_on)} · {accountName(t.account_id)}</span><b>{money(Number(t.debt_amount||0),d.currency)}</b></div>)}</details>})()}</div>)}{!data.debts.length&&<Empty text="No debts recorded." action={()=>open('debt')}/>}</section></>}
    {page==='Calendar'&&<><div className="page-intro"><div><h1>Cash-flow calendar</h1><p>Projected balances and scheduled activity by day.</p></div><div className="calendar-controls"><button className="icon-btn" aria-label="Previous month" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()-1,1))}><ChevronLeft/></button><b>{month.toLocaleDateString(undefined,{month:'long',year:'numeric'})}</b><button className="icon-btn" aria-label="Next month" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()+1,1))}><ChevronRight/></button></div></div><section className="panel"><div className="calendar-legend"><span><i className="dot income-dot"/>Income</span><span><i className="dot expense-dot"/>Payment</span>{data.recurring.some(r=>r.kind==='transfer')&&<span><i className="dot transfer-dot"/>Transfer</span>}<span><Check size={12}/>Paid</span><span>Projected end-of-day balance</span></div><div className="calendar-grid">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(x=><div className="weekday" key={x}>{x}</div>)}{Array.from({length:new Date(month.getFullYear(),month.getMonth(),1).getDay()},(_,i)=><div className="day empty-day" key={'e'+i}/>)}{Array.from({length:new Date(month.getFullYear(),month.getMonth()+1,0).getDate()},(_,i)=>{const d=iso(new Date(month.getFullYear(),month.getMonth(),i+1));const ev=upcoming.filter(x=>x.date===d),done=ticked.filter(x=>x.date===d);return <button key={d} className={`day ${selectedDate===d?'selected':''} ${d===today()?'today':''}`} onClick={()=>setSelectedDate(d)}><b>{i+1}</b>{ev.slice(0,ev.length+done.length>3?2:3).map(x=><span className={`day-event ${x.kind}`} key={x.id} title={`${x.name}: ${money(x.amount,x.currency)}`}><b>{x.name}</b><span><span className="wide">{sign(x.kind)}{money(x.amount,x.currency)}</span><span className="narrow">{tinyMoney(x.amount,x.currency)}</span></span></span>)}{done.slice(0,Math.max(0,(ev.length+done.length>3?2:3)-ev.length)).map(x=><span className="day-event done" key={x.id} title={`Paid: ${x.name}, ${money(x.amount,x.currency)}`}><b><Check size={10} aria-label="Paid"/>{x.name}</b><span><span className="wide">{money(x.amount,x.currency)}</span><span className="narrow">{tinyMoney(x.amount,x.currency)}</span></span></span>)}{ev.length+done.length>3&&<span className="day-more">+{ev.length+done.length-2}<span className="wide"> more</span></span>}<small><span className="wide">{money(daily(d),data.baseCurrency)}</span><span className="narrow">{shortMoney(daily(d))}</span></small></button>})}</div></section><section className="panel"><div className="panel-head"><div><h3>{new Date(selectedDate+'T12:00:00').toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long'})}</h3><p>What is due, and your projected balances</p></div><b className="day-balances">{[data.baseCurrency,...used.filter(c=>c!==data.baseCurrency&&data.accounts.some(a=>a.currency===c))].map(c=><span key={c}>{money(daily(selectedDate,c),c)}</span>)}</b></div>{selectedEvents.map(x=><div className="list-row" key={x.id}><div className={`transaction-icon ${x.kind}`}>{kindIcon(x.kind)}</div><div className="grow"><b>{x.name}</b><small>{x.overdue&&<em className="overdue">Overdue</em>}{where(x)} · {x.kind==='transfer'?'':`${x.category} · `}{x.count}</small>{x.next&&payButton(x.schedule)}</div><b className={tone(x.kind)}>{eventAmount(x)}</b></div>)}{recorded.map(t=><div className="list-row" key={t.id}><div className={`transaction-icon ${t.kind}`}><Check/></div><div className="grow"><b>{t.description||t.category}</b><small>{t.kind==='expense'?'Paid from':'Went into'} {accountName(t.account_id)} · {t.category}</small></div><b className={t.kind==='expense'?'negative':'positive'}>{t.kind==='expense'?'−':'+'}{money(t.amount,t.currency)}</b></div>)}{moved.map(t=><div className="list-row" key={t.id}><div className="transaction-icon transfer"><Check/></div><div className="grow"><b>{t.description||'Transfer'}</b><small>Sent from {accountName(t.from_account_id)} to {accountName(t.to_account_id)}</small></div><b className="neutral">{money(t.amount,t.currency)}</b></div>)}{!selectedEvents.length&&!recorded.length&&!moved.length&&<p className="muted">Nothing due or recorded on this day.</p>}</section><section className="panel"><div className="panel-head"><div><h3>Still due in {month.toLocaleDateString(undefined,{month:'long'})}</h3><p>{[monthTotal('expense')&&`To pay: ${monthTotal('expense')}`,monthTotal('income')&&`To receive: ${monthTotal('income')}`,monthTotal('transfer')&&`To transfer: ${monthTotal('transfer')}`].filter(Boolean).join(' · ')||'Nothing left this month.'}</p></div></div>{monthEvents.map(x=><button className="event-row month-row" key={x.id} onClick={()=>setSelectedDate(x.date)}><div className="event-date"><b>{Number(x.date.slice(8))}</b><small>{new Date(x.date+'T12:00:00').toLocaleDateString(undefined,{weekday:'short'})}</small></div><div className="grow"><b>{x.name}</b><small>{x.overdue&&<em className="overdue">Overdue</em>}{where(x)}</small></div><strong className={tone(x.kind)}>{eventAmount(x)}</strong></button>)}</section></>}
    {page==='Reports'&&<><div className="page-intro"><div><h1>Reports</h1><p>See where your money comes from and where it goes.</p></div></div><Reports transfers={data.transfers} currencyOf={currencyOf} transactions={data.transactions} currencies={[...new Set([data.baseCurrency,...data.accounts.map(a=>a.currency)])]} baseCurrency={data.baseCurrency} money={money} shortMoney={shortMoney}/><p className="muted small">Each currency is reported separately, because amounts are not converted. Transfers are shown on their own line, never as spending or income.</p></>}
    {page==='Settings'&&<><div className="page-intro"><div><h1>Settings</h1><p>Manage your base currency and data backup.</p></div></div><section className="panel settings-panel"><h3>Display currency</h3><p className="muted">Used for dashboard summaries. Individual accounts retain their own currency.</p><select value={data.baseCurrency} onChange={async e=>{const base_currency=e.target.value;const {error}=await supabase.from('settings').upsert({user_id:user.id,base_currency});if(error)setNotice(friendly(error));else setData(d=>({...d,baseCurrency:base_currency}))}}>{currencies.map(c=><option key={c}>{c}</option>)}</select><div className="divider"/><h3>Backup and portability</h3><p className="muted">Export your data as JSON for an offline backup. Cloud sync is provided by your Supabase project.</p><div className="backup-actions"><button className="secondary" onClick={exportData}>Export data backup</button><label className={`secondary file-btn ${busy?'off':''}`}>{busy?'Restoring…':'Restore from backup'}<input type="file" accept=".json,application/json" disabled={busy} onChange={importData}/></label></div></section></>}
    </>}
    </main>
    {modal&&<div className="modal-backdrop"><form className="modal" noValidate onSubmit={e=>{e.preventDefault();modalSave()}}><div className="modal-head"><h2>{modal==='pay'?(form.schedule.kind==='income'?'Mark as received':sending?'Mark as sent':'Mark as paid'):modal==='debtpay'?'Record a debt payment':modal==='transfer'&&!form.editing?'Transfer money':(form.editing?'Edit ':'Add ')+(modal==='recurring'?'recurring payment':modal)}</h2><button type="button" className="icon-btn" aria-label="Close" onClick={()=>setModal('')}><X/></button></div><div className="form-grid">
      {modal==='account'&&<>{field('Account name','name','text','e.g. NAB Everyday')}{selectField('Account type','kind',['bank','cash','savings','other'])}{form.editing&&accountInUse(form.id)?<div className="field">Currency<span className="locked">{form.currency} (cannot change once the account has entries)</span></div>:selectField('Currency','currency',currencies)}{field('Opening balance','opening_balance','number','0.00')}</>}
      {modal==='transaction'&&<>{!linkedDebt&&selectField('Type','kind',['expense','income'])}{selectField('Account','account_id',accountOptions,accountLabel)}{field(`Amount (${accountOf(form.account_id)?.currency})`,'amount','number','0.00')}{field('Date','occurred_on','date')}{categoryField()}{field('Description','description','text','What was this for?')}{debtFields()}</>}
      {modal==='debtpay'&&<>{selectField('Paid from','account_id',accountOptions,accountLabel)}{withHint(field(`Amount paid (${payAccount?.currency})`,'amount','number','0.00'),estimate('amount',num('debt_amount'),linkedDebt?.currency,payAccount?.currency))}{field('Date paid','occurred_on','date')}{debtFields()}</>}
      {modal==='transfer'&&<>{selectField('From account','from_account_id',accountOptions,accountLabel)}{selectField('To account','to_account_id',accountOptions,accountLabel)}{withHint(field(`Amount sent (${from?.currency})`,'amount','number','0.00'),crossCurrency&&estimate('amount',num('to_amount'),to!.currency,from!.currency))}{crossCurrency&&withHint(field(`Amount received (${to!.currency})`,'to_amount','number','0.00'),estimate('to_amount',num('amount'),from!.currency,to!.currency))}{field('Date','occurred_on','date')}{field('Description','description','text','Optional note')}</>}
      {modal==='recurring'&&<>{field(planned?'Name (optional)':'Payment name','name','text',planned?'e.g. Wise to Indonesia':'e.g. Rent')}{selectField('Type','kind',['expense','income',...(data.accounts.length>1?['transfer']:[])])}{selectField(planned?'From account':'Account','account_id',accountOptions,accountLabel)}{planned?selectField('To account','to_account_id',accountOptions,accountLabel):selectField('Currency','currency',currencies)}{withHint(field(planned?`Amount to send (${form.currency})`:'Amount each time','regular_amount','number','e.g. 450'),planned&&approx(num('regular_amount')||0,form.currency,accountOf(form.to_account_id)?.currency)&&<div className="estimate"><span>{approx(num('regular_amount')||0,form.currency,accountOf(form.to_account_id)?.currency)} would arrive, before fees</span></div>)}{selectField('How often','period',['daily','weekly','biweekly','every3weeks','days:28','monthly','bimonthly','quarterly','sixmonthly','yearly','custom'])}{form.period==='custom'&&field('Repeat every how many days?','custom_days','number','e.g. 30')}{selectField('How long','duration',['ongoing','fixed'])}{field('First payment date','start_date','date')}{form.duration==='fixed'&&<>{field('Number of payments','terms','number','6')}{field('Total amount (optional)','total_amount','number','e.g. 1150')}{selectField('Final payment','final_mode',['auto','manual'])}{form.final_mode==='manual'&&field('Final payment amount','final_amount','number','150')}</>}{field(planned?'Transfers already made':'Payments already made','completed_terms','number','0')}{!planned&&categoryField()}{form.kind==='expense'&&!!form.debt_id&&<label className="field">Pays off a debt (optional)<select value={form.debt_id??''} onChange={e=>setForm({...form,debt_id:e.target.value||null})}><option value="">No</option>{data.debts.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
        {missedNote()}
        {form.currency!==accountOf(form.account_id)?.currency&&<div className="warning wide-field">This payment is in {form.currency} but the account is in {accountOf(form.account_id)?.currency}. You will enter the converted amount when you mark it as paid.</div>}
        {form.editing&&form.start_date&&repeatOk&&(terms==null||(num('completed_terms')||0)<terms)&&<div className="calculation-preview">Next payment due: <b>{niceDate(occurrence(form.start_date,repeat,num('completed_terms')||0))}</b></div>}
        {form.duration==='fixed'&&<div className="calculation-preview">Final payment: <b>{money(form.final_mode==='manual'?num('final_amount')||0:Math.max(0,autoFinal()),form.currency)}</b></div>}</>}
      {modal==='pay'&&<><div className="calculation-preview"><b>{form.schedule.name}</b> · due {niceDate(occurrence(form.schedule.start_date,form.schedule.period,form.schedule.completed_terms))} · {money(paymentAmount(form.schedule,form.schedule.completed_terms),form.schedule.currency)}<br/>{sending?`This records a transfer: ${route(form.schedule)}.`:`This adds a transaction to ${accountName(form.schedule.account_id)}.`}</div>{sending?<>{withHint(field(`Amount sent (${from?.currency}), including fees`,'amount','number','0.00'),crossCurrency&&estimate('amount',num('to_amount'),to!.currency,from!.currency))}{crossCurrency&&withHint(field(`Amount received (${to!.currency})`,'to_amount','number','0.00'),estimate('to_amount',num('amount'),from!.currency,to!.currency))}{field('Date sent','occurred_on','date')}</>:<>{withHint(field(`Amount (${accountOf(form.schedule.account_id)?.currency})`,'amount','number','0.00'),estimate('amount',paymentAmount(form.schedule,form.schedule.completed_terms),form.schedule.currency,payAccount?.currency))}{field(form.schedule.kind==='income'?'Date received':'Date paid','occurred_on','date')}{debtFields()}</>}</>}
      {modal==='debt'&&<>{field('Debt name','name','text','e.g. Personal loan')}{form.editing&&debtInUse(form.id)?<div className="field">Currency<span className="locked">{form.currency} (cannot change once the debt has payments)</span></div>:selectField('Currency','currency',currencies)}{field('Original amount','original_amount','number','0')}{field('Remaining today','remaining_amount','number','0')}{field('Interest rate (%)','interest_rate','number','0')}<label className="field">Paid from<select value={form.account_id??''} onChange={e=>setForm({...form,account_id:e.target.value})}><option value="">Do not schedule payments</option>{accountOptions.map(id=><option key={id} value={id}>{accountLabel(id)}</option>)}</select></label>{field(form.account_id?`Regular payment (${form.currency})`:'Regular payment (optional)','regular_payment','number','0')}{form.account_id&&<>{selectField('How often','period',['daily','weekly','biweekly','every3weeks','days:28','monthly','bimonthly','quarterly','sixmonthly','yearly','custom'])}{form.period==='custom'&&field('Repeat every how many days?','custom_days','number','e.g. 30')}{field('First payment date','start_date','date')}{field('Payments already made','completed_terms','number','0')}{field('Number of payments (optional)','terms','number','Until paid off')}{num('terms')!=null&&field('Final payment (optional)','final_payment','number','')}{missedNote()}{form.start_date&&repeatOk&&(terms==null||(num('completed_terms')||0)<terms)&&<div className="calculation-preview">Next payment due: <b>{niceDate(occurrence(form.start_date,repeat,num('completed_terms')||0))}</b></div>}{accountOf(form.account_id)?.currency!==form.currency&&<div className="warning wide-field">This debt is in {form.currency} but the account is in {accountOf(form.account_id)?.currency}. You will enter the converted amount when you mark it as paid.</div>}</>}{field('Notes','notes','text','Optional details')}</>}
    </div>{formError&&<div className="form-error" role="alert">{formError}</div>}<div className="modal-actions"><button type="button" className="secondary" onClick={()=>setModal('')}>Cancel</button><button type="submit" className="primary" disabled={busy}>{busy?'Saving…':'Save'}</button></div></form></div>}
  </div>
}

function Stat({title,value,icon,tone,foot}:{title:string,value:string,icon:React.ReactNode,tone:string,foot?:string}){return <div className="stat-card"><div className={`stat-icon ${tone}`}>{icon}</div><small>{title}</small><h2>{value}</h2>{foot&&<p>{foot}</p>}</div>}
function Empty({text,action}:{text:string,action:()=>void}){return <div className="empty"><div className="empty-icon"><Wallet/></div><p>{text}</p><button className="secondary" onClick={action}><Plus size={15}/> Get started</button></div>}
