/**
 * @nbardy/agent-cli — Shared CLI agent invocation tool.
 *
 * Single source of truth for how to invoke Claude, Codex, OpenCode, Gemini CLIs.
 * Both oompa_loompas (Clojure, shells out to CLI) and claude-web-view
 * (TypeScript, imports this library) consume this package.
 *
 * Usage (library — run):
 *   import { runCommand } from '@nbardy/agent-cli';
 *   const { done } = runCommand('claude', { model: 'opus', prompt: 'hello', sessionId: 'abc' });
 *   const { exitCode } = await done;
 *
 * Usage (library — build only):
 *   import { buildCommand } from '@nbardy/agent-cli';
 *   const spec = buildCommand('claude', { model: 'opus', prompt: 'hello', sessionId: 'abc' });
 *
 * Usage (CLI):
 *   agent-cli run --harness claude --model opus --prompt "hello" --session abc
 */

export type {
  Harness,
  HarnessName,
  GeminiAlias,
  HarnessConfig,
  BuildOptions,
  CommandSpec,
  PromptDelivery,
  StdinBehavior,
  StdoutBehavior,
  McpServerSpec,
  McpStdioServer,
  McpHttpServer,
  McpEncoding,
  McpCapability,
  TurnCapabilities,
  TurnFiles,
  TurnGit,
  TurnMcp,
  CapabilityName,
  CapabilityReport,
  CapabilityEncoding,
  Enforcement,
} from './types.ts';
export { CAPABILITY_NAMES } from './types.ts';

export { buildCommand } from './build.ts';
// The command a turn would spawn, without spawning it (an argv a caller can show or pin).
export { turnCommand } from './execute.ts';
export { PI_RESTRICTED_FLAGS } from './harnesses/pi.ts';
// The env var an HTTP MCP header value rides in: a caller-owned hook in the same process (e.g. a
// Claude PostToolUse command) authenticates with the same value without putting it in argv.
export { mcpHeaderEnvName } from './mcp-encoding.ts';
export { CLAUDE_SUBAGENT_TOOL_NAMES } from './parsers/claude.ts';
// Replays a recorded harness stream through the same parser executeCommand uses.
export { createParser } from './parsers/index.ts';
export type { HarnessParser } from './parsers/index.ts';
export { CODEX_REASONING_LEVELS, runCommand, attachExecution, executeCommand, executeTurn } from './run.ts';
// Journal inspection for an owner deciding what to adopt after a restart.
export {
  executionProcess,
  executionWrapperAlive,
  isKnownOwnWrapper,
  killExecution,
  readPid,
  trustSpawnedWrapper,
  verifyExecutions,
} from './journal.ts';
export type { ExecutionProcess } from './journal.ts';
export type {
  RunOptions,
  RunResult,
  UnifiedAgentEvent,
  ExecuteCommandRequest,
  ExecuteCommandCompletion,
  ExecuteCommandHandle,
  ExecutionHandle,
  ExecuteTurnRequest,
  ExecuteTurnEvent,
  ExecuteTurnCompletion,
  ExecuteTurnHandle,
  CodexReasoningLevel,
  ClaudeReasoningLevel,
  UnifiedSubagentStatus,
  UnifiedSubagentStateEvent,
  UnifiedTaskEvent,
  TurnMode,
  CompletionReason,
} from './run.ts';
export {
  capabilityReport,
  getHarness,
  harnessSupportsMcp,
  harnessMcpCapability,
  listHarnesses,
  registry,
} from './harnesses/index.ts';
export { buildMuseMcpConfigDir, museConfigRoot } from './muse-mcp-settings.ts';
export { probeMcpServerStartup } from './mcp-startup.ts';
export type { MuseMcpConfigDir } from './muse-mcp-settings.ts';
export { resolveBinary } from './resolve.ts';
export { parseModelString } from './model-string.ts';
export type { ModelString, ModelStringError } from './model-string.ts';
