import { describe, expect, it } from 'vitest'

import { isPublicIp, normalizeIp, selectVisitorIp } from './ip'

describe('normalizeIp', () => {
  it('trims and unwraps IPv4-mapped IPv6', () => {
    expect(normalizeIp(' 190.236.10.4 ')).toBe('190.236.10.4')
    expect(normalizeIp('::ffff:192.168.0.14')).toBe('192.168.0.14')
    expect(normalizeIp('::FFFF:8.8.8.8')).toBe('8.8.8.8')
  })

  it('lowercases IPv6 and rejects garbage', () => {
    expect(normalizeIp('2800:200:E840::1')).toBe('2800:200:e840::1')
    expect(normalizeIp('not-an-ip')).toBeNull()
    expect(normalizeIp('999.1.1.1')).toBeNull()
    expect(normalizeIp('1.2.3')).toBeNull()
    expect(normalizeIp('')).toBeNull()
    expect(normalizeIp(null)).toBeNull()
    expect(normalizeIp(42)).toBeNull()
    expect(normalizeIp('unknown')).toBeNull()
  })
})

describe('isPublicIp', () => {
  it.each([
    '8.8.8.8',
    '190.236.10.4',
    '181.65.1.200',
    '2800:200:e840::1',
    '2001:4860:4860::8888',
  ])('%s is public', (ip) => {
    expect(isPublicIp(ip)).toBe(true)
  })

  it.each([
    '10.0.0.1',
    '172.16.5.4',
    '172.31.255.255',
    '192.168.0.14',
    '127.0.0.1',
    '169.254.1.1',
    '100.64.0.1',
    '0.0.0.0',
    '192.0.2.1',
    '198.51.100.7',
    '203.0.113.1',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '240.0.0.1',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    'ff02::1',
    '2001:db8::1',
    '64:ff9b::1.2.3.4',
  ])('%s is not public', (ip) => {
    expect(isPublicIp(ip)).toBe(false)
  })

  it('is false for invalid input', () => {
    expect(isPublicIp('hello')).toBe(false)
  })
})

describe('selectVisitorIp', () => {
  it('prefers the server-seen IP when it is public', () => {
    expect(selectVisitorIp('190.236.10.4', '8.8.8.8')).toEqual({ ip: '190.236.10.4', source: 'server' })
  })

  it('falls back to a valid public client_ip when the server sees a private proxy IP', () => {
    expect(selectVisitorIp('192.168.0.14', '181.65.1.200')).toEqual({ ip: '181.65.1.200', source: 'client' })
    expect(selectVisitorIp('::ffff:192.168.0.14', ' 2800:200:E840::1 ')).toEqual({
      ip: '2800:200:e840::1',
      source: 'client',
    })
  })

  it('handles an unknown server IP', () => {
    expect(selectVisitorIp('unknown', '8.8.8.8')).toEqual({ ip: '8.8.8.8', source: 'client' })
    expect(selectVisitorIp(null, '8.8.8.8')).toEqual({ ip: '8.8.8.8', source: 'client' })
  })

  it('returns null when neither IP is a valid public one', () => {
    expect(selectVisitorIp('192.168.0.14', '10.0.0.3')).toBeNull()
    expect(selectVisitorIp('192.168.0.14', 'garbage')).toBeNull()
    expect(selectVisitorIp('192.168.0.14', undefined)).toBeNull()
    expect(selectVisitorIp('192.168.0.14', 12345)).toBeNull()
  })
})
