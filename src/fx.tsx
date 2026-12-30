import { useEffect, useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'

// Daily reference rates from frankfurter.dev (free, no key). Only currency codes are sent, never amounts.
// Rates are used for "about" figures only: nothing here is saved or added to any total.
type Rates = { date:string; checked:number; per:Record<string,number> }
export type Fx = { date:string; convert:(n:number,from:string,to:string)=>number|null }
const KEY='ledgerly-rates', SIX_HOURS=6*60*60*1000, MONTH=31*24*60*60*1000

const remembered = ():Rates|null => { try{const r=JSON.parse(localStorage.getItem(KEY)||'');return r?.per?.AUD===1&&Date.now()-Date.parse(r.date)<MONTH?r:null}catch{return null} }

export function useFx(currencies:string[], needed:boolean):Fx|null {
  const [rates,setRates]=useState<Rates|null>(remembered)
  useEffect(()=>{
    if(!needed||(rates&&Date.now()-rates.checked<SIX_HOURS))return
    let stop=false
    fetch(`https://api.frankfurter.dev/v2/rates?base=AUD&quotes=${currencies.filter(c=>c!=='AUD').join(',')}`)
      .then(r=>r.ok?r.json():Promise.reject())
      .then((rows:{date:string;quote:string;rate:number}[])=>{
        const per:Record<string,number>={AUD:1}
        rows.forEach(r=>{if(Number.isFinite(r.rate)&&r.rate>0)per[r.quote]=r.rate})
        if(stop||!rows.length)return
        const next={date:rows.map(r=>r.date).sort()[0],checked:Date.now(),per}
        setRates(next); try{localStorage.setItem(KEY,JSON.stringify(next))}catch{/* private browsing */}
      }).catch(()=>{/* offline: keep the last known rates, or show no estimate */})
    return ()=>{stop=true}
  },[needed])
  if(!rates)return null
  return {date:rates.date,convert:(n,from,to)=>rates.per[from]&&rates.per[to]?n/rates.per[from]*rates.per[to]:null}
}

// Rounded on purpose, so an estimate never looks like an exact amount.
export const roundEstimate = (n:number,c:string) => c==='IDR'?Math.round(n/100)*100:c==='JPY'||Math.abs(n)>=100?Math.round(n):Math.round(n*100)/100
export const about = (n:number,c:string) => { const r=roundEstimate(n,c); return '≈ '+new Intl.NumberFormat(undefined,{style:'currency',currency:c,currencyDisplay:'code',minimumFractionDigits:Number.isInteger(r)?0:2,maximumFractionDigits:2}).format(r).replace(/\u00a0/g,' ') }

export function Converter({fx,currencies,base,niceDate}:{fx:Fx;currencies:string[];base:string;niceDate:(d:string)=>string}) {
  const [a,setA]=useState(currencies.find(c=>c!==base)||'IDR'), [b,setB]=useState(base)
  // Remember which side was typed in; the other side is worked out from it.
  const [typed,setTyped]=useState<{side:'a'|'b';text:string}>({side:'a',text:''})
  const n=Number(typed.text), [from,to]=typed.side==='a'?[a,b]:[b,a], result=typed.text&&Number.isFinite(n)?fx.convert(n,from,to):null
  const shown=(side:'a'|'b')=>typed.side===side?typed.text:result==null?'':String(roundEstimate(result,to))
  const box=(side:'a'|'b',currency:string,choose:(c:string)=>void)=><div className="fx-box"><select aria-label={side==='a'?'First currency':'Second currency'} value={currency} onChange={e=>choose(e.target.value)}>{currencies.map(c=><option key={c}>{c}</option>)}</select><input type="number" inputMode="decimal" step="any" placeholder="0" aria-label={`Amount in ${currency}`} value={shown(side)} onChange={e=>setTyped({side,text:e.target.value})}/></div>
  const strong=(fx.convert(1,a,b)??0)>=1?[a,b]:[b,a], unit=fx.convert(1,strong[0],strong[1])
  return <section className="panel"><div className="panel-head"><div><h3>Quick converter</h3><p>Type in either box.</p></div></div>
    <div className="fx-row">{box('a',a,c=>c===b?(setB(a),setA(c)):setA(c))}<ArrowLeftRight size={16} aria-hidden="true"/>{box('b',b,c=>c===a?(setA(b),setB(c)):setB(c))}</div>
    {unit!=null&&<p className="fx-note">1 {strong[0]} ≈ {unit.toLocaleString(undefined,{maximumFractionDigits:unit>=100?0:4})} {strong[1]}, {niceDate(fx.date)} rate from frankfurter.dev. Wise will be a little different because of its fee and live rate.</p>}
  </section>
}
