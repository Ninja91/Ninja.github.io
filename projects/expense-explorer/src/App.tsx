import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Moon, Sun } from 'lucide-react'
import { builtin, localBase, parseIntent, prepare, request, type Settings } from './api/client'
import { QuestionSettings } from './components/Settings'
import { FileUpload } from './components/FileUpload'
import { Panel } from './components/Panel'
import { Dashboard } from './components/Dashboard'
import { fullRange, initial, sample, empty, type Ledger, type Query } from './lib/ledger'

import { channelName, derive, erase, persist, readVault, unseal, type Envelope } from './lib/vault'

function App() {
  const [session,setSession] = useState(0)
  const lock = useCallback(() => setSession(n => n + 1),[])
  return <Journal key={session} lock={lock}/>
}

function Journal({lock}: {lock:()=>void}) {
  const [record,setRecord] = useState<Envelope | null>()
  const [key,setKey] = useState<CryptoKey>()
  const [unavailable,setUnavailable] = useState(false)
  const [saving,setSaving] = useState(false)
  const [storageError,setStorageError] = useState('')
  const channel = useRef<BroadcastChannel | null>(null)
  const locked = !!record && !key
  useEffect(() => {
    let active = true
    readVault().then(r => { if (active) setRecord(r) }).catch(() => {
      if (active) { setUnavailable(true); setRecord(null) }
    })
    if (typeof BroadcastChannel === 'function') channel.current = new BroadcastChannel(channelName)
    return () => { active = false; channel.current?.close() }
  },[])
  useEffect(() => {
    const bus = channel.current
    if (bus) bus.onmessage = () => {
      if (record) lock()
      else readVault().then(setRecord).catch(() => setUnavailable(true))
    }
    return () => { if (bus) bus.onmessage = null }
  },[record,lock])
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
      else if (!document.hidden) readVault().then(r => { if (r?.revision !== record?.revision) lock() }).catch(lock)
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
  }
  const [personal, setPersonal] = useState<Ledger>(empty)
  const [example, setExample] = useState(true)
  const [panel, setPanel] = useState('')
  const close = () => { setPanel(''); setStorageError('') }
  async function storage(passphrase: string) {
    if (saving) return
    setSaving(true)
    try {
      if (panel === 'Erase' && record) {
        await erase(record)
        channel.current?.postMessage('deleted')
        lock()
      } else if (record) {
        const unlocked = await unseal(record,passphrase)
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
      setStorageError(locked && panel !== 'Erase' ? 'Check your passphrase. The saved ledger may be damaged or changed. Try again or reload.' :
        'Could not update storage. Check free space or reload if another tab changed the ledger.')
    } finally { setSaving(false) }
  }
  const data = example ? sample : personal
  async function save(next: Ledger) {
    if (record && key) {
      setRecord(await persist(record,key,record.salt,{ledger:next,routerKey:settings.remember ? settings.routerKey : undefined}))
      channel.current?.postMessage('saved')
    } else if (record) throw Error('Unlock the saved ledger first.')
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
    cancel()
    setExcluded(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids,id])
  }
  function select(q: Query) {
    cancel()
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
  async function send(plan: ReturnType<typeof prepare>) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])
    setPreview(undefined)
    setPending(true)
    try {
      const raw = await request(plan,settings,signal)
      signal.throwIfAborted()
      select(parseIntent(raw,query,data))
    } catch (e) {
      if (controller.signal.aborted) return
      setError(signal.aborted ? 'Request timed out. Check your provider before resending.' :
        e instanceof TypeError ? 'Connection blocked or unavailable. Check the server and browser permissions.' : (e as Error).message)
    } finally {
      if (active.current === controller) cancel()
    }
  }
  function ask() {
    setError('')
    if (settings.provider !== builtin.provider) {
      try {
        const plan = prepare(settings,draft,query,data)
        if (settings.provider === 'OpenRouter') setPreview(plan)
        else void send(plan)
      } catch (e) { setError((e as Error).message) }
      return
    }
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
        <span className="note">{example ? 'Sample data' : 'My data'} · {locked ? 'Ledger locked' : key ? 'Ledger saved' : 'Temporary'}</span>
        {!!personal.rows.length && <button onClick={() => switchData(example ? personal : sample)}>{example ? 'My ledger' : 'Sample data'}</button>}
        {locked ? <button className="accent" onClick={() => show('Unlock')}>Unlock</button> :
        <button className="accent" disabled={record === undefined} onClick={() => show('Import CSV')}>{example && !personal.rows.length ? 'Use my data' : 'Import CSV'}</button>}
        <button aria-label="Switch theme" onClick={() => setDark(!(dark ?? matchMedia('(prefers-color-scheme: dark)').matches))}><Moon className="moon"/><Sun className="sun"/></button>
      </header>
      {unavailable && <p role="status">Storage unavailable or damaged. Use temporary mode or check browser settings and reload.</p>}
      {(record || !!personal.rows.length) && <div className="actions">
        {!unavailable && !record && <button onClick={() => show('Save on device')}>Save on device</button>}
        {key && <button onClick={() => { channel.current?.postMessage('lock'); lock() }}>Lock</button>}
        {record && <button onClick={() => show('Erase')}>Erase</button>}
      </div>}
      {['Save on device','Unlock','Erase'].includes(panel) && <Panel title={panel} close={close}>
        <form autoComplete="off" onSubmit={e => { e.preventDefault(); void storage(String(new FormData(e.currentTarget).get('pass') ?? '')) }}>
          {panel === 'Erase' ? <p>Permanently delete this saved ledger and its saved key in this browser? Other sites and projects are untouched.</p> : <>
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
      {panel === 'Question settings' && <Panel title={panel} close={close}>
        <QuestionSettings settings={settings} apply={configure} unlocked={!!key}/>
      </Panel>}
      {preview && <Panel title="Review question" close={cancel}>
        <p>OpenRouter and the downstream provider for {settings.cloudModel} will receive this content. Charges and their data policies may apply.</p>
        <small>{preview.url} · Authorization uses your OpenRouter key.</small>
        <pre>{preview.body}</pre>
        <button className="primary" onClick={() => send(preview)}>Send once</button>
      </Panel>}
      <footer>
        <form className="prompt" onSubmit={e => { e.preventDefault(); ask() }}>
          <input aria-label="Ask a question" maxLength={1000} readOnly={pending} autoComplete="off" value={draft} onChange={e => setDraft(e.target.value)}
            placeholder={offer && settings.provider === builtin.provider ? 'What if I skip that dinner?' : 'Ask about this spending…'}/>
          {pending ? <button type="button" onClick={cancel}>Cancel request</button> :
            <button aria-label="Ask"><ArrowUpRight /></button>}
        </form>
        {error && <p role="alert">{error}</p>}
        <div className="actions guides">
          <button className="note" aria-label="Question settings" onClick={() => show('Question settings')}>{settings.provider} · Settings</button>
          {guides.map(g => <button key={g} onClick={() => guide(g)}>{g}</button>)}
        </div>
        {settings.provider !== builtin.provider && <small>{settings.provider === 'Local' ?
          localBase(settings.address) + '/chat/completions · ' + settings.localModel : 'OpenRouter · ' + settings.cloudModel} · Shortcuts use built-in calculations.</small>}
        {pending && <p role="status">Waiting for a model interpretation…</p>}
      </footer>
    </main>
  </div>
}
export default App
