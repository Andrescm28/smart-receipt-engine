import * as ipaddr from 'ipaddr.js';

const invalidIp = () => new Error('Ingresá una IP pública válida (IPv4 o IPv6), sin rangos.');

const excludedV4 = [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8',
  '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24',
  '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15',
  '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3',
].map((cidr) => ipaddr.IPv4.parseCIDR(cidr));
const excludedV6 = ['2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20']
  .map((cidr) => ipaddr.IPv6.parseCIDR(cidr));

/** Canonical single public host; mirrors the PostgreSQL validation constraints. */
export function normalizeCashierIp(input: string): string {
  const text = input.trim();
  if (!text || /[/\s%]/.test(text)) throw invalidIp();
  // Reject short, octal and hexadecimal IPv4 forms accepted by permissive parsers.
  if (!text.includes(':') && !/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(text)) {
    throw invalidIp();
  }
  if (!ipaddr.isValid(text)) throw invalidIp();
  let address = ipaddr.parse(text);
  if (address instanceof ipaddr.IPv6 && address.isIPv4MappedAddress()) {
    address = address.toIPv4Address();
  }
  if (address instanceof ipaddr.IPv4) {
    if (excludedV4.some(([network, prefix]) => address.match(network, prefix))) throw invalidIp();
  } else {
    if (!address.match(ipaddr.IPv6.parseCIDR('2000::/3')) ||
      excludedV6.some(([network, prefix]) => address.match(network, prefix))) throw invalidIp();
  }
  return address.toString();
}