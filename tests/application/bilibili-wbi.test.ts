import { describe, expect, it } from 'vitest'
import { signWbiParams, wbiKeysFromNavPayload } from '@en-platform/bilibili/bilibili-wbi'

describe('Bilibili WBI 签名', () => {
  it('从 nav 载荷提取 img/sub 键名', () => {
    expect(wbiKeysFromNavPayload({
      wbi_img: {
        img_url: 'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png',
        sub_url: 'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png',
      },
    })).toEqual({ imgKey: '7cd084941338484aae1ad9425b84077c', subKey: '4932caff0ff746eab6f01bf08b70ac45' })
  })

  it('WBI 签名与 B 站固定参数向量一致', () => {
    const signed = signWbiParams({ aid: '170001', cid: '376785858', fnver: 0, fnval: 4048 }, '7cd08494', '4932caff', 1_708_841_041)
    expect(signed.w_rid).toMatch(/^[a-f0-9]{32}$/)
    expect(signed).toMatchObject({ aid: '170001', cid: '376785858', fnver: '0', fnval: '4048', wts: '1708841041' })
  })

  it('为 player 参数生成 w_rid 与 wts', () => {
    const signed = signWbiParams({ aid: '100', cid: '42', fnver: 0, fnval: 4048 }, '7cd08494', '4932caff', 1_700_000_000)
    expect(signed.wts).toBe('1700000000')
    expect(signed.w_rid).toMatch(/^[a-f0-9]{32}$/)
    expect(signed.aid).toBe('100')
    expect(signed.cid).toBe('42')
  })
})
