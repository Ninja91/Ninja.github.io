import { useState } from 'react'
import { ArrowUpRight, Moon, Sun } from 'lucide-react'
import { FileUpload } from './components/FileUpload'
import { Panel } from './components/Panel'
import { Dashboard } from './components/Dashboard'
import { fullRange, initial, sample, empty, type Ledger, type Query } from './lib/ledger'

function App() {
  const [dark, setDark] = useState<boolean>()
  const [personal, setPersonal] = useState<Ledger>(empty)
  const [example, setExample] = useState(true)
  const [panel, setPanel] = useState('')
  const close = () => setPanel('')
  const data = example ? sample : personal
  async function save(next: Ledger) {
    setPersonal(next)
    switchData(next)
    close()
  }
  function switchData(next: Ledger) {
    setExample(next === sample)
    setExcluded([])
    select(next === sample ? initial : fullRange(next))
  }
  const [query, setQuery] = useState<Query>(initial)
  const [excluded, setExcluded] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const dinner = sample.rows.find(r => r.merchant === 'Juniper')!
  const offer = example && query === initial && !excluded.includes(dinner.id)
  function toggle(id: string) {
    setExcluded(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids,id])
  }
  function select(q: Query) {
    setError('')
    setDraft('')
    setQuery(q)
  }
  function reset() {
    setExcluded([])
    select(example ? initial : fullRange(data))
  }
  function guide(name: string) {
    if (name === 'All spending') select(fullRange(data))
    else if (name === 'Transactions') select({...query, op:'transactions',prior:undefined})
    else if (name === 'Dining') select(initial)
    else if (name === 'Recurring') select({ ...fullRange(data), op: 'recurring' })
    else select({ op: 'transactions', from: initial.from, to: initial.to, category: name })
  }
  const guides = !example ? ['All spending','Transactions','Recurring'] : ['Dining', 'Groceries', 'Travel', 'Subscriptions', 'Recurring']
  function ask() {
    const text = draft.trim().toLowerCase().replace(/\?$/, '')
    const match = guides.find(g => g.toLowerCase() === text || 'what about ' + g.toLowerCase() === text)
    if (match) guide(match)
    else if (offer && (!text || text === 'what if i skip that dinner')) {
      toggle(dinner.id)
      setDraft('')
      setError('')
    } else setError('Built-in calculations support the questions below. Choose one to explore.')
  }
  return <div className="paper" data-theme={dark === undefined ? undefined : dark ? 'dark' : 'light'}>
    <main>
      <header>
        <div className="mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2h16v20l-4-2.5-4 2.5-4-2.5L4 22zM8 7h8M8 11h8M8 15h4" stroke="currentColor" strokeWidth="1.5" fill="none"/></svg>Expense Explorer</div>
        <span className="note">{example ? 'Sample data' : 'My data'} · Temporary</span>
        {!!personal.rows.length && <button onClick={() => switchData(example ? personal : sample)}>{example ? 'My ledger' : 'Sample data'}</button>}
        <button className="accent" onClick={() => setPanel('Import CSV')}>{example && !personal.rows.length ? 'Use my data' : 'Import CSV'}</button>
        <button aria-label="Switch theme" onClick={() => setDark(!(dark ?? matchMedia('(prefers-color-scheme: dark)').matches))}><Moon className="moon"/><Sun className="sun"/></button>
      </header>
      {panel === 'Import CSV' && <Panel title={panel} close={close}><FileUpload data={personal} save={save}/></Panel>}
      {!example && <details className="filter"><summary>Filter transactions</summary>
        <form onSubmit={e => {
          e.preventDefault()
          const fields = new FormData(e.currentTarget)
          const get = (s:string) => String(fields.get(s) || '').trim()
          const from = get('from'), to = get('to')
          const prior = get('start') && get('end') ? {from:get('start'),to:get('end')} : undefined
          if (from > to || !!get('start') !== !!get('end') || (prior && prior.from > prior.to)) {
            setError('Check the date order and complete both comparison dates.')
            return
          }
          select({op:prior ? 'compare' : 'transactions', from,to,prior, merchant:get('merchant'),account:get('account'),category:get('category')})
        }} key={JSON.stringify(query)}>
          <div className="fields">
            <label>From<input required name="from" type="date" defaultValue={query.from}/></label>
            <label>Through<input required name="to" type="date" defaultValue={query.to}/></label>
            <label>Compare from<input name="start" type="date" defaultValue={query.prior?.from}/></label>
            <label>Compare through<input name="end" type="date" defaultValue={query.prior?.to}/></label>
            <label>Merchant<input name="merchant" defaultValue={query.merchant} autoComplete="off"/></label>
            {(['category','account'] as const).map(k => <label key={k}>{k === 'category' ? 'Category' : 'Account'}
              <select name={k} defaultValue={query[k]}><option value="">All</option>
                {[...new Set(data.rows.map(r => r[k]))].map(v => <option key={v}>{v}</option>)}</select></label>)}
          </div>
          <button className="primary">Apply filters</button>
        </form>
      </details>}
      <Dashboard data={data} query={query} example={example} excluded={excluded} toggle={toggle} reset={reset} key={JSON.stringify(query)} />
      <footer>
        <form className="prompt" onSubmit={e => { e.preventDefault(); ask() }}>
          <input aria-label="Ask a question" autoComplete="off" value={draft} onChange={e => setDraft(e.target.value)}
            placeholder={offer ? 'What if I skip that dinner?' : 'Ask about this spending…'}/>
          <button aria-label="Ask"><ArrowUpRight /></button>
        </form>
        {error && <p role="alert">{error}</p>}
        <div className="actions guides">
          <span className="note">Built-in calculations</span>
          {guides.map(g => <button key={g} onClick={() => guide(g)}>{g}</button>)}
        </div>
      </footer>
    </main>
  </div>
}
export default App
