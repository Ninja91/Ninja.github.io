import { useState } from 'react'
import { ArrowUpRight, Moon, Sun } from 'lucide-react'
import { Dashboard } from './components/Dashboard'
import { fullRange, initial, sample, type Query } from './lib/ledger'

function App() {
  const [dark, setDark] = useState<boolean>()
  const data = sample
  const [query, setQuery] = useState<Query>(initial)
  const [excluded, setExcluded] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const dinner = data.rows.find(r => r.merchant === 'Juniper')!
  const offer = query === initial && !excluded.includes(dinner.id)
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
    select(initial)
  }
  function guide(name: string) {
    if (name === 'Dining') select(initial)
    else if (name === 'Recurring') select({ ...fullRange(data), op: 'recurring' })
    else select({ op: 'transactions', from: initial.from, to: initial.to, category: name })
  }
  const guides = ['Dining', 'Groceries', 'Travel', 'Subscriptions', 'Recurring']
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
        <span className="note">Sample data · Temporary</span>
        <button aria-label="Switch theme" onClick={() => setDark(!(dark ?? matchMedia('(prefers-color-scheme: dark)').matches))}><Moon className="moon"/><Sun className="sun"/></button>
      </header>
      <Dashboard data={data} query={query} example excluded={excluded} toggle={toggle} reset={reset} key={JSON.stringify(query)} />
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
