// Reads and checks a backup file made by "Export data backup" before anything is written.
type Row = Record<string,any>
export type Backup = { baseCurrency:string|null; tables:{ table:string; rows:Row[] }[]; counts:string }

// Saved in this order, so accounts and debts exist before anything that points at them.
const shape:Record<string,{table:string;one:string;many:string;need:string[];amounts:string[];dates:string[];maybe:string[]}> = {
  accounts:{table:'accounts',one:'account',many:'accounts',need:['id','name','kind','currency','opening_balance'],amounts:['opening_balance'],dates:[],maybe:[]},
  debts:{table:'debts',one:'debt',many:'debts',need:['id','name','currency','original_amount','remaining_amount'],amounts:['original_amount','remaining_amount'],dates:[],maybe:['interest_rate','regular_payment','final_payment','terms','start_date','period','notes','account_id','completed_terms']},
  recurring:{table:'recurring_payments',one:'recurring payment',many:'recurring payments',need:['id','name','account_id','kind','currency','regular_amount','start_date','period','completed_terms'],amounts:['regular_amount'],dates:['start_date'],maybe:['total_amount','final_amount','terms','category','description','debt_id','to_account_id']},
  transactions:{table:'transactions',one:'transaction',many:'transactions',need:['id','account_id','kind','amount','currency','occurred_on'],amounts:['amount'],dates:['occurred_on'],maybe:['category','description','debt_id','debt_amount']},
  transfers:{table:'transfers',one:'transfer',many:'transfers',need:['id','from_account_id','to_account_id','amount','currency','occurred_on'],amounts:['amount'],dates:['occurred_on'],maybe:['to_amount','description']}
}
const uuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function readBackup(text:string, currencies:string[]):Backup {
  let file:any
  try{file=JSON.parse(text)}catch{throw new Error('This file is not a backup from this app.')}
  if(!file||typeof file!=='object'||!Object.keys(shape).every(k=>Array.isArray(file[k])))throw new Error('This file is not a backup from this app.')
  const accounts=new Set(file.accounts.map((a:Row)=>a?.id)), debts=new Set(file.debts.map((d:Row)=>d?.id))
  const tables=Object.entries(shape).map(([key,s])=>{
    const seen=new Set<string>()
    const rows=(file[key] as Row[]).map((r,i)=>{
      const bad=(why:string)=>new Error(`The backup has a problem in ${s.one} number ${i+1} (${why}), so nothing was restored.`)
      if(!r||typeof r!=='object')throw bad('unreadable')
      for(const k of s.need)if(r[k]==null)throw bad(`missing ${k}`)
      if(!uuid.test(r.id)||seen.has(r.id))throw bad('invalid or repeated id')
      seen.add(r.id)
      for(const k of s.amounts)if(r[k]===''||!Number.isFinite(Number(r[k])))throw bad(`${k} is not a number`)
      for(const k of s.dates)if(!/^\d{4}-\d{2}-\d{2}$/.test(r[k])||isNaN(Date.parse(r[k])))throw bad(`${k} is not a date`)
      if(!currencies.includes(r.currency))throw bad('unknown currency')
      for(const k of ['account_id','from_account_id','to_account_id'])if(k in r&&!(key==='debts'&&r[k]==null)&&!(key==='recurring'&&k==='to_account_id'&&r.kind!=='transfer')&&!accounts.has(r[k]))throw bad('its account is not in the backup')
      if(r.debt_id&&!debts.has(r.debt_id))throw bad('its debt is not in the backup')
      return r
    })
    // Every row sent together must have the same columns, so optional ones are used only if any row has them.
    const columns=[...s.need,...s.maybe.filter(k=>rows.some(r=>k in r))]
    const text=new Set(['category','description','notes']), zero=new Set(['interest_rate','regular_payment','completed_terms'])
    return {table:s.table,rows:rows.map(r=>Object.fromEntries(columns.map(k=>[k,r[k]??(text.has(k)?'':zero.has(k)?0:null)])))}
  })
  const counts=Object.values(shape).map((s,i)=>[tables[i].rows.length,s] as const).filter(([n])=>n).map(([n,s])=>`- ${n} ${n===1?s.one:s.many}`).join('\n')
  if(!counts)throw new Error('This backup is empty.')
  return {baseCurrency:currencies.includes(file.baseCurrency)?file.baseCurrency:null,tables,counts}
}
