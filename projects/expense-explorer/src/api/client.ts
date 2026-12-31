import { dimensions, metrics, fullRange, validDate, type Query, type Ledger, type Period } from '../lib/ledger.ts'

export const router = 'https://openrouter.ai/api/v1/chat/completions'
export type Settings = {
  provider: 'Built-in calculations' | 'Local' | 'OpenRouter'
  address: string, localModel: string, cloudModel: string, routerKey: string, remember: boolean
}
export const builtin: Settings = {
  provider:'Built-in calculations', address:'http://127.0.0.1:1234/v1', localModel:'', cloudModel:'', routerKey:'', remember:false
}

export function localBase(value: string) {
  if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?(\/v1)?\/?$/i.test(value))
    throw Error('Use a loopback HTTP or HTTPS address with an optional port and /v1.')
  return new URL(value).origin + '/v1'
}

const invalid = 'Could not verify the request. Specify a category, merchant or date range and try again.'
function object(value: unknown, fields: string[]): asserts value is Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !fields.includes(k))) throw Error(invalid)
}
function bounds(from: unknown, to: unknown): Period {
  if (typeof from !== 'string' || typeof to !== 'string' || !validDate(from) || !validDate(to) || from > to) throw Error(invalid)
  return {from,to}
}
export function parseIntent(raw: unknown, current: Query, data: Ledger): Query {
  const filters = ['merchant','account','category','currency'] as const
  object(raw,['op','scope','from','to','prior','groupBy','metric','order','limit',...filters])
  if (raw.op === 'clarify') throw Error('Could you name the merchant, category or period to analyze? Your question is still here to edit.')
  const {op,scope,from,to,prior} = raw
  if ((op !== 'total' && op !== 'transactions' && op !== 'compare' && op !== 'recurring')
    || (scope !== 'current' && scope !== 'all')) throw Error(invalid)
  const base = scope === 'current' ? current : fullRange(data)
  const result: Query = {...base,op,prior:undefined}
  for (const field of ['groupBy','metric','order'] as const) {
    const value = raw[field]
    if (value === undefined) continue
    if (value === null) { delete result[field]; continue }
    const allowed: readonly string[] = field==='groupBy' ? dimensions : field==='metric' ? metrics : ['asc','desc']
    if (typeof value !== 'string' || !allowed.includes(value)) throw Error(invalid)
    Object.assign(result,{[field]:value})
  }
  if (raw.limit === null) delete result.limit
  else if (raw.limit !== undefined) {
    if (typeof raw.limit !== 'number' || !Number.isInteger(raw.limit) || raw.limit<1 || raw.limit>100) throw Error(invalid)
    result.limit = raw.limit
  }
  if (!result.groupBy && (result.order || result.limit)) throw Error(invalid)
  if (result.limit && !result.order) result.order = 'desc'
  if (op === 'compare' && (result.groupBy || (result.metric && result.metric!=='sum'))) throw Error(invalid)
  if (from !== undefined || to !== undefined) Object.assign(result,bounds(from,to))
  if (op === 'compare') {
    object(prior,['from','to'])
    result.prior = bounds(prior.from,prior.to)
    if (result.from <= result.prior.to && result.prior.from <= result.to) throw Error(invalid)
  } else if (prior !== undefined) throw Error(invalid)
  for (const field of filters) {
    const value = raw[field]
    if (value === undefined) continue
    if (value === null) { delete result[field]; continue }
    if (typeof value !== 'string' || !value.trim() || value.length > 100) throw Error(invalid)
    const term = value.trim().toLowerCase()
    if (field === 'merchant') {
      if (!data.rows.some(r => r.merchant.toLowerCase().includes(term))) throw Error(invalid)
      result.merchant = value.trim()
      continue
    }
    const match = data.rows.find(r => r[field].toLowerCase() === term)
    if (!match) throw Error(invalid)
    result[field] = match[field]
  }
  return result
}

export function prepare(settings: Settings, question: string, current: Query, data: Ledger) {
  const cloud = settings.provider === 'OpenRouter'
  if (settings.provider === builtin.provider || !question.trim() || question.length > 1000) throw Error('Enter a question up to 1,000 characters.')
  const model = cloud ? settings.cloudModel : settings.localModel
  const dates = fullRange(data)
  // Describe the shape of the previous selection without disclosing names or ledger rows.
  const fields = ['merchant','account','category','currency'] as const
  const selected = fields.filter(k => current[k]).join(', ') || 'none'
  const task = [
    'Translate a spending request to one read-only JSON object. No prose, code, amounts or tool calls.',
    'Required op: total (including grouped analyses), transactions, compare (two totals), recurring. Required scope: all (fresh question, all dates/accounts) or current (follow-up inherits filters, dates and grouping).',
    'Optional groupBy: '+dimensions.join(', ')+'. Use quarter for quarterly totals or estimates. The browser estimates partial quarters.',
    'Optional metric: '+metrics.join(', ')+'. Default sum. Rank groups with order asc or desc and optional limit 1-100. For compare omit ranking and grouping.',
    'Optional filters: merchant (contains), category, account, currency (exact). Never infer a category when a merchant is named. Omit unspecified fields. Null clears an inherited field.',
    'Optional inclusive ISO dates from and to together. For compare include prior: {from,to} with no overlap. No dates means the whole scope.',
    'A date-only follow-up uses scope current and op total. Ask for clarification via {"op":"clarify"} for missing targets or unsupported requests.',
    'Example: {"op":"total","scope":"all","merchant":"Example Cafe","groupBy":"quarter"}.',
    'Available dates '+dates.from+' through '+dates.to+'. Current dates '+current.from+' through '+current.to+
      '. Active filter types: '+selected+'. Grouping: '+(current.groupBy ?? 'none')+'. Metric: '+(current.metric ?? 'sum')+'.'
  ].join('\n')
  return {
    url:cloud ? router : localBase(settings.address) + '/chat/completions',
    body:JSON.stringify({model, messages:[{role:'system',content:task},{role:'user',content:question}],
      max_tokens:512,temperature:0,stream:false},null,2)
  }
}

export async function request(plan: ReturnType<typeof prepare>, settings: Settings, signal: AbortSignal) {
  const headers: Record<string,string> = { 'Content-Type':'application/json' }
  if (settings.provider === 'OpenRouter' && plan.url === router) headers.Authorization = 'Bearer ' + settings.routerKey
  else if (settings.provider !== 'Local' || plan.url !== localBase(settings.address) + '/chat/completions') throw Error(invalid)
  const response = await fetch(plan.url, {
    method:'POST',body:plan.body,headers,signal,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'
  })
  if (response.status === 401 || response.status === 403) throw Error('Access denied. Check your key or server permissions.')
  if (response.status === 429) throw Error('Rate limit reached. Wait before trying again.')
  if (!response.ok) throw Error('The model request failed. Check the model ID, balance and provider settings.')
  const reader = response.body?.getReader()
  if (!reader) throw Error(invalid)
  const decoder = new TextDecoder()
  let text = ''
  while (true) {
    const {done,value} = await reader.read()
    if (done) break
    text += decoder.decode(value,{stream:true})
    if (text.length > 65536) { void reader.cancel(); throw Error(invalid) }
  }
  try {
    const choice = JSON.parse(text + decoder.decode()).choices[0]
    if (choice.finish_reason && choice.finish_reason !== 'stop') throw Error(invalid)
    const {tool_calls: calls, content, function_call} = choice.message
    if (function_call || (calls != null && (!Array.isArray(calls) || calls.length)) || typeof content !== 'string') throw Error(invalid)
    const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(content.trim())
    return JSON.parse(fenced ? fenced[1] : content) as unknown
  } catch { throw Error(invalid) }
}
