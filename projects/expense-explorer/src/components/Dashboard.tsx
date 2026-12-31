import { useState } from 'react'
import { dateLabel, type evaluate, initial, money, range, type Ledger, type Query, type Row } from '../lib/ledger'
import { Illustration } from './Illustration'

type Props = {
  question:string, answers:ReturnType<typeof evaluate>, data: Ledger, query: Query, excluded: string[], example: boolean,
  toggle: (id: string) => void, reset: () => void, review?: (row: Row) => void
}

function Rows({ rows, toggle, review, highlight }: { rows: Row[], toggle?: Props['toggle'], review?: Props['review'], highlight?: string }) {
  const [limit, setLimit] = useState(50)
  return <>
    {rows.slice(0,limit).map(r => <div key={r.id} className={'row' + (highlight === r.id ? ' highlight' : '')}>
      <time dateTime={r.date}>{dateLabel(r.date, true)}</time>
      <div>{r.merchant}<small>{r.category} · {r.account} · {r.kind}</small></div>
      <div className="figure">{money(r.amount, r.currency)}
        {toggle && <button aria-label={'Exclude ' + r.merchant + ' on ' + r.date} onClick={() => toggle(r.id)}>Exclude</button>}
        {review && <button aria-label={'Review ' + r.merchant} onClick={() => review(r)}>Review</button>}
      </div>
    </div>)}
    {limit < rows.length && <button onClick={() => setLimit(limit + 50)}>Show more transactions</button>}
  </>
}

type Bucket = Props['answers'][number]['now']['buckets'][number]
const measures = {sum:'Net spending', count:'Transactions', average:'Average per transaction', min:'Smallest amount', max:'Largest amount'}
function Breakdown({buckets,query,currency,toggle,review}: {
  buckets:Bucket[],query:Query,currency:string,toggle:Props['toggle'],review:Props['review']
}) {
  const [visible,setVisible] = useState(12)
  const [detail,setDetail] = useState('')
  const metric = query.metric ?? 'sum'
  return <div className="breakdown">
    <div className="line note">
      <span>{measures[metric]} by {query.groupBy}{query.order && (query.order==='asc' ? ' · lowest first' : ' · highest first')}{query.limit && ' · first '+query.limit}</span>
      <span>{currency}</span>
    </div>
    {buckets.slice(0,visible).map(b=><div key={b.label}>
      <button className="line result" aria-expanded={detail===b.label} onClick={()=>setDetail(detail===b.label?'':b.label)}>
        <span>{b.label}<small>{b.total===null?'No data':b.rows.length+(b.rows.length===1?' transaction':' transactions')}{b.partial && ' · partial'}</small></span>
        <span className="figure">{b.value===null?'—':metric==='count'?b.value:money(b.value,currency)}
          {b.estimate!==undefined && <small className="accent">Quarter estimate {money(b.estimate,currency)}</small>}</span>
      </button>
      {detail===b.label && <div className="evidence">
        {b.estimate!==undefined && <p>Estimated from {b.months} complete {b.months===1?'month':'months'} at the same spending rate. {money(b.total!,currency)} ÷ {b.months} × 3 = {money(b.estimate,currency)}.</p>}
        <Rows rows={b.rows} toggle={toggle} review={review}/>
      </div>}
    </div>)}
    {visible<buckets.length && <button onClick={()=>setVisible(visible+24)}>Show more groups</button>}
    {buckets.some(b=>b.estimate!==undefined) && <p className="note">Quarter estimates extend the average of the complete months shown to three months. Select a quarter to see the math.</p>}
    {query.groupBy==='quarter' && buckets.some(b=>b.partial && b.estimate===undefined) && (!query.metric || query.metric==='sum') &&
      <p className="note">A partial quarter needs confirmed coverage of whole months to estimate spending.</p>}
  </div>
}

export function Dashboard({data, question,answers,query, excluded, example, toggle, reset, review}: Props) {
  const [open, setOpen] = useState(query.op === 'transactions' || query.op === 'recurring')
  const dinner = example && !question && query === initial ? data.rows.find(r => r.merchant === 'Juniper') : undefined
  const worked = dinner && !excluded.length
  const scope = [query.category, query.merchant && 'Merchant contains “' + query.merchant + '”', query.account, query.currency].filter(Boolean).join(' · ')
  const title = query.op === 'recurring' ? 'What might repeat' : query.op === 'compare' ? 'How did spending change' : 'What did I spend'
  const usd = (n: number) => money(n,'USD')
  function reveal() {
    setOpen(true)
    requestAnimationFrame(() => document.getElementById('receipt')?.focus())
  }
  function figure(amount: number) {
    return <button onClick={reveal}>{usd(amount)}</button>
  }
  return <>
    {question ? <h1 className="asked">{question}</h1> : <div className="top">
      <h1>{dinner && excluded.length ? <>What changes<br/> <i>without it?</i></> : dinner ? <>Why did dining<br/> go up in <i>March?</i></> :
        <>{title}<i>{query.category ? ' on ' + query.category : ''}?</i></>}</h1>
      <Illustration subject={dinner ? 'Juniper' : query.op === 'recurring' ? 'Subscriptions' : query.category} />
    </div>}
    <div>
      {worked && <p className="copy">You spent <em>{figure(answers[0].delta!)} more</em>, up from {figure(answers[0].prior!.total!)} to {figure(answers[0].now.total!)}.
        One dinner at Juniper cost {figure(dinner.amount)}. All your other meals added up to <button title="Exclude Juniper and view transactions" onClick={() => { toggle(dinner.id); reveal() }}>{usd(dinner.amount - answers[0].delta!)}</button> less.</p>}
      {!worked && <p className="copy">{scope || 'All categories'} · {range(query)}
        {query.prior && <> vs. {range(query.prior)}</>}</p>}
      {query.op === 'recurring' && <p>Estimates only. Posted purchases at the same merchant for the same amount on one account, 26–35 days apart.</p>}
      {worked && <div className="ticket"><time>{dateLabel(dinner.date)}</time><div>Juniper<small>Dining · Seattle</small></div>
        <button className="figure" aria-label={'View Juniper in receipt '+usd(dinner.amount)} onClick={reveal}>{usd(dinner.amount)}</button></div>}
      {!answers.length && <p>No matching account or currency. Reset to try again.</p>}
      {answers.map(({currency,now,prior,delta}) => <section key={currency}>
        {!!now.buckets.length && <Breakdown buckets={now.buckets} currency={currency} query={query} toggle={toggle} review={review}/>}
        {!worked && <div className="metrics">
          {[prior,now].map(p => p && <button key={p.from} onClick={reveal}>
            <small>{now.buckets.length ? 'All matches · ' : ''}{range(p)} · {currency}</small>{p.total === null ? 'No data' : money(p.total,currency)}</button>)}
          {query.metric && query.metric!=='sum' && <button onClick={reveal}><small>{measures[query.metric]}</small>
            {now.value===null?'—':query.metric==='count'?now.value:money(now.value,currency)}</button>}
          {prior && <button onClick={reveal}><small>Change</small>{delta === null ? 'Unknown' : money(delta,currency,true)}</button>}
        </div>}
        {[prior, now].map(p => p && <div key={p.from}>
          {!p.complete && <p className="note">Partial data · {range(p)} · {currency}. Only imported rows are known.</p>}
          {!p.counted.length && <p>No matching purchases or refunds for {range(p)}. Try another filter.</p>}
          {p.groups.map(g => <button className="note" key={g.kind} onClick={reveal}>
            {range(p)} · {g.kind} ({g.items.length}) · {money(g.total,currency)} outside total
          </button>)}
        </div>)}
      </section>)}
      {excluded.length > 0 && <div className="exclusions">{data.rows.filter(r => excluded.includes(r.id)).map(r =>
        <div className="actions" key={r.id}><span>Excluded {r.merchant} · {dateLabel(r.date)} · {money(r.amount,r.currency)}</span>
          <button onClick={() => toggle(r.id)}>Undo</button></div>)}</div>}
    </div>
    <div className="actions">
      <button aria-expanded={open} aria-controls="receipt" onClick={() => setOpen(!open)}>{open ? 'Hide transactions' : 'View transactions'}</button>
      {dinner && !excluded.includes(dinner.id) && <button className="accent" onClick={() => toggle(dinner.id)}>Exclude that dinner</button>}
      {(!dinner || excluded.length > 0) && <button onClick={reset}>Reset</button>}
    </div>
    <section id="receipt" tabIndex={-1} hidden={!open} aria-label="Receipt">
      <h2>Receipt</h2>
      <p className="note">{query.op === 'recurring' ? 'Estimated repeats only.' : 'Posted purchases less refunds.'} Exclusions apply until you undo or reset.</p>
      {open && answers.map(({currency, now, prior, delta}) => <div key={currency}>
        {[prior,now].map(p => p && <section key={p.from}>
          <h3>{range(p)} · {currency}</h3>
          <Rows rows={p.counted} toggle={toggle} review={review} highlight={dinner?.id}/>
          <div className="line">Subtotal <span className="figure">{p.total === null ? 'No data' : money(p.total,currency)}</span></div>
          {p.groups.map(g => <div key={g.kind}><h3>{g.kind} · excluded from spending</h3><Rows rows={g.items} review={review}/></div>)}
        </section>)}
        {prior && <div className="line accent">Change <span className="figure">{delta === null ? 'Unknown' : money(delta,currency,true)}</span></div>}
      </div>)}
    </section>
  </>
}
