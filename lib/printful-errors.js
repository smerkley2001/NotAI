import {createHash} from 'node:crypto';

function token(value, limit) {
  const text = typeof value === 'number' || typeof value === 'string' ? String(value) : '';
  return /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(text) && text.length <= limit &&
    !/^(?:eyJ|sk_|sb_secret_|Bearer)/i.test(text) ? text : null;
}

function reason(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/https?:\/\/[^\s<>"]+/gi, '[link]')
    .replace(/\b(?:Bearer\s+|(?:token|signature|api[_-]?key)\s*[:=]\s*)[^\s,;]+/gi, '[credential]')
    .replace(/\b(?:eyJ[\w-]+\.[\w.-]+|(?:sb_secret_|sk_live_|sk_test_)[\w-]+)/g, '[credential]')
    .replace(/[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+/g, '[email]')
    .replace(/\s+/g, ' ').trim().slice(0, 500);
}

export function providerFailure(method, path, response, body, fallback) {
  const error = body?.error;
  const stage = path.includes('estimat') ? 'estimate' : path.startsWith('/mockup-generator/') ? 'catalog'
    : path.endsWith('/confirm') || path.endsWith('/confirmation') ? 'confirm' : method === 'POST' && path === '/orders' ? 'create_draft' : 'lookup';
  return {
    stage, http: response?.status ?? null,
    code: token(error?.reason, 100) || token(error?.code, 100) || token(body?.errors?.[0]?.code, 100) ||
      token(typeof body?.type === 'string' ? body.type.split('/').pop() : null, 100) || token(body?.code, 100),
    request: token(response?.headers?.get('x-request-id') || response?.headers?.get('x-pf-request-id') || body?.request_id, 120),
    detail: reason(error?.message) || reason(body?.detail) || reason(body?.error?.detail) || reason(body?.result) || fallback
  };
}

async function record(store, id, stage, {http, code, request, detail}, eventKey = null, at = null) {
  const {error} = await store.rpc('record_printful_error', {
    p_order: id, p_stage: stage, p_http: http ?? null, p_code: code ?? null, p_request: request ?? null,
    p_detail: detail, p_event_key: eventKey, p_at: at
  });
  if (error) throw error;
}

export async function trackPrintfulAttempt(store, id, stage, action) {
  try {
    return await action();
  } catch (error) {
    const diagnostic = error.printfulDiagnostic ?? {
      code: token(error.isPrintfulCheck && (error.code || error.reason), 100),
      detail: error.isPrintfulCheck ? reason(error.message) : 'The attempt ended before the order could be verified.'
    };
    try {
      await record(store, id, diagnostic.stage ?? stage, diagnostic);
    } catch {
      console.error('Printful error history could not be saved', {order: id, stage: diagnostic.stage ?? stage,
        http: diagnostic.http, code: diagnostic.code, request: diagnostic.request});
    }
    throw error;
  }
}

export function recordFailureNotification(store, id, event) {
  const data = event.data;
  const detail = reason(data.reason) || reason(data.error?.message) || 'Printful sent an order failure notification.';
  const code = token(data.error?.code, 100) || token(data.code, 100) || token(data.error?.reason, 100);
  const when = Number.isSafeInteger(event.created) && event.created > 0 && event.created <= Math.ceil(Date.now()/1000) + 300
    ? event.created : null;
  const key = createHash('sha256').update(JSON.stringify([when, code, detail])).digest('hex');
  return record(store, id, 'notification', {code, detail}, 'webhook:' + key, when && new Date(when * 1000).toISOString());
}
