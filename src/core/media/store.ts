export interface MediaObjectHead {
  contentType: string
  size: number
  etag?: string
}

export interface StoredMediaObject extends MediaObjectHead {
  body: ReadableStream<Uint8Array> | Uint8Array
}

export interface MediaByteRange {
  offset: number
  length: number
}

export interface MediaObjectStore {
  put: (key: string, data: Uint8Array, contentType: string) => Promise<void>
  head: (key: string) => Promise<MediaObjectHead | null>
  get: (key: string, range?: MediaByteRange) => Promise<StoredMediaObject | null>
  delete?: (key: string) => Promise<void>
}

export function createR2MediaStore(bucket: R2Bucket): MediaObjectStore {
  return {
    async put(key, data, contentType) {
      await bucket.put(key, data, {
        httpMetadata: {
          contentType,
          cacheControl: 'public, max-age=31536000, immutable',
        },
      })
    },

    async head(key) {
      const obj = await bucket.head(key)
      if (!obj) return null
      return {
        contentType: obj.httpMetadata?.contentType ?? 'application/octet-stream',
        size: obj.size,
        etag: obj.httpEtag,
      }
    },

    async get(key, range) {
      const obj = range
        ? await bucket.get(key, { range: { offset: range.offset, length: range.length } })
        : await bucket.get(key)
      if (!obj) return null
      return {
        body: obj.body,
        contentType: obj.httpMetadata?.contentType ?? 'application/octet-stream',
        size: obj.size,
        etag: obj.httpEtag,
      }
    },

    async delete(key) {
      await bucket.delete(key)
    },
  }
}

export function createMemoryMediaStore(): MediaObjectStore {
  const map = new Map<string, { data: Uint8Array; contentType: string; etag: string }>()
  return {
    async put(key, data, contentType) {
      const copy = new Uint8Array(data.byteLength)
      copy.set(data)
      map.set(key, { data: copy, contentType, etag: `"mem-${key}"` })
    },

    async head(key) {
      const entry = map.get(key)
      if (!entry) return null
      return {
        contentType: entry.contentType,
        size: entry.data.byteLength,
        etag: entry.etag,
      }
    },

    async get(key, range) {
      const entry = map.get(key)
      if (!entry) return null
      const body = range
        ? entry.data.subarray(range.offset, range.offset + range.length)
        : entry.data
      return {
        body,
        contentType: entry.contentType,
        size: entry.data.byteLength,
        etag: entry.etag,
      }
    },

    async delete(key) {
      map.delete(key)
    },
  }
}
