import md5 from 'md5'

const mixinKeyEncTab = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
  33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
  61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
  36, 20, 34, 44, 52,
] as const

function mixinKey(imgKey: string, subKey: string): string {
  const raw = imgKey + subKey
  return mixinKeyEncTab.map((index) => raw[index]).join('').slice(0, 32)
}

function fileStem(url: string): string {
  const filename = url.slice(url.lastIndexOf('/') + 1)
  const dot = filename.lastIndexOf('.')
  return dot === -1 ? filename : filename.slice(0, dot)
}

export function wbiKeysFromNavPayload(data: unknown): { readonly imgKey: string; readonly subKey: string } | null {
  const record = typeof data === 'object' && data !== null ? data as Record<string, unknown> : null
  const wbiImg = record?.wbi_img
  if (typeof wbiImg !== 'object' || wbiImg === null) return null
  const imgRecord = wbiImg as Record<string, unknown>
  const imgUrl = imgRecord.img_url
  const subUrl = imgRecord.sub_url
  if (typeof imgUrl !== 'string' || typeof subUrl !== 'string' || !imgUrl || !subUrl) return null
  return { imgKey: fileStem(imgUrl), subKey: fileStem(subUrl) }
}

function sanitizeWbiValue(value: string): string {
  return value.replace(/[!'()*]/g, '')
}

export function signWbiParams(
  params: Record<string, string | number | boolean>,
  imgKey: string,
  subKey: string,
  wts = Math.floor(Date.now() / 1000),
): Record<string, string> {
  const key = mixinKey(imgKey, subKey)
  const signed: Record<string, string> = { wts: String(wts) }
  for (const [name, value] of Object.entries(params)) {
    signed[name] = sanitizeWbiValue(String(value))
  }
  const query = Object.keys(signed).sort().map((name) => `${name}=${signed[name]}`).join('&')
  signed.w_rid = md5(`${query}${key}`)
  return signed
}

export function buildWbiPlayerV2Query(
  aid: string,
  cid: string,
  imgKey: string,
  subKey: string,
): string {
  const signed = signWbiParams({
    aid,
    cid,
    fnver: 0,
    fnval: 4048,
  }, imgKey, subKey)
  return new URLSearchParams(signed).toString()
}
