import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';

import { SESSION_COOKIE } from '@/lib/auth/constants';
import { proxy } from '@/proxy';

const BASE = 'http://localhost:3000';
/** Any value: the proxy only checks presence; pages verify the session row in the DB. */
const SOME_TOKEN = 'token.signature';

function request(path: string, init: { cookie?: string; headers?: Record<string, string> } = {}) {
  const headers = new Headers(init.headers);
  if (init.cookie !== undefined) headers.set('cookie', `${SESSION_COOKIE}=${init.cookie}`);
  return new NextRequest(new URL(path, BASE), { headers });
}

const location = (res: Response) => res.headers.get('location');

describe('proxy', () => {
  it('adds the default (Arabic) locale prefix first', () => {
    const res = proxy(request('/projects'));
    expect(location(res)).toBe(`${BASE}/ar/projects`);
  });

  it('redirects requests without a session cookie to login, preserving the target', () => {
    const res = proxy(request('/en/projects/seerah?tab=prod'));
    expect(res.status).toBe(307);
    const url = new URL(location(res) ?? '');
    expect(url.pathname).toBe('/en/login');
    expect(url.searchParams.get('next')).toBe('/projects/seerah?tab=prod');
  });

  it.each(['/ar/projects', '/en/activity', '/ar/settings/environments', '/en/projects/x/compare'])(
    'protects %s',
    (path) => {
      expect(new URL(location(proxy(request(path))) ?? '').pathname).toMatch(/\/login$/);
    },
  );

  it('allows the login page without a session', () => {
    const res = proxy(request('/ar/login'));
    expect(location(res)).toBeNull();
  });

  it('lets a request with a session cookie through (the page then checks the database)', () => {
    const res = proxy(request('/ar/projects', { cookie: SOME_TOKEN }));
    expect(location(res)).toBeNull();
  });

  it('sends a request with a session cookie away from the login page', () => {
    const res = proxy(request('/en/login', { cookie: SOME_TOKEN }));
    expect(location(res)).toBe(`${BASE}/en/projects`);
  });

  it('clears an empty session cookie while redirecting', () => {
    const res = proxy(request('/ar/projects', { cookie: '' }));
    expect(new URL(location(res) ?? '').pathname).toBe('/ar/login');
    expect(res.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=;`);
  });

  it('does not redirect Server Action requests (actions authorize themselves)', () => {
    const res = proxy(request('/ar/projects', { headers: { 'next-action': 'abc' } }));
    expect(location(res)).toBeNull();
  });
});
