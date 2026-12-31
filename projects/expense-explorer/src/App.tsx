import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Moon, Sun } from 'lucide-react'
import { builtin, localBase, parseIntent, prepare, request, type Settings } from './api/client'
import { QuestionSettings } from './components/Settings'
import { FileUpload } from './components/FileUpload'
import { Panel } from './components/Panel'
import { Dashboard } from './components/Dashboard'
import { evaluate, fullRange, initial, sample, empty, kinds, money, type Ledger, type Query, type Row } from './lib/ledger'

import { channelName, derive, erase, persist, readVault, unseal } from './lib/vault'

function App() {
  const [session,setSession] = useState(0)
  const lock = useCallback(() => setSession(n => n + 1),[])
  return <Journal key={session} lock={lock}/>
}

function Journal({lock}: {lock:()=>void}) {
  const [stored,setRecord] = useState<Awaited<ReturnType<typeof readVault>>>()
  const damaged = stored === 'damaged'
  const record = stored === 'damaged' ? null : stored
  const [personal, setPersonal] = useState<Ledger>(empty)
  const [review,setReview] = useState<Row>()
  const [key,setKey] = useState<CryptoKey>()
  const [unavailable,setUnavailable] = useState(false)
  const [saving,setSaving] = useState(false)
  const [storageError,setStorageError] = useState('')
  const channel = useRef<BroadcastChannel | null>(null)
  const unlockAttempt = useRef(0)
  const invalidateUnlock = useCallback(() => { unlockAttempt.current++ },[])
  const conflict = !!record && !key && !!personal.rows.length
  const locked = !!record && !key && !conflict
  useEffect(() => {
    let active = true
    readVault().then(r => { if (active) setRecord(r) }).catch(() => {
      if (active) { setUnavailable(true); setRecord(null) }
    })
    if (typeof BroadcastChannel === 'function') channel.current = new BroadcastChannel(channelName)
    return () => { active = false; invalidateUnlock(); channel.current?.close() }
  },[invalidateUnlock])
  useEffect(() => {
    const bus = channel.current
    if (bus) bus.onmessage = () => {
      if (key) lock()
      else readVault().then(setRecord).catch(() => setUnavailable(true))
    }
    return () => { if (bus) bus.onmessage = null }
  },[key,lock])
  useEffect(() => {
    if (!key) return
    let idle: number
    let deadline = Date.now() + 300000
    function touch() {
      if (Date.now() >= deadline) return lock()
      deadline = Date.now() + 300000
      clearTimeout(idle)
      idle = window.setTimeout(lock,300000)
    }
    function visibility() {
      if (Date.now() >= deadline) lock()
      else if (!document.hidden) readVault().then(r => { if (r === 'damaged' || r?.revision !== record?.revision) lock() }).catch(lock)
    }
    touch()
    document.addEventListener('visibilitychange',visibility)
    window.addEventListener('keydown',touch)
    window.addEventListener('pointerdown',touch)
    window.addEventListener('pagehide',lock)
    return () => {
      clearTimeout(idle)
      document.removeEventListener('visibilitychange',visibility)
      window.removeEventListener('keydown',touch)
      window.removeEventListener('pointerdown',touch)
      window.removeEventListener('pagehide',lock)
    }
  },[key,record,lock])
  const [dark, setDark] = useState<boolean>()
  const [settings,setSettings] = useState<Settings>(builtin)
  const [preview,setPreview] = useState<ReturnType<typeof prepare>>()
  const [pending,setPending] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(),[])
  function cancel() {
    active.current?.abort()
    active.current = null
    setPending(false)
    setPreview(undefined)
  }
  function show(name:string) {
    cancel()
    setPanel(name)
  }
  async function configure(next:Settings) {
    if (record && key && (next.remember || settings.remember)) {
      setRecord(await persist(record,key,record.salt,{ledger:personal,routerKey:next.remember ? next.routerKey : undefined}))
      channel.current?.postMessage('saved')
    }
    setSettings(next)
    close()
    setError('')
    if (panel==='Choose a model' && next.provider!==builtin.provider) ask(next)
  }
  const [example, setExample] = useState(true)
  const [panel, setPanel] = useState('')
  const [provider,setProvider] = useState<Settings['provider']>(builtin.provider)
  function choose(next = settings.provider, asking = false) {
    setProvider(next)
    show(asking ? 'Choose a model' : 'Question settings')
  }
  const close = () => { invalidateUnlock(); setPanel(''); setStorageError(''); setReview(undefined) }
  async function storage(passphrase: string) {
    if (saving) return
    const attempt = ++unlockAttempt.current
    setSaving(true)
    try {
      if (conflict || (panel === 'Erase' && !stored) || (panel === 'Unlock' && !locked) || (panel === 'Save on device' && stored)) {
        setStorageError('Storage changed in another tab. Cancel and check your ledger.')
        return
      }
      if (panel === 'Erase' && stored) {
        await erase(stored)
        channel.current?.postMessage('deleted')
        lock()
      } else if (record) {
        const unlocked = await unseal(record,passphrase)
        if (attempt !== unlockAttempt.current) return
        setKey(unlocked.key)
        if (unlocked.contents.routerKey) setSettings({...builtin,routerKey:unlocked.contents.routerKey,remember:true})
        setPersonal(unlocked.contents.ledger)
        switchData(unlocked.contents.ledger)
      } else {
        const salt = crypto.getRandomValues(new Uint8Array(16))
        const derived = await derive(passphrase,salt)
        const fresh = await persist(null,derived,salt,{ledger:personal})
        setRecord(fresh)
        setKey(derived)
        channel.current?.postMessage('saved')
      }
      close()
    } catch {
      if (attempt !== unlockAttempt.current) return
      setStorageError(locked && panel !== 'Erase' ? 'Check your passphrase. The saved ledger may be damaged or changed. Try again or reload.' :
        'Could not update storage. Check free space or reload if another tab changed the ledger.')
    } finally { setSaving(false) }
  }
  const data = example ? sample : personal
  async function save(next: Ledger, keepScope = false) {
    if (record && key) {
      setRecord(await persist(record,key,record.salt,{ledger:next,routerKey:settings.remember ? settings.routerKey : undefined}))
      channel.current?.postMessage('saved')
    } else if (locked) throw Error('Unlock the saved ledger first.')
    setPersonal(next)
    if (!keepScope) switchData(next)
    close()
  }
  function switchData(next: Ledger) {
    setExample(next === sample)
    setHistory([])
    setExcluded([])
    select(next === sample ? initial : fullRange(next))
  }
  const [query, setQuery] = useState<Query>(initial)
  const [excluded, setExcluded] = useState<string[]>([])
  const answers = useMemo(()=>evaluate(data,query,excluded),[data,query,excluded])
  const [history,setHistory] = useState<{question:string,query:Query,excluded:string[]}[]>([])
  const [question,setQuestion] = useState('')
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const dinner = sample.rows.find(r => r.merchant === 'Juniper')!
  const offer = example && query === initial && !excluded.includes(dinner.id)
  function toggle(id: string) {
    cancel()
    setExcluded(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids,id])
  }
  function select(q: Query, asked = '') {
    setQuestion(asked)
    cancel()
    setError('')
    setDraft('')
    setQuery(q)
  }
  function reset() {
    setHistory([])
    setExcluded([])
    select(example ? initial : fullRange(data))
  }
  function guide(name: string) {
    if (name === 'All spending') select(fullRange(data))
    else if (name === 'Transactions') select({...query, op:'transactions',prior:undefined})
    else if (name === 'Quarterly example') select({...fullRange(data),merchant:'Cedar Kitchen',groupBy:'quarter'},'What do I spend at Cedar Kitchen per quarter?')
    else if (name === 'Dining') select(initial)
    else if (name === 'Recurring') select({ ...fullRange(data), op: 'recurring' })
    else select({ op: 'transactions', from: initial.from, to: initial.to, category: name })
  }
  const guides = !example ? ['All spending','Transactions','Recurring'] : ['Dining', 'Groceries', 'Travel', 'Subscriptions', 'Recurring', 'Quarterly example']
  async function send(plan: ReturnType<typeof prepare>, providerSettings = settings) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])
    setPreview(undefined)
    setPending(true)
    try {
      const raw = await request(plan,providerSettings,signal)
      signal.throwIfAborted()
      const answer = parseIntent(raw,query,data)
      setHistory(previous => [...previous.slice(-19),{question:draft,query:answer,excluded}])
      select(answer,draft)
    } catch (e) {
      if (controller.signal.aborted) return
      setError(signal.aborted ? 'Request timed out. Check your provider before resending.' :
        e instanceof TypeError ? 'Connection blocked or unavailable. Check the server and browser permissions.' : (e as Error).message)
    } finally {
      if (active.current === controller) cancel()
    }
  }
  function ask(using = settings) {
    setError('')
    if (using.provider !== builtin.provider) {
      try {
        const plan = prepare(using,draft,query,data)
        if (using.provider === 'OpenRouter') setPreview(plan)
        else void send(plan,using)
      } catch (e) { setError((e as Error).message) }
      return
    }
    const text = draft.trim().toLowerCase().replace(/\?$/, '')
    const match = guides.find(g => g.toLowerCase() === text || 'what about ' + g.toLowerCase() === text)
    if (match) guide(match)
    else if (offer && text === 'what if i skip that dinner') {
      toggle(dinner.id)
      setDraft('')
      setError('')
    } else if (text) choose('Local',true)
    else setError('Type a question or try a suggested analysis.')
  }
  return <div className="paper" data-theme={dark === undefined ? undefined : dark ? 'dark' : 'light'}>
    <main>
      <header>
        <div className="mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2h16v20l-4-2.5-4 2.5-4-2.5L4 22zM8 7h8M8 11h8M8 15h4" stroke="currentColor" strokeWidth="1.5" fill="none"/></svg>Expense Explorer</div>
        <span className="note">{example ? 'Sample data' : 'My data'} · {locked ? 'Ledger locked' : key ? 'Ledger saved' : 'Temporary'}</span>
        {!!personal.rows.length && <button onClick={() => switchData(example ? personal : sample)}>{example ? 'My ledger' : 'Sample data'}</button>}
        {locked ? <button className="accent" onClick={() => show('Unlock')}>Unlock</button> :
        <button className="accent" disabled={record === undefined} onClick={() => show('Import CSV')}>{example && !personal.rows.length ? 'Use my data' : 'Import CSV'}</button>}
        <button className="note teller" onClick={() => show('Teller.io')}>Teller.io status</button>
        <button aria-label="Switch theme" onClick={() => setDark(!(dark ?? matchMedia('(prefers-color-scheme: dark)').matches))}><Moon className="moon"/><Sun className="sun"/></button>
      </header>
      {panel === 'Teller.io' && <Panel title={panel} close={close}>
        <h3>Bank and credit card accounts</h3>
        <p>Direct access is unavailable. This app can’t yet use Teller to bring in your account details and transactions without statement files.</p>
        <p>We haven’t verified that this browser can securely connect to Teller and read those accounts directly. A key alone doesn’t establish that connection.</p>
        <p className="note">Keep bank credentials and private certificates out of this page. The OpenRouter key is only for interpreting questions.</p>
        {!locked && <button className="primary" onClick={() => show('Import CSV')}>Import a bank CSV</button>}
      </Panel>}
      {unavailable && <p role="status">Storage unavailable or damaged. Use temporary mode or check browser settings and reload.</p>}
      {damaged && <p role="status">The saved ledger is damaged. It will stay untouched unless you erase it.</p>}
      {conflict && <p role="status">Another tab saved a ledger. Your temporary rows are still here. Keep working in this tab or discard them to access the saved ledger.</p>}
      {(stored || !!personal.rows.length) && <div className="actions">
        {!unavailable && !stored && <button onClick={() => show('Save on device')}>Save on device</button>}
        {key && <button onClick={() => { channel.current?.postMessage('lock'); lock() }}>Lock</button>}
        {stored && !conflict && <button onClick={() => show('Erase')}>Erase</button>}
        {!!personal.rows.length && !key && <button onClick={() => show('Discard temporary data')}>Discard temporary data</button>}
      </div>}
      {panel === 'Discard temporary data' && <Panel title={panel} close={close}>
        <p>Clear unsaved transactions and credentials from this tab? This cannot be undone. Any encrypted ledger stays on this device.</p>
        <button className="primary" onClick={lock}>Discard and reset</button>
      </Panel>}
      {['Save on device','Unlock','Erase'].includes(panel) && <Panel title={panel} close={close}>
        <form autoComplete="off" onSubmit={e => { e.preventDefault(); void storage(String(new FormData(e.currentTarget).get('pass') ?? '')) }}>
          {panel === 'Erase' ? <p>Permanently delete this saved ledger and its saved key in this browser? {personal.rows.length ? 'This also clears the open ledger from this tab. ' : ''}Other sites and projects are untouched.</p> : <>
            <p>Encrypted on this device. The ledger locks after five minutes of inactivity. Anyone with access while unlocked can read it.</p>
            <p>Clearing site data or browser eviction can erase it. A forgotten passphrase cannot be recovered. Keep your original files.</p>
            <p>Other scripts on this site share storage. For sensitive data use a separate, trusted origin.</p>
            <label>Passphrase<input name="pass" required type="password" autoComplete="new-password" minLength={locked ? 1 : 12}/></label>
            {!locked && <small>Choose at least 12 characters. Confirmed imports will update your saved ledger.</small>}
          </>}
          {storageError && <p role="alert">{storageError}</p>}
          <button className="primary" disabled={saving}>{saving ? 'Working…' : panel === 'Erase' ? 'Erase permanently' : locked ? 'Open ledger' : 'Encrypt and save'}</button>
        </form>
      </Panel>}
      {panel === 'Import CSV' && <Panel title={panel} close={close}><FileUpload data={personal} save={save}/></Panel>}
      <section className="composer" aria-label="Ask about your spending">
        <form className="prompt" onSubmit={e => { e.preventDefault(); ask() }}>
          <textarea rows={1} aria-label="Ask a question" maxLength={1000} readOnly={pending} autoComplete="off" value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                if (!pending) ask()
              }
            }}
            placeholder={question ? 'Ask a follow-up…' : 'Ask about your spending…'}/>
          {pending ? <button type="button" onClick={cancel}>Cancel request</button> :
            <button aria-label="Ask" title="Ask">Ask <ArrowUpRight /></button>}
        </form>
        <div className="actions models">
          <button className="note" onClick={() => choose()}>{settings.provider} · Settings</button>
          {settings.provider === builtin.provider ? <>
            <button className="accent" onClick={() => choose('OpenRouter')}>OpenRouter BYOK</button>
            <button className="accent" onClick={() => choose('Local')}>Local model</button>
          </> : <small>{settings.provider === 'Local' ?
            localBase(settings.address) + '/chat/completions · ' + settings.localModel : 'OpenRouter · ' + settings.cloudModel}</small>}
        </div>
        {error && <p role="alert">{error}</p>}
        {pending && <p role="status">Analyzing your question…</p>}
        {!!history.length && <details className="history">
          <summary>Recent questions · {history.length}</summary>
          <small>Recalculate with the current ledger. Questions stay in this tab.</small>
          {history.map((item,index) => <button key={index} onClick={e=>{
            setExcluded(item.excluded)
            select(item.query,item.question)
            e.currentTarget.closest('details')!.open=false
          }}>{item.question}</button>)}
          <button className="accent" onClick={reset}>Clear conversation</button>
        </details>}
      </section>
      {!example && <details className="filter"><summary>Filter transactions</summary>
        <form onSubmit={e => {
          e.preventDefault()
          const fields = new FormData(e.currentTarget)
          const get = (s:string) => String(fields.get(s) || '').trim()
          const from = get('from'), to = get('to')
          const prior = get('start') && get('end') ? {from:get('start'),to:get('end')} : undefined
          if (prior && from <= prior.to && prior.from <= to) {
            setError('Choose comparison dates that do not overlap.')
            return
          }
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
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {question && <>Answer for {question} </>}{query.from} through {query.to}. {query.category} {query.merchant}
        {answers.map(r=><span key={r.currency}>{r.currency} {r.now.total===null?'No data':money(r.now.total,r.currency)}</span>)}
      </div>
      <Dashboard answers={answers} question={question} data={data} query={query} example={example} excluded={excluded} toggle={toggle} reset={reset}
        review={example ? undefined : row => { setReview(row); show('Review transaction') }} key={JSON.stringify([question,query])} />
      {review && <Panel title={panel} close={close}>
        <p>{review.date} · {review.merchant} · {money(review.amount,review.currency)}</p>
        <form onSubmit={async e => {
          e.preventDefault()
          const kind = kinds.find(k => k === new FormData(e.currentTarget).get('kind'))
          if (!kind || saving) return
          setSaving(true)
          try {
            await save({...personal, rows:personal.rows.map(r => r.id === review.id ? {...r,kind,reviewed:true} : r)},true)
          } catch { setStorageError('Could not save the classification. Check storage or reload.') }
          finally { setSaving(false) }
        }}>
          <label>Classification<select name="kind" defaultValue={review.kind}>
            {kinds.filter(k => !(k === 'Refund' && review.amount > 0 || k === 'Purchase' && review.amount < 0)).map(k => <option key={k}>{k}</option>)}
          </select></label>
          {storageError && <p role="alert">{storageError}</p>}
          <button className="primary" disabled={saving}>Update classification</button>
        </form>
      </Panel>}
      {(panel === 'Question settings' || panel === 'Choose a model') && <Panel title={panel} close={close}>
        {panel==='Choose a model' && <p>Use a local model or bring an OpenRouter key for custom analysis. Your draft stays here if you cancel.</p>}
        <QuestionSettings settings={{...settings,provider}} asking={panel==='Choose a model'} apply={configure} unlocked={!!key}/>
      </Panel>}
      {preview && <Panel title="Review question" close={cancel}>
        <p>OpenRouter and the downstream provider for {settings.cloudModel} will receive this content. Charges and their data policies may apply.</p>
        <small>{preview.url} · Authorization uses your OpenRouter key.</small>
        <pre>{preview.body}</pre>
        <button className="primary" onClick={() => send(preview)}>Send once</button>
      </Panel>}
      <div className="actions guides">
        <small>Try a calculation</small>
        {guides.map(g => <button key={g} onClick={() => guide(g)}>{g}</button>)}
      </div>
    </main>
  </div>
}
export default App
