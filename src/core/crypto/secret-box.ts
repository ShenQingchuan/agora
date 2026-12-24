const PREFIX = 'v1:'

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!)
  }
  return btoa(binary)
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

async function deriveAesKey(secret: string): Promise<CryptoKey> {
  const raw = new TextEncoder().encode(secret)
  const digest = await crypto.subtle.digest('SHA-256', raw)
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export async function encryptSecret(plaintext: string, masterSecret: string): Promise<string> {
  const key = await deriveAesKey(masterSecret)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encoded = new TextEncoder().encode(plaintext)
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded),
  )
  return `${PREFIX}${bytesToBase64(iv)}:${bytesToBase64(ciphertext)}`
}

export async function decryptSecret(payload: string, masterSecret: string): Promise<string> {
  if (!payload.startsWith(PREFIX)) {
    throw new Error('Unsupported encrypted secret format')
  }
  const rest = payload.slice(PREFIX.length)
  const sep = rest.indexOf(':')
  if (sep <= 0) {
    throw new Error('Malformed encrypted secret payload')
  }
  const iv = base64ToBytes(rest.slice(0, sep))
  const ciphertext = base64ToBytes(rest.slice(sep + 1))
  const key = await deriveAesKey(masterSecret)
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ciphertext as BufferSource,
  )
  return new TextDecoder().decode(decrypted)
}

export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim()
  if (trimmed.length <= 8) return '••••••••'
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`
}
