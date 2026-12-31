import { useMemo, useState } from 'react'
import { accept, columns, defaults, mappingFor, parseCSV, previewImport, sampleCSV, type Choices, type Mapping } from '../lib/import'
import { kinds, money, type Kind, type Ledger } from '../lib/ledger'

export function FileUpload({data, save}: {data: Ledger, save:(next:Ledger) => Promise<void>}) {
  const [file,setFile] = useState<{text:string,hash:string}>()
  const [mapping,setMapping] = useState(defaults)
  const [choices,setChoices] = useState<Choices>({})
  const [status,setStatus] = useState('')
  const [busy,setBusy] = useState(false)
  const [limit,setLimit] = useState(25)
  function change(update: Partial<Mapping>) {
    setMapping({...mapping,...update,...('account' in update ? {correct:false} : {})})
    setChoices({})
    setStatus('')
  }
  async function read(input: File) {
    setFile(undefined)
    setBusy(true)
    setStatus('Reading locally…')
    setChoices({})
    setLimit(25)
    try {
      if (input.size > 2_000_000) throw Error('Choose a file under 2 MB.')
      const bytes = await input.arrayBuffer()
      const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes)
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), n => n.toString(16).padStart(2,'0')).join('')
      const header = text.split(/[\r\n]/,1)[0]
      const separator = [';', '\t', ','].sort((a,b) => header.split(b).length - header.split(a).length)[0]
      setMapping({...defaults,separator,account:mapping.account,source:mapping.source,currency:mapping.currency})
      setFile({text,hash})
      setStatus('')
    } catch { setStatus('Could not read this file. Choose a UTF-8 CSV under 2 MB on HTTPS or localhost.') }
    finally { setBusy(false) }
  }
  const result = useMemo(() => {
    if (!file) return {}
    let headers: string[] = []
    try {
      headers = parseCSV(file.text,mapping.separator)[0] ?? []
      return { headers, preview:previewImport(file.text,mapping,data,file.hash) }
    } catch (e) { return {headers, problem:(e as Error).message} }
  },[data,file,mapping])
  const { headers = [], preview, problem } = result
  const map = mappingFor(headers,mapping.map)
  const conflicts = new Map(preview?.conflicts.map(c => [c.row.id,c.candidates]))
  const ordered = preview && [...preview.conflicts.map(c => c.row),...preview.rows.filter(r => !conflicts.has(r.id))]
  // Only offer bulk skip for unambiguous one-to-one overlaps with earlier files.
  const matched = new Map<string,string[]>()
  for (const {row,candidates} of preview?.conflicts ?? []) {
    if (candidates.length !== 1) continue
    const c = candidates[0]
    if (row.file !== c.file && row.merchant === c.merchant && row.date === c.date &&
        row.amount === c.amount && row.currency === c.currency && row.kind === c.kind &&
        row.category === c.category && row.source === c.source && row.bankId === c.bankId) {
      const ids = matched.get(c.id) ?? []
      ids.push(row.id)
      matched.set(c.id,ids)
    }
  }
  const exact = [...matched.values()].flatMap(ids => ids.length === 1 ? ids : [])
  const ready = preview && !preview.replay && preview.valid
    && (!preview.correcting || !preview.rejected.length)
    && preview.conflicts.every(c => choices[c.row.id]?.action)
  async function confirm() {
    if (!preview || !ready || busy) return
    setBusy(true)
    try { await save(accept(data,preview,choices)) }
    catch (e) { setStatus((e as Error).message); setBusy(false) }
  }
  return <>
    <h3>Bank and credit card accounts</h3>
    <p className="note">Teller.io access is unavailable. This app can’t yet retrieve account details or transactions directly. No bank key is collected.</p>
    <h3>Import a file instead</h3>
    <p>Choose a bank export or try the fictional file. Sample and imported ledgers stay separate.</p>
    <a download="sample.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent(sampleCSV)}>Download sample CSV</a>
    <label>Bank CSV<input type="file" accept=".csv,text/csv" disabled={busy}
      onChange={e => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = '' }}/></label>
    {status && <p role="alert">{status}</p>}
    {file && <fieldset disabled={busy}>
      <legend>Check the file</legend>
      <div className="fields">
        <label>Bank or source<input value={mapping.source} maxLength={60} onChange={e => change({source:e.target.value})}/></label>
        <label>Account label<input value={mapping.account} maxLength={60} onChange={e => change({account:e.target.value})}/></label>
        <label>Currency<input value={mapping.currency} maxLength={3} onChange={e => change({currency:e.target.value.toUpperCase()})}/></label>
        <label>Separator<select value={mapping.separator} onChange={e => change({separator:e.target.value,map:{}})}>
          <option value=",">Comma</option><option value=";">Semicolon</option><option value={'\t'}>Tab</option></select></label>
        <label>Date order<select value={mapping.order} onChange={e => change({order:e.target.value})}>
          <option value="YMD">Year / month / day</option><option value="DMY">Day / month / year</option><option value="MDY">Month / day / year</option></select></label>
        <label>Decimal mark<select value={mapping.decimal} onChange={e => change({decimal:e.target.value})}>
          <option value=".">Point · 1,234.56</option><option value=",">Comma · 1.234,56</option></select></label>
        {map.amount >= 0 && <label>Spending sign<select value={mapping.sign} onChange={e => change({sign:e.target.value})}>
          <option value="negative">Negative debit</option><option value="positive">Positive debit</option></select></label>}
      </div>
      <details><summary>Map columns</summary>
        <div className="fields">{columns.map(k => <label key={k}>{k}
          <select value={map[k]} onChange={e => change({map:{...mapping.map,[k]:Number(e.target.value)}})}>
            <option value={-1}>None</option>{headers.map((h,i) => <option key={i} value={i}>{i+1} · {h}</option>)}
          </select>
        </label>)}</div>
      </details>
      <p className="note">Optional · Confirm complete statement dates for this account and currency. Otherwise totals are partial.</p>
      <div className="fields">{(['from','to'] as const).map(k => <label key={k}>Statement {k}
        <input type="date" value={mapping[k]} onChange={e => change({[k]:e.target.value})}/></label>)}</div>
      {problem && <p role="alert">{problem}</p>}
      {preview && (preview.replay ? <>
        <p>Already imported for this account. No changes.</p>
        <button className="accent" onClick={() => {
          const dates = preview.previous?.coverage[0]
          change({correct:true,from:dates?.from ?? '',to:dates?.to ?? ''})
        }}>Correct this import</button>
      </> : <>
        {preview.correcting && <p>Replace the {preview.replaced} rows and statement dates from this file. Check the mapping, classifications and any overlaps again. Resolve all rejected rows first. Overlapping statements that relied on this file may need their dates confirmed again.</p>}
        <h3>{preview.rows.length - preview.conflicts.length} accepted · {preview.rejected.length} rejected · {preview.duplicates} duplicates · {preview.conflicts.length} to resolve</h3>
        {!!preview.zeroRows && <p>{preview.zeroRows} zero-value rows ignored.</p>}
        {!!exact.length && <div className="actions">
          <button onClick={() => {
            const next = {...choices}
            for (const id of exact) next[id] = {...next[id],action:'skip'}
            setChoices(next)
          }}>Skip exact matches</button>
          <span>{exact.length} matching rows · Check each choice before confirming.</span>
        </div>}
        {!!preview.rejected.length && <details><summary>Review rejected rows · coverage stays partial</summary>
          {preview.rejected.map(r => <p key={r}>{r}</p>)}</details>}
        <p>Confirm debits as posted purchases unless marked otherwise. Unresolved credits stay separate unless you choose Refund.</p>
        {ordered?.slice(0,limit).map(r => {
          const matches = conflicts.get(r.id)
          const choice = choices[r.id]
          return <div className="preview" key={r.id}>
            <div>{r.date} · {r.merchant} · {money(r.amount,r.currency)}<small>{r.category} · {r.bankId || 'No transaction ID'}</small></div>
            <select aria-label={'Classification for ' + r.merchant} value={choice?.kind ?? r.kind}
              onChange={e => setChoices({...choices,[r.id]:{...choice,kind:e.target.value as Kind}})}>
              {kinds.filter(k => !(k === 'Refund' && r.amount > 0 || k === 'Purchase' && r.amount < 0)).map(k => <option key={k}>{k}</option>)}
            </select>
            {matches && <div className="match">
              {matches.map(c => <p key={c.id}>Possible match · {c.merchant} · {c.date} · {money(c.amount,c.currency)} · {c.kind} · {c.bankId}</p>)}
              <label>Resolve row {r.id.split(':')[1]}<select value={choice?.action ?? ''}
                onChange={e => setChoices({...choices,[r.id]:{...choice,action:e.target.value}})}>
                <option value="">Choose…</option><option value="skip">Skip duplicate</option><option value="keep">Keep both</option>
                {matches.filter(c => c.kind === 'Pending' && r.kind !== 'Pending').map(c =>
                  <option key={c.id} value={c.id}>Replace pending{matches.length > 1 ? ' · ' + c.date + ' · ' + money(c.amount,c.currency) + ' ' + c.bankId : ''}</option>)}
              </select></label>
            </div>}
          </div>
        })}
        {ordered && ordered.length > limit && <button onClick={() => setLimit(limit + 50)}>Show more rows</button>}
        <button className="primary" disabled={!ready} onClick={confirm}>{preview.correcting ? 'Replace import' : 'Confirm import'}</button>
      </>)}
    </fieldset>}
  </>
}
