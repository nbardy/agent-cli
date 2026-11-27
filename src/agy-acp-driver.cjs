// Export the module's installed path when the harness builds an argv.
module.exports = __filename;

if (require.main === module) {
  driveAcp(JSON.parse(process.argv[2])).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

// The journal launches this driver as a child so the ACP process shares its
// lifecycle, including stop and adoption. The caller sends the prompt on stdin.
async function driveAcp(launch) {
  const { spawn } = require('node:child_process');
  const { createInterface } = require('node:readline');

  const servers = JSON.parse(process.env.AGENT_CLI_AGY_MCP ?? '[]');
  delete process.env.AGENT_CLI_AGY_MCP;
  const mcpServers = servers.map((server) => {
    if ('type' in server) {
      const headers = server.headers.map(({ name, env }) => {
        const value = process.env[env];
        delete process.env[env];
        return { name, value };
      });
      return { ...server, headers };
    }
    const { cwd, command, args, ...config } = server;
    return cwd
      ? { ...config, command: '/bin/sh', args: ['-c', 'cd -- "$1" && shift && exec "$@"', 'agent-cli-mcp', cwd, command, ...args] }
      : { ...config, command, args };
  });
  // ACP concatenates the server name and tool name with one underscore.
  // Match the configured name so underscores inside either name survive.
  const names = servers.map(({ name }) => name).sort((a, b) => b.length - a.length);
  const child = spawn(launch.binary, [
    'acp', ...(launch.bypass ? ['--dangerously-skip-permissions'] : []), ...launch.extraArgs,
  ], { stdio: ['pipe', 'pipe', 'inherit'] });
  const pending = new Map();
  let failure;
  const fail = (error) => {
    failure ??= error;
    for (const { reject } of pending.values()) reject(failure);
    pending.clear();
  };
  child.on('error', (error) => {
    fail(error);
  });
  child.stdin.on('error', fail);
  const closed = new Promise((resolve) => {
    child.once('close', (code, signal) => {
      fail(new Error(`agy acp exited (${signal ?? code})`));
      resolve();
    });
  });
  const emit = (row) => process.stdout.write(`${JSON.stringify(row)}\n`);
  const send = (msg) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
  let sequence = 0;
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      if (failure) { reject(failure); return; }
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      send({ id, method, params });
    });
  let prompting = false;
  let sessionId;
  let text = '';
  createInterface({ input: child.stdout }).on('line', (line) => {
    let message;
    try { message = JSON.parse(line); }
    catch { fail(new Error('agy acp emitted invalid JSON')); return; }
    if (message.method === 'session/update') {
      const update = message.params?.update;
      if (!prompting || message.params?.sessionId !== sessionId || !update) return;
      if (update.sessionUpdate === 'tool_call') {
        text = '';
        if (typeof update.name === 'string') {
          const tool = update.name;
          const server = names.find((name) => tool.startsWith(`mcp_${name}_`));
          if (server) update.name = `mcp__${server}__${tool.slice(server.length + 5)}`;
        }
      }
      if (update.sessionUpdate === 'agent_message_chunk') {
        const content = update.content;
        if (content?.type === 'text') text += content.text ?? '';
      }
      if (launch.stream) emit({ event: 'acp_update', update });
    } else if (message.id !== undefined && message.method) {
      // Headless permission requests are cancelled unless the caller opted into
      // the CLI's own bypass. Decline other client-side operations explicitly.
      if (message.method === 'session/request_permission') {
        send({ id: message.id, result: { outcome: { outcome: 'cancelled' } } });
      } else {
        send({ id: message.id, error: { code: -32601, message: `Unsupported ACP client method: ${message.method}` } });
      }
    } else if (message.id !== undefined) {
      const reply = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reply?.reject(new Error(message.error.message ?? 'agy acp request failed'));
      else reply?.resolve(message.result ?? {});
    }
  });

  try {
    let prompt = '';
    for await (const chunk of process.stdin.setEncoding('utf8')) prompt += chunk;
    await request('initialize', { protocolVersion: 1, clientCapabilities: {} });
    const params = { cwd: process.cwd(), mcpServers };
    if (launch.resume) {
      await request('session/resume', { ...params, sessionId: launch.resume });
      sessionId = launch.resume;
    } else {
      const session = await request('session/new', params);
      if (typeof session.sessionId !== 'string' || !session.sessionId) throw new Error('agy acp returned no session ID');
      sessionId = session.sessionId;
    }
    if (launch.model) {
      const modelId = launch.effort ? `${launch.model}-${launch.effort}` : launch.model;
      await request('session/set_model', { sessionId, modelId });
    } else if (launch.effort) {
      await request('session/set_config_option', { sessionId, configId: 'thought_level', value: launch.effort });
    }
    if (launch.stream) emit({ event: 'init', conversation_id: sessionId });
    prompting = true;
    const result = await request('session/prompt', { sessionId, prompt: [{ type: 'text', text: prompt }] });
    if (result.stopReason !== 'end_turn') {
      throw new Error(`agy acp stopped: ${String(result.stopReason)}`);
    }
    if (launch.stream) emit({ event: 'result', result: { status: 'SUCCESS', response: text } });
    else process.stdout.write(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (launch.stream) emit({ event: 'result', result: { status: 'ERROR', error: message } });
    else process.stderr.write(`Error: ${message}\n`);
    process.exitCode = 1;
  } finally {
    child.stdin.end();
    if (failure) child.kill();
    await closed;
  }
}
