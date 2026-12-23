import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app.js';

describe('Giới hạn đăng nhập sai', () => {
  const server = app.listen(0);
  let base: string;
  let cookie: string;
  let csrfToken: string;

  beforeAll(async () => {
    base = `http://localhost:${(server.address() as AddressInfo).port}/auth`;
    const res = await fetch(`${base}/csrf`);
    cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    csrfToken = ((await res.json()) as { csrfToken: string }).csrfToken;
  });
  afterAll(() => server.close());

  async function wrongLogin(clientIp: string, proxyIp: string) {
    const res = await fetch(`${base}/callback/credentials`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie, 'CF-Connecting-IP': clientIp, 'X-Forwarded-For': `${clientIp}, ${proxyIp}` },
      body: new URLSearchParams({ email: 'sv@example.test', password: 'sai', csrfToken }),
    });
    return res.status;
  }

  it('sai quá 5 lần thì bị chặn dù IP proxy thay đổi, người ở IP khác không bị ảnh hưởng', async () => {
    const statuses: number[] = [];
    for (let i = 1; i <= 6; i++) statuses.push(await wrongLogin('203.0.113.5', `10.0.0.${i}`));
    expect(statuses).toEqual([302, 302, 302, 302, 302, 429]);
    expect(await wrongLogin('203.0.113.6', '10.0.0.6')).toBe(302);
  });
});
