export const kinds = ['Purchase', 'Refund', 'Pending', 'Transfer', 'Card payment', 'Income', 'Unresolved'] as const
export type Kind = typeof kinds[number]
export type Row = {
  id: string, account: string, date: string, merchant: string, category: string,
  currency: string, amount: number, kind: Kind, bankId?: string, source?: string, file?: string
}
export type Period = { from: string, to: string }
export type Coverage = Period & { account: string, currency: string }
export type Ledger = { rows: Row[], coverage: Coverage[], files: { id: string, coverage: Coverage[] }[] }
export type Query = Period & {
  op: 'total' | 'transactions' | 'compare' | 'recurring'
  prior?: Period, merchant?: string, category?: string, account?: string, currency?: string
}
export const empty: Ledger = { rows: [], coverage: [], files: [] }
export const initial: Query = {
  op: 'compare', category: 'Dining', from: '2026-03-01', to: '2026-03-31',
  prior: { from: '2026-02-01', to: '2026-02-28' }
}
const entries: [string, string, string, number][] = [
  ['02-02', 'Cedar Kitchen', 'Dining', 5100],
  ['02-07', 'Pike Pantry', 'Groceries', 8100],
  ['02-09', 'The Nook', 'Dining', 3950],
  ['02-12', 'Streamline', 'Subscriptions', 1299],
  ['02-16', 'Olive & Rye', 'Dining', 6200],
  ['02-25', 'North Pier', 'Dining', 7350],
  ['03-02', 'Cedar Kitchen', 'Dining', 4750],
  ['03-04', 'Pike Pantry', 'Groceries', 7825],
  ['03-08', 'The Nook', 'Dining', 3650],
  ['03-12', 'Streamline', 'Subscriptions', 1299],
  ['03-14', 'Juniper', 'Dining', 9600],
  ['03-18', 'Sound Ferry', 'Travel', 4250],
  ['03-22', 'Olive & Rye', 'Dining', 7100],
  ['03-31', 'North Pier', 'Dining', 5900],
]
export const sample: Ledger = {
  rows: entries.map(([date, merchant, category, amount], i) => ({
    id: String(i), account: 'Sample', date: '2026-' + date, merchant, category,
    amount, currency: 'USD', kind: 'Purchase'
  })),
  coverage: [{ account: 'Sample', currency: 'USD', from: '2026-02-01', to: '2026-03-31' }],
  files: []
}
export function validDate(s: string) {
  return /^(19|20)\d\d-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s))
    && new Date(s).toISOString().slice(0,10) === s
}
export function dateLabel(date: string, year = false) {
  return new Date(date).toLocaleDateString('en-US', {
    timeZone: 'UTC', month: 'short', day: 'numeric', year: year ? 'numeric' : undefined
  })
}
export function range({from,to}: Period) {
  return dateLabel(from, from.slice(0,4) !== to.slice(0,4)) + ' – ' + dateLabel(to, true)
}
export function money(amount: number, currency: string, signed = false) {
  const sign = amount < 0 ? '−' : signed && amount > 0 ? '+' : ''
  const format = new Intl.NumberFormat('en-US', { style: 'currency', currency })
  return sign + format.format(Math.abs(amount) / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2))
}
export function fullRange(data: Ledger): Query {
  const days = [...data.rows.map(r => r.date), ...data.coverage.flatMap(c => [c.from, c.to])].sort()
  return { op: 'total', from: days[0], to: days[days.length - 1] }
}
export function mergeCoverage(coverage: Coverage[]) {
  const merged: Coverage[] = []
  for (const c of [...coverage].sort((a,b) => a.from.localeCompare(b.from))) {
    const last = merged.find(r => r.account === c.account && r.currency === c.currency
      && Date.parse(c.from) <= Date.parse(r.to) + 86400000)
    if (!last) merged.push({ ...c })
    else if (c.to > last.to) last.to = c.to
  }
  return merged
}
const sum = (rows: Row[]) => rows.reduce((n, row) => n + row.amount, 0)

function recurring(rows: Row[]) {
  const groups = new Map<string, Row[]>()
  const matches = new Set<string>()
  for (const row of rows) {
    if (row.kind !== 'Purchase') continue
    const key = JSON.stringify([row.account, row.merchant.toLowerCase(), row.amount])
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }
  for (const group of groups.values()) {
    const days = new Set(group.map(r => Date.parse(r.date)))
    for (const r of group) {
      const day = Date.parse(r.date)
      for (let gap = 26; gap <= 35; gap++) {
        if (days.has(day - gap * 86400000) || days.has(day + gap * 86400000)) matches.add(r.id)
      }
    }
  }
  return matches
}
export function evaluate(data: Ledger, q: Query, excluded: string[]) {
  const sources = [...data.rows, ...data.coverage].filter(r =>
    (!q.account || q.account === r.account) && (!q.currency || q.currency === r.currency))
  const currencies = new Set(sources.map(r => r.currency))
  const skip = new Set(excluded)
  return [...currencies].map(currency => {
    const accounts = new Set(sources.filter(r => r.currency === currency).map(r => r.account))
    const filtered = data.rows.filter(r => r.currency === currency && accounts.has(r.account)
      && (!q.category || r.category.toLowerCase() === q.category.toLowerCase())
      && (!q.merchant || r.merchant.toLowerCase().includes(q.merchant.toLowerCase())))
      .sort((a,b) => a.date.localeCompare(b.date))
    function period({from,to}: Period) {
      const complete = [...accounts].every(account => data.coverage.some(c =>
        c.account === account && c.currency === currency && c.from <= from && c.to >= to))
      const rows = filtered.filter(r => from <= r.date && r.date <= to)
      const candidates = q.op === 'recurring' ? recurring(rows.filter(r => !skip.has(r.id))) : null
      const counted = rows.filter(r => !skip.has(r.id) && (candidates ? candidates.has(r.id)
        : r.kind === 'Purchase' || r.kind === 'Refund'))
      const groups = kinds.slice(2).map(kind => {
        const items = rows.filter(r => !skip.has(r.id) && r.kind === kind)
        return { kind, items, total: sum(items) }
      }).filter(g => g.items.length)
      const known = complete || rows.some(r => r.kind === 'Purchase' || r.kind === 'Refund')
      return { from, to, complete, counted, groups, total: known ? sum(counted) : null }
    }
    const now = period(q)
    const prior = q.op === 'compare' && q.prior ? period(q.prior) : null
    const delta = now.total !== null && prior && prior.total !== null ? now.total - prior.total : null
    return { currency, now, prior, delta }
  })
}
