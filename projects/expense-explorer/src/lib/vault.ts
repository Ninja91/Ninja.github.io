import type { Ledger } from './ledger'

export type Envelope = { salt: Uint8Array<ArrayBuffer>, iv: Uint8Array<ArrayBuffer>, ciphertext: ArrayBuffer, revision: string }
export type Contents = { ledger: Ledger, routerKey?: string }
const encoder = new TextEncoder()
export const channelName = 'expense-journal'

async function access(change?: { expected: Envelope | null, next: Envelope | null }) {
  const db = await new Promise<IDBDatabase>((resolve,reject) => {
    const req = indexedDB.open(channelName,1)
    req.onupgradeneeded = () => req.result.createObjectStore('vault')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  try {
    return await new Promise<Envelope | null>((resolve,reject) => {
      const tx = db.transaction('vault',change ? 'readwrite' : 'readonly')
      const store = tx.objectStore('vault')
      const read = store.get('ledger')
      let current: Envelope | null
      tx.oncomplete = () => resolve(current)
      tx.onabort = () => reject(Error('Storage failed. The prior ledger is unchanged.'))
      read.onsuccess = () => {
        current = read.result === undefined ? null : read.result
        if (!change) return
        // Compare and replace in the same transaction, even when notifications are unavailable.
        const old = change.expected
        if (old ? !current || current.revision !== old.revision : read.result !== undefined) {
          reject(Error('Another tab changed or erased this ledger. Reload before saving.'))
          tx.abort()
          return
        }
        try {
          if (change.next) store.put(change.next,'ledger')
          else store.delete('ledger')
        } catch { tx.abort() }
      }
    })
  } finally { db.close() }
}

export async function readVault() {
  const record = await access()
  if (record && (!record.revision || !(record.iv instanceof Uint8Array) || record.iv.length !== 12
    || !(record.salt instanceof Uint8Array) || record.salt.length !== 16 || !(record.ciphertext instanceof ArrayBuffer))) {
    throw Error('Damaged vault')
  }
  return record
}
export async function derive(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey('raw',encoder.encode(passphrase),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},
    base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}

export async function unseal(record: Envelope, passphrase: string) {
  const key = await derive(passphrase,record.salt)
  const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv,additionalData:encoder.encode(record.revision)},key,record.ciphertext)
  const contents: Contents = JSON.parse(new TextDecoder().decode(plain))
  if ((await readVault())?.revision !== record.revision) throw Error('Stale ledger')
  return { key, contents }
}

export async function persist(old: Envelope | null, key: CryptoKey, salt: Uint8Array<ArrayBuffer>, contents: Contents) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const revision = crypto.randomUUID()
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(revision)},key,encoder.encode(JSON.stringify(contents)))
  const next = {iv,salt,ciphertext,revision}
  await access({expected:old,next})
  return next
}
export async function erase(old: Envelope) {
  await access({expected:old,next:null})
}
