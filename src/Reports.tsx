import { useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, Scale } from 'lucide-react'

type Tx = { id:string; description:string; kind:'income'|'expense'; amount:number; currency:string; category:string; occurred_on:string }
type Move = { from_account_id:string; to_account_id:string; amount:number; to_amount?:number|null; occurred_on:string }
type Props = { transfers:Move[]; currencyOf:(id:string)=>string|undefined; transactions:Tx[]; currencies:string[]; baseCurrency:string; money:(n:number,c:string)=>string; shortMoney:(n:number)=>string }

const monthKey = (y:number,m:number) => { const d=new Date(y,m,1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` }
const monthName = (key:string,style:'short'|'long') => new Date(key+'-01T12:00:00').toLocaleDateString(undefined,{month:style,...(style==='long'?{year:'numeric'}:{})})
// Rounds the top of the chart up to a clean number (such as 4,000 or 600).
const niceTop = (n:number) => { const p=10**Math.floor(Math.log10(n||1)); return ([1,2,3,4,5,6,8,10].find(x=>x*p>=n)||10)*p }

export default function Reports({transfers,currencyOf,transactions,currencies,baseCurrency,money,shortMoney}:Props) {
  const today=new Date()
  const [currency,setCurrency]=useState(baseCurrency)
  const [span,setSpan]=useState<'month'|'year'>('month')
  const [at,setAt]=useState({y:today.getFullYear(),m:today.getMonth()})
  const [hover,setHover]=useState('')
  const mine=transactions.filter(t=>t.currency===currency)
  const sum=(rows:Tx[],kind:string)=>rows.filter(t=>t.kind===kind).reduce((s,t)=>s+Number(t.amount),0)
  const inPeriod=(y:number,m:number)=>{const key=span==='month'?monthKey(y,m):String(y);return mine.filter(t=>t.occurred_on.startsWith(key))}
  const step=(n:number)=>setAt(({y,m})=>{const d=span==='month'?new Date(y,m+n,1):new Date(y+n,m,1);return {y:d.getFullYear(),m:d.getMonth()}})
  const rows=inPeriod(at.y,at.m), before=span==='month'?inPeriod(...((d:Date)=>[d.getFullYear(),d.getMonth()] as [number,number])(new Date(at.y,at.m-1,1))):inPeriod(at.y-1,at.m)
  const income=sum(rows,'income'), expenses=sum(rows,'expense'), net=income-expenses
  // Money moved to or from accounts in another currency, grouped by that currency.
  const period=span==='month'?monthKey(at.y,at.m):String(at.y)
  const moves=currencies.filter(c=>c!==currency).map(c=>{
    const between=(a:string,b:string)=>transfers.filter(t=>t.occurred_on.startsWith(period)&&currencyOf(t.from_account_id)===a&&currencyOf(t.to_account_id)===b)
    const total=(rows:Move[],key:'amount'|'to_amount')=>rows.reduce((s,t)=>s+Number(t[key]??0),0)
    const out=between(currency,c), into=between(c,currency)
    return {c,sent:total(out,'amount'),arrived:total(out,'to_amount'),gotFrom:total(into,'amount'),got:total(into,'to_amount')}
  }).filter(m=>m.sent||m.got)
  const afterMoves=net+moves.reduce((s,m)=>s+m.got-m.sent,0)
  const previous=span==='month'?'Month before':'Year before'
  const months=(span==='month'?Array.from({length:6},(_,i)=>monthKey(at.y,at.m-5+i)):Array.from({length:12},(_,i)=>monthKey(at.y,i)))
    .map(key=>{const r=mine.filter(t=>t.occurred_on.startsWith(key));return {key,income:sum(r,'income'),expense:sum(r,'expense')}})
  const top=niceTop(Math.max(...months.flatMap(m=>[m.income,m.expense]))), empty=months.every(m=>!m.income&&!m.expense)
  const byCategory=(kind:string)=>{
    const groups=new Map<string,{name:string;total:number;rows:Tx[]}>()
    rows.filter(t=>t.kind===kind).forEach(t=>{const k=t.category.trim().toLowerCase(),g=groups.get(k)||{name:t.category.trim(),total:0,rows:[] as Tx[]};g.total+=Number(t.amount);g.rows.push(t);groups.set(k,g)})
    return [...groups.values()].sort((a,b)=>b.total-a.total)
  }
  const share=(part:number,whole:number)=>part/whole<.01?'<1%':Math.round(part/whole*100)+'%'
  const title=span==='month'?monthName(monthKey(at.y,at.m),'long'):String(at.y)
  const categories=(kind:'expense'|'income',heading:string,total:number)=>{
    const list=byCategory(kind), most=list[0]?.total||1
    return <section className="panel"><div className="panel-head"><div><h3>{heading}</h3><p>{title}, share of {kind==='expense'?'spending':'income'}. Tap a category for details.</p></div></div>
      {list.length?<div className="cat-list">{list.map(c=><details className="cat" key={c.name}><summary className="cat-row"><span className="cat-name">{c.name}</span><b>{money(c.total,currency)}</b><small>{share(c.total,total)}</small><div className="cat-track"><i className={kind} style={{width:`${c.total/most*100}%`}}/></div></summary><div className="cat-items">{c.rows.sort((a,b)=>b.occurred_on.localeCompare(a.occurred_on)).map(t=><div key={t.id}><span>{new Date(t.occurred_on+'T12:00:00').toLocaleDateString(undefined,{day:'numeric',month:'short'})} · {t.description||c.name}</span><b>{money(Number(t.amount),currency)}</b></div>)}</div></details>)}</div>:<p className="muted small">{kind==='expense'?'No spending':'No income'} recorded for {title}.</p>}
    </section>
  }
  return <>
    <div className="toolbar report-bar">
      <div className="segmented" role="group" aria-label="Period">{(['month','year'] as const).map(s=><button key={s} className={span===s?'on':''} aria-pressed={span===s} onClick={()=>setSpan(s)}>{s==='month'?'Month':'Year'}</button>)}</div>
      <div className="calendar-controls"><button className="icon-btn" aria-label={`Previous ${span}`} onClick={()=>step(-1)}><ChevronLeft/></button><b className="report-title">{title}</b><button className="icon-btn" aria-label={`Next ${span}`} onClick={()=>step(1)}><ChevronRight/></button></div>
      {currencies.length>1&&<select aria-label="Currency" value={currency} onChange={e=>setCurrency(e.target.value)}>{currencies.map(c=><option key={c}>{c}</option>)}</select>}
    </div>
    <div className="stat-grid three">
      <div className="stat-card"><div className="stat-icon blue"><ArrowDownLeft/></div><small>Income</small><h2>{money(income,currency)}</h2><p>{previous}: {money(sum(before,'income'),currency)}</p></div>
      <div className="stat-card"><div className="stat-icon amber"><ArrowUpRight/></div><small>Spending</small><h2>{money(expenses,currency)}</h2><p>{previous}: {money(sum(before,'expense'),currency)}</p></div>
      <div className="stat-card"><div className="stat-icon green"><Scale/></div><small>{net<0?'Overspent':'Left over'}</small><h2>{money(Math.abs(net),currency)}</h2><p>{income>0&&expenses>0?`You spent ${share(expenses,income)} of your income`:'Income minus spending'}</p></div>
    </div>
    {moves.length>0&&<section className="panel"><div className="panel-head"><div><h3>Moved between currencies</h3><p>{title}. Not counted as spending or income.</p></div></div>
      {moves.map(m=><div key={m.c}>{m.sent>0&&<div className="move-row"><span>Sent to {m.c}<small>{money(m.arrived,m.c)} arrived{m.arrived>0&&<>, {m.arrived>=m.sent?`${(m.arrived/m.sent).toLocaleString(undefined,{maximumFractionDigits:m.arrived/m.sent>=100?0:4})} ${m.c} per ${currency}`:`${(m.sent/m.arrived).toLocaleString(undefined,{maximumFractionDigits:m.sent/m.arrived>=100?0:4})} ${currency} per ${m.c}`} including fees</>}</small></span><b>−{money(m.sent,currency)}</b></div>}{m.got>0&&<div className="move-row"><span>Received from {m.c}<small>{money(m.gotFrom,m.c)} sent</small></span><b>+{money(m.got,currency)}</b></div>}</div>)}
      <div className="move-row total"><span>{afterMoves<0?'Short':'Left'} after transfers</span><b>{money(Math.abs(afterMoves),currency)}</b></div></section>}
    <section className="panel"><div className="panel-head"><div><h3>Income and spending</h3><p>{span==='month'?'Six months to '+title:title}, in {currency}</p></div><div className="chart-legend"><span><i className="income"/>Income</span><span><i className="expense"/>Spending</span></div></div>
      {empty?<p className="muted small">Nothing recorded in these months.</p>:<>
      <div className="bars" onMouseLeave={()=>setHover('')}>
        <div className="bars-axis" aria-hidden="true">{[1,.5,0].map(f=><span key={f} style={{bottom:`${f*100}%`}}>{top*f>=10000?shortMoney(top*f):(top*f).toLocaleString()}</span>)}</div>
        <div className="bars-plot">{[1,.5,0].map(f=><i className="gridline" key={f} style={{bottom:`${f*100}%`}}/>)}
          {months.map((m,i)=><button className="bar-group" key={m.key} aria-label={`${monthName(m.key,'long')}: income ${money(m.income,currency)}, spending ${money(m.expense,currency)}`} onMouseEnter={()=>setHover(m.key)} onFocus={()=>setHover(m.key)} onBlur={()=>setHover('')} onClick={()=>setHover(m.key)}>
            <span className="bar income" style={{height:`${m.income/top*100}%`}}/><span className="bar expense" style={{height:`${m.expense/top*100}%`}}/><em>{span==='year'?<><span className="wide">{monthName(m.key,'short')}</span><span className="narrow">{monthName(m.key,'short').slice(0,1)}</span></>:monthName(m.key,'short')}</em>
            {hover===m.key&&<span className={`tip ${i<months.length/3?'start':i>=months.length*2/3?'end':''}`}><b>{monthName(m.key,'long')}</b><span><i className="income"/>Income {money(m.income,currency)}</span><span><i className="expense"/>Spending {money(m.expense,currency)}</span></span>}
          </button>)}</div>
      </div>
      <details className="month-table"><summary>Show as a table</summary><table><thead><tr><th>Month</th><th>Income</th><th>Spending</th><th>Left over</th></tr></thead><tbody>{months.map(m=><tr key={m.key}><td>{monthName(m.key,'short')}</td><td>{money(m.income,currency)}</td><td>{money(m.expense,currency)}</td><td>{money(m.income-m.expense,currency)}</td></tr>)}</tbody></table></details></>}
    </section>
    <div className="two-col">{categories('expense','Where it went',expenses)}{categories('income','Where it came from',income)}</div>
  </>
}
