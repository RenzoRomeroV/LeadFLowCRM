import { BlockList, isIP } from 'node:net'

/**
 * Which IP a site visit is recorded with.
 *
 * Production sits behind proxies, so the IP the server sees
 * (`getClientIp`) is usually the private proxy address (192.168.0.14).
 * The web page then sends the visitor's public IP as `client_ip`
 * (api.ipify.org). We keep the server IP when it is public (it can't be
 * forged by the page), else the client's when it is a valid public IP,
 * else nothing. Private, loopback, link-local, CGNAT, documentation,
 * benchmark, multicast and reserved ranges never count as a visitor IP.
 */

const RESERVED_V4: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
]

const reservedV4 = new BlockList()
for (const [net, prefix] of RESERVED_V4) reservedV4.addSubnet(net, prefix, 'ipv4')

/** Global unicast IPv6 is 2000::/3; inside it only the documentation block is excluded. */
const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')
const reservedV6 = new BlockList()
reservedV6.addSubnet('2001:db8::', 32, 'ipv6')

const MAX_IP_LEN = 64

/** A trimmed, canonical-ish IP string, or null when `value` is not an IP. */
export function normalizeIp(value: unknown): string | null {
  if (typeof value !== 'string') return null
  let ip = value.trim()
  if (!ip || ip.length > MAX_IP_LEN) return null
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip)
  if (mapped) ip = mapped[1]
  const family = isIP(ip)
  if (family === 4) return ip
  if (family === 6) return ip.toLowerCase()
  return null
}

export function isPublicIp(value: string): boolean {
  const ip = normalizeIp(value)
  if (!ip) return false
  if (isIP(ip) === 4) return !reservedV4.check(ip, 'ipv4')
  return globalV6.check(ip, 'ipv6') && !reservedV6.check(ip, 'ipv6')
}

export type IpSource = 'server' | 'client'

export function selectVisitorIp(
  serverIp: string | null | undefined,
  clientIp: unknown,
): { ip: string; source: IpSource } | null {
  const server = normalizeIp(serverIp)
  if (server && isPublicIp(server)) return { ip: server, source: 'server' }
  const client = normalizeIp(clientIp)
  if (client && isPublicIp(client)) return { ip: client, source: 'client' }
  return null
}
