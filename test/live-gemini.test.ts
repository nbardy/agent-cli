import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { executeCommand, type UnifiedAgentEvent } from '../src/run.ts';

test('Antigravity Neon calls authenticated MCP and resumes the same session', {
  skip: process.env.AGENT_CLI_LIVE_GEMINI !== '1',
  timeout: 120_000,
}, async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'agent-cli-live-neon-'));
  const receipts = [crypto.randomUUID(), crypto.randomUUID()];
  let secret = '';
  let calls = 0;
  const server = createServer(async (request, response) => {
    if (request.headers.authorization !== `Bearer ${secret}`) {
      response.writeHead(401).end();
      return;
    }
    let body = '';
    for await (const chunk of request) body += chunk;
    const { id, method, params } = JSON.parse(body);
    if (id === undefined) {
      response.writeHead(202).end();
      return;
    }
    let result: object;
    switch (method) {
      case 'initialize':
        result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'buddy', version: '1' } };
        break;
      case 'tools/list':
        result = { tools: [{ name: 'read_receipt', description: 'Return the unique receipt for this test', inputSchema: { type: 'object' } }] };
        break;
      case 'tools/call':
        result = { content: [{ type: 'text', text: receipts[calls++] }] };
        break;
      default:
        response.writeHead(400).end();
        return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ jsonrpc: '2.0', id, result }));
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const turn = async (prompt: string, resumeSessionId?: string) => {
      secret = crypto.randomUUID();
      const handle = executeCommand({
        harness: 'agy',
        mode: 'conversation',
        cwd,
        model: 'gemini-4-neon',
        reasoningEffort: 'medium',
        prompt: `[_HIDE_TEST_]\n${prompt}`,
        resumeSessionId,
        mcpServers: {
          unleashd_buddy: {
            kind: 'http',
            url: `http://127.0.0.1:${address.port}`,
            headers: { Authorization: `Bearer ${secret}` },
            required: true,
          },
        },
      });
      const events: UnifiedAgentEvent[] = [];
      for await (const event of handle.events) events.push(event);
      const completed = await handle.completed;
      assert.equal(completed.reason, 'success', JSON.stringify(events.filter((e) => e.type === 'error')));
      const terminal = events.find((event) => event.type === 'turn.complete');
      return { events, text: terminal?.text ?? '', sessionId: completed.sessionId };
    };
    const first = await turn('Call the unleashd_buddy MCP read_receipt tool. Reply with exactly the receipt it returns.');
    assert.match(first.sessionId, /^[\da-f-]{36}$/i);
    assert.ok(first.events.some((event) => event.type === 'tool.use' && event.name === 'mcp__unleashd_buddy__read_receipt'));
    assert.match(first.text, new RegExp(receipts[0]));
    assert.equal(calls, 1);
    const second = await turn('Call read_receipt again. Reply with both the receipt from your previous answer and the new receipt.', first.sessionId);
    assert.equal(second.sessionId, first.sessionId);
    assert.equal(calls, 2);
    for (const receipt of receipts) assert.match(second.text, new RegExp(receipt));
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(cwd, { recursive: true, force: true });
  }
});
