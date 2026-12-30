import { fullRange, validDate, type Query, type Ledger, type Period } from '../lib/ledger.ts'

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
  object(raw,['op','scope','from','to','prior',...filters])
  const {op,scope,from,to,prior} = raw
  if ((op !== 'total' && op !== 'transactions' && op !== 'compare' && op !== 'recurring')
    || (scope !== 'current' && scope !== 'all')) throw Error(invalid)
  const base = scope === 'current' ? current : fullRange(data)
  const result: Query = {...base,op,prior:undefined}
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
  const task = [
    'Translate one spending question into one JSON object. No prose, calculations, numbers, markdown or tool calls.',
    'Required op: total, transactions, compare, recurring. Required scope: current (inherit filters and dates for follow-ups) or all (start fresh).',
    'Optional fields: category, account, currency (exact), merchant (contains). A null value clears a filter. Never invent a filter.',
    'Optional inclusive ISO dates from and to together. For compare, also require prior: {from,to} for a non-overlapping period.',
    'Use {"op":"clarify"} if unsupported or ambiguous. Return JSON only.',
    'Example: {"op":"transactions","scope":"current"}.',
    'Available dates ' + dates.from + ' through ' + dates.to + '. Current dates ' + current.from + ' through ' + current.to + '.'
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
