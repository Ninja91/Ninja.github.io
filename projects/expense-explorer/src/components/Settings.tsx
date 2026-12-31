import { useEffect, useRef, useState } from 'react'
import { builtin, localBase, router, type Settings } from '../api/client'

export function QuestionSettings({settings, apply, unlocked, asking}: {
  asking:boolean
  settings: Settings, apply:(next:Settings)=>Promise<void>, unlocked:boolean
}) {
  const [next,setNext] = useState(settings)
  const [models,setModels] = useState<string[]>([])
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  const test = useRef<AbortController | null>(null)
  useEffect(() => () => test.current?.abort(),[])
  function update(fields: Partial<Settings>) {
    test.current?.abort()
    test.current = null
    setMessage('')
    if ('address' in fields || 'provider' in fields) setModels([])
    setNext({...next,...fields})
  }
  async function probe() {
    const controller = new AbortController()
    test.current?.abort()
    test.current = controller
    try {
      const url = localBase(next.address) + '/models'
      setMessage('Testing ' + url)
      const response = await fetch(url,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(5000)])})
      if (!response.ok) throw Error()
      const {data} = await response.json()
      if (!Array.isArray(data)) throw Error()
      if (controller.signal.aborted) return
      const ids = data.map(m=>m?.id).filter(id=>typeof id==='string' && id.trim() && id.length<=160)
      setModels(ids)
      setMessage(ids.length ? 'Model list reached. Choose a model and ask a question to test inference.' : 'Server reached. No models listed.')
    } catch { if (!controller.signal.aborted) setMessage('Could not reach the model list. Check loopback, server and browser permissions.') }
  }
  async function save() {
    if (busy) return
    setBusy(true)
    try {
      if (next.provider === 'Local') {
        localBase(next.address)
        if (!next.localModel.trim()) throw Error('Enter a local model ID.')
      }
      if (next.provider === 'OpenRouter' && (!next.cloudModel.trim() || !next.routerKey.trim())) throw Error('Enter the model ID and your OpenRouter key.')
      await apply(next)
    } catch (e) { setMessage((e as Error).message); setBusy(false) }
  }
  return <form autoComplete="off" onSubmit={e => { e.preventDefault(); void save() }}>
    <label>Provider<select value={next.provider} onChange={e => update({provider:e.target.value as Settings['provider']})}>
      {!asking && <option>{builtin.provider}</option>}<option>Local</option><option>OpenRouter</option>
    </select></label>
    {next.provider === 'Local' && <>
      <p>Use a running OpenAI-compatible server on this device. Your question, dates and filter types go directly to it. Check its logging and forwarding settings.</p>
      <label>Loopback address<input value={next.address} onChange={e => update({address:e.target.value.trim()})}/></label>
      <label>Model ID<input list="local-models" placeholder="Type an ID or test the connection" maxLength={160} value={next.localModel} onChange={e => update({localModel:e.target.value})}/></label>
      <datalist id="local-models">{models.map(id=><option key={id} value={id}/>)}</datalist>
      <button type="button" className="accent" onClick={probe}>Test connection</button>
      <small>Test connection lists models from /v1/models. Questions go to /v1/chat/completions. Check that your server accepts this page’s origin.</small>
    </>}
    {next.provider === 'OpenRouter' && <>
      <p>Every question has a send preview. OpenRouter and its downstream provider can process what you send and fees may apply.</p>
      <small>{router}</small>
      <label>Model ID<input maxLength={160} placeholder="provider/model" value={next.cloudModel} onChange={e => update({cloudModel:e.target.value})}/></label>
      <label>OpenRouter key<input type="password" autoComplete="new-password" maxLength={512} value={next.routerKey} onChange={e => update({routerKey:e.target.value.trim()})}/></label>
      {unlocked ? <label><input type="checkbox" checked={next.remember} onChange={e => update({remember:e.target.checked})}/> Save key in encrypted ledger</label> :
        <small>Key stays in memory. Save and unlock a ledger to enable encrypted key storage.</small>}
    </>}
    {next.provider === builtin.provider && <p>Guided questions run entirely in the browser. Choose a model for free-form questions.</p>}
    {!asking && next.routerKey && <button type="button" onClick={() => update({routerKey:'',remember:false,provider:builtin.provider})}>Forget key on apply</button>}
    {message && <p role="status">{message}</p>}
    <div><button className="primary" disabled={busy}>{!asking?'Apply settings':next.provider==='OpenRouter'?'Review question':'Ask local model'}</button></div>
  </form>
}
