import { kinds, mergeCoverage, sample, validDate, type Ledger, type Row, type Kind } from './ledger.ts'

export const columns = ['date','description','amount','debit','credit','category','id','type','status','currency'] as const
type Column = typeof columns[number]
export const defaults = {
  account: 'Checking', source: 'Bank', currency: 'USD', order: 'YMD', decimal: '.', separator: ',',
  sign: 'negative', from: '', to: '', correct: false, map: {} as Partial<Record<Column,number>>
}
export type Mapping = typeof defaults
export const sampleCSV = ['Date,Description,Amount,Category,ID,Currency',
  ...sample.rows.map(r => [r.date, '"' + r.merchant.replaceAll('"','""') + '"',
    (-r.amount/100).toFixed(2), r.category, r.id, r.currency].join(','))
].join('\r\n')

export function parseCSV(text: string, separator: string) {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false, closed = false
  for (let i = 0; i <= text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === undefined) throw Error('Unclosed quote. Check the CSV.')
      if (c !== '"') cell += c
      else if (text[i+1] === '"') { cell += '"'; i++ }
      else { quoted = false; closed = true }
    } else if (c === separator || c === '\r' || c === '\n' || c === undefined) {
      row.push(cell.trim())
      if (row.length > 64) throw Error('Choose a CSV with 64 columns or fewer.')
      cell = ''
      closed = false
      if (c !== separator) {
        if (row.some(Boolean)) rows.push(row)
        if (rows.length > 2001) throw Error('Split the CSV into files of up to 2,000 rows.')
        row = []
        if (c === '\r' && text[i+1] === '\n') i++
      }
    } else if (closed || (c === '"' && cell)) throw Error('Unexpected text around a quote. Check the separator.')
    else if (c === '"') quoted = true
    else cell += c
  }
  return rows
}

export function mappingFor(headers: string[], overrides: Mapping['map']) {
  const aliases: Partial<Record<Column,string[]>> = {
    date: ['transaction date','posted date'], description: ['merchant','name','payee','memo'],
    id: ['transaction id'], amount: ['signed amount'], type: ['transaction type']
  }
  return Object.fromEntries(columns.map(k => [k, overrides[k] ?? headers.findIndex(h =>
    [k,...aliases[k] ?? []].includes(h.toLowerCase()))])) as Record<Column,number>
}

function parseDate(input: string, order: string) {
  const parts = input.split(/[./-]/)
  const [y,m,d] = ['Y','M','D'].map(k => parts[order.indexOf(k)]?.padStart(2,'0'))
  const date = [y,m,d].join('-')
  if (parts.length !== 3 || !parts.every(p => /^\d+$/.test(p)) || !validDate(date)) throw Error('Invalid date or date order')
  return date
}

function minorUnits(s: string, decimal: string, currency: string) {
  const digits = new Intl.NumberFormat('en', { style:'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  const [whole, fraction = '', extra] = s.replace(/^[+-]/,'').split(decimal)
  const grouped = decimal === '.' ? /^\d{1,3}(,\d{3})+$/ : /^\d{1,3}(\.\d{3})+$/
  if (extra !== undefined || (!/^\d+$/.test(whole) && !grouped.test(whole))
    || !/^\d*$/.test(fraction) || fraction.length > digits || s.endsWith(decimal)) throw Error('Check decimal format and currency precision')
  const amount = Number(whole.replace(/[.,]/g,'') + fraction.padEnd(digits,'0'))
  // At most 10,000 rows keeps sums and differences within safe integer precision.
  if (amount > 100_000_000_000) throw Error('Oversized amount')
  return s.startsWith('-') ? -amount : amount
}

function classify(status: string, type: string, amount: number): Kind {
  if (/^pending$/i.test(status) || /^pending$/i.test(type)) return 'Pending'
  if (status && !/^(posted|settled|completed)$/i.test(status)) return 'Unresolved'
  if (/^sale$/i.test(type) && amount > 0) return 'Purchase'
  if (/^return$/i.test(type) && amount < 0) return 'Refund'
  if (!type || /^(debit|credit)$/i.test(type)) return amount > 0 ? 'Purchase' : 'Unresolved'
  const kind = kinds.find(k => k.toLowerCase() === type.toLowerCase())
  if (!kind || (kind === 'Purchase' && amount < 0) || (kind === 'Refund' && amount > 0)) return 'Unresolved'
  return kind
}

export type Choice = { kind?: Kind, action?: string }
export type Choices = Record<string,Choice>
export type Preview = ReturnType<typeof previewImport>
export function previewImport(text: string, m: Mapping, data: Ledger, hash: string) {
  const account = m.account.trim(), source = m.source.trim(), currency = m.currency.trim().toUpperCase()
  if (!account || !source || !Intl.supportedValuesOf('currency').includes(currency)) throw Error('Choose an account, bank and valid currency.')
  if ((m.from || m.to) && (!validDate(m.from) || !validDate(m.to) || m.from > m.to)) throw Error('Check both statement dates.')
  const [headers = [], ...lines] = parseCSV(text, m.separator)
  const map = mappingFor(headers, m.map)
  if (map.date < 0 || map.description < 0 || (map.amount < 0 && map.debit < 0 && map.credit < 0)) throw Error('Map date, description and amount or debit/credit columns.')
  const indexes = Object.values(map).filter(n => n >= 0)
  if (new Set(indexes).size !== indexes.length || (map.amount >= 0 && (map.debit >= 0 || map.credit >= 0))) throw Error('Use each column once. Choose signed amount or debit/credit.')
  const file = JSON.stringify([account,hash])
  const previous = data.files.find(f => f.id === file)
  const correcting = !!previous && m.correct
  const replay = !!previous && !correcting
  const replaced = new Map(data.rows.filter(r => r.file === file).map(r => [r.id,r]))
  const rejected: string[] = []
  const rows: Row[] = []
  const conflicts: { row: Row, candidates: Row[] }[] = []
  const dependencies = new Set<string>()
  const index = new Map<string,Row[]>()
  const keys = (r:Row) => [
    JSON.stringify([r.currency,r.merchant.toLowerCase()]),
    ...(r.bankId ? [JSON.stringify(['id',r.source,r.bankId])] : [])
  ]
  function add(row: Row) {
    for (const key of keys(row)) {
      const matches = index.get(key) ?? []
      matches.push(row)
      index.set(key,matches)
    }
  }
  for (const r of data.rows) if (r.account === account && r.file !== file) add(r)
  let duplicates = 0
  let zeroRows = 0
  if (!replay) lines.forEach((cells, i) => {
    try {
      if (cells.length !== headers.length || cells.some(s => s.length > 300)) throw Error('Wrong column count or field over 300 characters')
      const get = (k: Column) => cells[map[k]] ?? ''
      const merchant = get('description')
      if (!merchant) throw Error('Missing description')
      if (get('currency') && get('currency').toUpperCase() !== currency) throw Error('Different currency. Split the file by currency.')
      const date = parseDate(get('date'),m.order)
      if (m.from && (date < m.from || date > m.to)) throw Error('Outside statement dates')
      let amount: number
      if (map.amount >= 0) amount = minorUnits(get('amount'),m.decimal,currency) * (m.sign === 'negative' ? -1 : 1)
      else {
        const [debit,credit] = [get('debit'),get('credit')].map(s =>
          !s || /^0+([.,]0+)?$/.test(s) ? 0 : minorUnits(s,m.decimal,currency))
        if ((!get('debit') && !get('credit')) || (debit && credit) || debit < 0 || credit < 0) throw Error('Use one positive debit or credit')
        amount = debit - credit
      }
      if (!amount) { zeroRows++; return }
      const bankId = get('id')
      const row: Row = { id: hash + ':' + (i+2) + ':' + account, merchant, date, amount, currency, account, file,
        category: get('category') || 'Uncategorized', source, bankId, kind: classify(get('status'),get('type'),amount) }
      const prior = replaced.get(row.id)
      if (prior?.reviewed && prior.merchant === merchant && prior.amount === amount && prior.currency === currency) {
        row.kind = prior.kind
        row.reviewed = true
      }
      const candidates: Row[] = []
      for (const other of new Set(keys(row).flatMap(k => index.get(k) ?? []))) {
        const sameId = bankId && other.source === source && other.bankId === bankId
        const sameDetail = other.currency === currency && other.merchant.toLowerCase() === merchant.toLowerCase()
        const exact = sameDetail && date === other.date && amount === other.amount
        if (sameId && exact && other.kind === row.kind && other.category === row.category) {
          if (other.file && other.file!==file) dependencies.add(other.file)
          duplicates++
          return
        }
        const differentIds = bankId && other.bankId && other.source === source && bankId !== other.bankId
        const pending = (other.kind === 'Pending') !== (row.kind === 'Pending')
        if (sameId || (pending && sameDetail && Math.abs(Date.parse(date) - Date.parse(other.date)) <= 14 * 86400000)
          || (exact && !differentIds && other.file !== file)) candidates.push(other)
      }
      rows.push(row)
      add(row)
      if (candidates.length) conflicts.push({row, candidates})
    } catch (e) { rejected.push('Row ' + (i+2) + ' · ' + (e as Error).message) }
  })
  const coverage = m.from && !rejected.length ? [{account, currency, from:m.from, to:m.to}] : []
  const valid = rows.length>0 || (data.rows.some(r=>r.file!==file) && (duplicates>0 || (zeroRows>0 && coverage.length>0)))
  return { file, replay, valid, dependencies:[...dependencies], rows, rejected, duplicates, conflicts, coverage, correcting, previous, zeroRows, replaced:replaced.size }
}

export function accept(data: Ledger, preview: Preview, choices: Choices): Ledger {
  if (preview.replay) return data
  if (!preview.valid || (preview.correcting && preview.rejected.length)) throw Error('Resolve rejected rows before replacing this import.')
  const dependencies = new Set(preview.dependencies)
  const remove = new Set<string>()
  for (const {row,candidates} of preview.conflicts) {
    const action = choices[row.id]?.action
    if (!action) throw Error('Resolve all potential duplicates first.')
    if (action === 'skip') {
      remove.add(row.id)
      for (const match of candidates) if (match.file && match.file!==preview.file) dependencies.add(match.file)
    } else if (action !== 'keep') {
      if (!candidates.some(r => r.id === action && r.kind === 'Pending') || remove.has(action)) throw Error('Choose a distinct pending item.')
      remove.add(action)
    }
  }
  const added = preview.rows.map(r => choices[r.id]?.kind ? {...r,kind:choices[r.id].kind!,reviewed:true} : r)
  const retained = data.rows.filter(r => r.file !== preview.file)
  const rows = [...retained,...added].filter(r => !remove.has(r.id))
  if (!rows.length || rows.length > 10000) throw Error('Keep between 1 and 10,000 transactions.')
  // An overlapping statement skipped rows owned by the corrected file. Reconfirm it before claiming zero.
  const files = data.files.filter(f => f.id !== preview.file).map(f => {
    if (!preview.correcting) return f
    const depends = f.dependsOn?.includes(preview.file) ?? f.coverage.some(c =>
      data.rows.some(r => r.file===preview.file && r.account===c.account && r.currency===c.currency && r.date>=c.from && r.date<=c.to))
    return depends ? {...f,coverage:[]} : f
  })
  files.push({id:preview.file, coverage:preview.coverage,dependsOn:[...dependencies]})
  return { rows, coverage:mergeCoverage(files.flatMap(f => f.coverage)), files }
}
