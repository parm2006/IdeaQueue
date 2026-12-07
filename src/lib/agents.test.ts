import { describe, it, expect, vi } from 'vitest';
import { handleMcp, type AgentRpc } from '../../api/mcp';
import type { CaptureRequest, CaptureResponse } from '../../api/ideas';

const token = `iqa_${'a'.repeat(64)}`;
const config = { url: 'https://example.supabase.co', publicKey: 'public' };
async function call(body: unknown, changes: Partial<CaptureRequest> = {}, rpc: AgentRpc = vi.fn().mockResolvedValue({ data: {}, error: null })) {
  const output = { status: 0, body: undefined as unknown, headers: {} as Record<string, string> };
  const res: CaptureResponse = { setHeader(k, v) { output.headers[k] = v; }, status(n) { output.status = n; return this; }, json(b) { output.body = b; }, end() {} };
  await handleMcp({ method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body, ...changes }, res, config, rpc);
  return { ...output, rpc };
}
const msg = (method: string, params: unknown = {}) => ({ jsonrpc: '2.0', id: 1, method, params });

describe('agent inbox MCP', () => {
  it('authenticates discovery without fetching notes or advancing bookmarks', async () => {
    for (const method of ['initialize', 'ping', 'tools/list']) {
      const result = await call(msg(method, { protocolVersion: '2025-03-26' }));
      expect(result.status).toBe(200);
      expect(result.rpc).toHaveBeenCalledWith(token, 'authenticate', undefined);
      expect(result.headers['Cache-Control']).toBe('no-store');
    }
    expect((await call(msg('initialize', { protocolVersion: '2025-03-26' }))).body).toMatchObject({ result: { protocolVersion: '2025-03-26' } });
    expect((await call(msg('tools/list'))).body).toMatchObject({ result: { tools: [
      { name: 'get_idea_status', annotations: { readOnlyHint: true } },
      { name: 'list_ideas', annotations: { readOnlyHint: true } },
      { name: 'mark_ideas_seen', annotations: { readOnlyHint: false, destructiveHint: false } },
    ] } });
  });
  it('separates status, paginated reads, and explicit bookmark updates', async () => {
    for (const [name, args, action, cursor, data] of [
      ['get_idea_status', {}, 'status', undefined, { total_count: 110, new_count: 3, last_seen: '107', latest_sequence: '110' }],
      ['list_ideas', {}, 'list', undefined, { ideas: [{ text: 'No suffix', reviewed_at: '2026-12-06' }], through: '100', next_after: '100', limit: 100 }],
      ['list_ideas', { after: '9007199254740993' }, 'list', '9007199254740993', { ideas: [], through: null, next_after: null, limit: 100 }],
      ['mark_ideas_seen', { through: '110' }, 'acknowledge', '110', { last_seen: '110' }],
    ] as const) {
      const rpc = vi.fn().mockResolvedValue({ data, error: null });
      const result = await call(msg('tools/call', { name, arguments: args }), {}, rpc);
      expect(result.rpc).toHaveBeenCalledWith(token, action, cursor);
      expect(result.body).toMatchObject({ result: { content: [{ text: JSON.stringify(data) }] } });
    }
  });
  it('rejects unsupported tools, malformed arguments, spoofed ownership, and unsafe cursors before a database call', async () => {
    for (const params of [
      { name: 'delete_idea' }, { name: 'get_idea_status', arguments: { user_id: 'other' } },
      { name: 'list_ideas', arguments: null }, { name: 'list_ideas', arguments: [] },
      ...[1, -1, '', '-1', '01', '1.5', '1e2', '9223372036854775808', '1'.repeat(100), null].map(after => ({ name: 'list_ideas', arguments: { after } })),
      { name: 'mark_ideas_seen' }, { name: 'mark_ideas_seen', arguments: { through: '1', user_id: 'other' } },
    ]) {
      const result = await call(msg('tools/call', params));
      expect(result.body).toMatchObject({ error: { code: -32602 } });
      expect(result.rpc).not.toHaveBeenCalled();
    }
  });
  it('never runs a tool from a notification without a response ID', async () => {
    const result = await call({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'mark_ideas_seen', arguments: { through: '999' } } });
    expect(result.status).toBe(202);
    expect(result.rpc).toHaveBeenCalledWith(token, 'authenticate', undefined);
  });
  it('returns a retryable 429 and sanitizes revoked-token, bookmark, and server errors', async () => {
    for (const [code, status] of [['P0429', 429], ['28000', 401], ['22023', 200], ['XX000', 503]] as const) {
      const result = await call(msg('tools/call', { name: 'mark_ideas_seen', arguments: { through: '1' } }), {}, vi.fn().mockResolvedValue({ data: null, error: { code, message: 'secret' } }));
      expect(result.status).toBe(status);
      if (code === 'P0429') expect(result.headers['Retry-After']).toBe('3600');
      if (code === '22023') expect(result.body).toMatchObject({ error: { code: -32602 } });
      expect(JSON.stringify(result.body)).not.toContain('secret');
    }
  });
  it('rejects missing, capture and JWT credentials, browser origins, and GET', async () => {
    for (const authorization of ['', `Bearer iqc_${'a'.repeat(64)}`, 'Bearer jwt']) {
      const result = await call(msg('tools/list'), { headers: { authorization, 'content-type': 'application/json' } });
      expect(result.status).toBe(401); expect(result.rpc).not.toHaveBeenCalled();
    }
    const origin = await call(msg('tools/list'), { headers: { origin: 'https://evil.test' } });
    expect(origin.status).toBe(403); expect(origin.rpc).not.toHaveBeenCalled();
    expect((await call(msg('tools/list'), { method: 'GET' })).status).toBe(405);
    expect((await call({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
  });
});
