import { ArrowLeftRight, Repeat2 } from 'lucide-react'
import type { Fx } from './fx'

type Event = { due:string; name:string; change:number; transfer:boolean }
type Props = {
  currency:string; base:string; now:string; until:string; balanceOn:(date:string)=>number; events:Event[]; hasDebt:boolean; elsewhere:string[]; fx:Fx|null
  money:(n:number,c:string)=>string; niceDate:(d:string)=>string; onSend:(short:number)=>void; onPlan:()=>void; onSchedule:()=>void; onElsewhere:()=>void
}

// Works out whether the accounts in one currency can cover what is due from them, and how much to send if not.
export default function SendCard({currency:c,base,now,until,balanceOn,events,hasDebt,elsewhere,fx,money,niceDate,onSend,onPlan,onSchedule,onElsewhere}:Props) {
  const soon=events.filter(e=>e.due<=until)
  const sum=(rows:Event[])=>rows.reduce((s,e)=>s+e.change,0)
  const balance=balanceOn(now), due=-sum(soon.filter(e=>e.change<0)), planned=sum(soon.filter(e=>e.transfer&&e.change>0)), income=sum(soon.filter(e=>!e.transfer&&e.change>0))
  // Checked at the end of each day something happens, so the answer covers the tightest day and not only the last one.
  const days=[...new Set([now,...soon.map(e=>e.due)])].sort().map(date=>({date,left:balanceOn(date)+sum(soon.filter(e=>e.due<=date))}))
  const short=Math.max(0,Math.ceil(-Math.min(...days.map(d=>d.left))-.005)), firstShort=days.find(d=>d.left<-.005)?.date
  if(!soon.length&&!hasDebt&&!elsewhere.length&&balance>=0)return null
  const cost=short?fx?.convert(short,c,base):null
  const send=cost==null?null:Math.ceil(cost)
  return <section className="panel send-card"><div className="panel-head"><div><h3>Do you need to send money to {c}?</h3><p>Next 30 days, from your {c} accounts</p></div></div>
    {short>0?<><p className="send-answer">{send!=null?`Send about ${money(send,base)}`:`You need ${money(short,c)} more`} {firstShort===now?'now':`by ${niceDate(firstShort!)}`}</p><p className="send-why">{send!=null&&`You need ${money(short,c)} more. `}Allow a little extra for the Wise fee, and send it early enough to arrive.</p></>
      :soon.length?<><p className="send-answer">No, you have enough</p><p className="send-why">{planned>0?'This counts the transfers you have planned, using an estimated rate.':`Your ${c} balance covers everything scheduled.`}</p></>
      :<><p className="send-answer">Nothing scheduled in {c}</p>{hasDebt&&!elsewhere.length&&<p className="send-why">In Debts, schedule your {c} debt payments from your {c} account, and this will tell you how much to send.</p>}</>}
    <div className="move-row"><span>In your {c} accounts now</span><b>{money(balance,c)}</b></div>
    {income>0&&<div className="move-row"><span>Income coming in</span><b>+{money(income,c)}</b></div>}
    {planned>0&&<div className="move-row"><span>Planned transfers in (estimate)</span><b>+{money(Math.round(planned),c)}</b></div>}
    {due>0&&<div className="move-row"><span>Going out</span><b>−{money(due,c)}</b></div>}
    {elsewhere.length>0&&<div className="warning">Not counted, because {elsewhere.length===1?'it is':'they are'} set to be paid from another currency: {elsewhere.join(', ')}. If you pay from your {c} account, change the account. <button className="link-btn" onClick={onElsewhere}>Change it</button></div>}
    <div className="backup-actions"><button className={short>0?'primary':'secondary'} onClick={()=>onSend(short)}><ArrowLeftRight size={15}/> Record a transfer</button><button className="secondary" onClick={onPlan}><Repeat2 size={15}/> Plan a regular transfer</button>{!soon.length&&hasDebt&&!elsewhere.length&&<button className="secondary" onClick={onSchedule}>Schedule debt payments</button>}</div>
  </section>
}
