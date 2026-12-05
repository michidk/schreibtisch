import { test, expect } from 'bun:test';
import { publicAddress, fetchPublic } from '../src/server/network';
test('research blocks local and special-use networks', async () => {
  for (const address of [
    '127.0.0.1',
    '10.2.3.4',
    '192.168.1.1',
    '172.16.0.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::ffff:7f00:1',
    'fc00::1',
    'fe80::1',
    '2001:db8::1',
    '192.0.0.1',
    '198.51.100.1',
    '203.0.113.1',
  ])
    expect(publicAddress(address), address).toBe(false);
  expect(publicAddress('8.8.8.8')).toBe(true);
  expect(publicAddress('2606:4700:4700::1111')).toBe(true);
  expect(fetchPublic('http://127.0.0.1/')).rejects.toThrow('Private');
});
