import driverPath from './agy-acp-driver.cjs';
import { encodeMcpServers, headersViaEnv } from './mcp-encoding.ts';
import type { BuildOptions, CommandSpec, McpEncoding, McpServerSpec } from './types.ts';

type Secret = { name: string; env: string };
type Server =
  | { name: string; command: string; args: readonly string[]; env: readonly { name: string; value: string }[]; cwd?: string }
  | { name: string; type: 'http'; url: string; headers: Secret[] };

export function agyMcp(servers: Readonly<Record<string, McpServerSpec>>): McpEncoding {
  const { entries, env } = encodeMcpServers<Server>({
    stdio: (name, spec) => ({
      entry: {
        name, command: spec.command, args: spec.args, cwd: spec.cwd,
        env: Object.entries(spec.env ?? {}).map(([key, value]) => ({ name: key, value })),
      },
      env: {},
    }),
    http: (name, spec) => {
      const headers = headersViaEnv(name, spec.headers ?? {}, (variable) => variable);
      return {
        entry: { name, type: 'http', url: spec.url, headers: Object.entries(headers.headers).map(([name, env]) => ({ name, env })) },
        env: headers.env,
      };
    },
  }, servers);
  return { args: [], env: { ...env, AGENT_CLI_AGY_MCP: JSON.stringify(entries.map(([, entry]) => entry)) }, ownedPaths: [] };
}

type Launch = {
  binary: string;
  model?: string;
  effort?: string;
  resume?: string;
  bypass: boolean;
  stream: boolean;
  extraArgs: readonly string[];
};

export function prepareAgyCommand(spec: CommandSpec, options: BuildOptions): CommandSpec {
  const [binary] = spec.argv;
  const args = options.extraArgs ?? [];
  const stream = args[0] === '--output-format' && args[1] === 'stream-json';
  if (!stream && !options.resume && !spec.env?.AGENT_CLI_AGY_MCP) {
    // Print consumes the next argument as its prompt. The attached form also
    // handles prompts that start with a dash.
    const argv = options.prompt ? [...spec.argv.slice(0, -2), `--print=${options.prompt}`] : spec.argv;
    return { ...spec, argv };
  }
  const launch: Launch = {
    binary, model: options.model, effort: options.reasoning,
    resume: options.resume ? options.sessionId : undefined,
    bypass: options.bypassPermissions === true,
    stream: stream || args[0] !== '--output-format',
    extraArgs: args[0] === '--output-format' ? args.slice(2) : args,
  };
  return { ...spec, argv: [process.execPath, driverPath, JSON.stringify(launch)], stdin: 'prompt' };
}
