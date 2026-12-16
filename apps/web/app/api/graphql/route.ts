import { cookies } from 'next/headers';
import { COOKIE } from '../../../src/gateway';
import { ownOrigin } from '../../../src/origin';

/** The browser talks only to this site. This adds the token and passes the call to the gateway. */
export async function POST(request: Request) {
  if (!ownOrigin(request)) return Response.json({ errors: [{ message: 'Wrong origin.' }] }, { status: 403 });
  if (!request.headers.get('content-type')?.includes('application/json')) return Response.json({ errors: [{ message: 'JSON only.' }] }, { status: 415 });
  const text = await request.text();
  if (text.length > 100_000) return Response.json({ errors: [{ message: 'Too large.' }] }, { status: 413 });
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return Response.json({ errors: [{ message: 'Sign in first.', extensions: { code: 'SIGN_IN_REQUIRED' } }] }, { status: 401 });
  try {
    const answer = await fetch(process.env.GATEWAY_URL ?? 'http://127.0.0.1:5400/graphql', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...(request.headers.get('idempotency-key') && { 'idempotency-key': request.headers.get('idempotency-key')! }) }, body: text, signal: AbortSignal.timeout(12_000) });
    return new Response(answer.body, { status: answer.status, headers: { 'content-type': 'application/json' } });
  } catch {
    return Response.json({ errors: [{ message: 'The service did not answer.', extensions: { code: 'UNAVAILABLE' } }] }, { status: 502 });
  }
}
