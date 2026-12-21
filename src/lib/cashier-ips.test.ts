import { describe, expect, it } from 'vitest';
import { normalizeCashierIp } from './cashier-ips';

describe('global cashier IP list', () => {
  it('accepts a single public IPv4 host', () => {
    expect(normalizeCashierIp(' 8.8.8.8 ')).toBe('8.8.8.8');
  });
  it('canonicalizes IPv6 representations to prevent duplicate hosts', () => {
    expect(normalizeCashierIp('2001:4860:4860:0000:0000:0000:0000:8888'))
      .toBe(normalizeCashierIp('2001:4860:4860::8888'));
  });
  it('normalizes public IPv4-mapped IPv6 to the same host', () => {
    expect(normalizeCashierIp('::ffff:8.8.8.8')).toBe('8.8.8.8');
    expect(() => normalizeCashierIp('::ffff:192.168.1.1')).toThrow();
  });
  it.each(['', '8.8.8.8/32', '8.8.8.0/24', 'localhost', '999.1.1.1',
    '8.8.8', '008.8.8.8', '0x08080808', '2001:4860::8888%eth0', '8.8.8.8 1.1.1.1'])
  ('rejects malformed hosts and ranges: %s', (ip) => {
    expect(() => normalizeCashierIp(ip)).toThrow();
  });
  it.each(['10.1.2.3', '172.16.0.1', '192.168.1.1', '127.0.0.1',
    '100.64.1.1', '169.254.1.1', '192.0.2.1', '198.51.100.1', '203.0.113.1',
    '224.0.0.1', '255.255.255.255', '::1', 'fc00::1', 'fe80::1',
    '2001:db8::1', '2002::1', '3fff::1'])
  ('rejects nonpublic or reserved addresses: %s', (ip) => {
    expect(() => normalizeCashierIp(ip)).toThrow();
  });
});