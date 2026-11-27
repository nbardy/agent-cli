import { agyMcp, prepareAgyCommand } from '../agy-acp.ts';
import { unenforced } from '../capabilities.ts';
import type { HarnessConfig } from '../types.ts';

// The provider identity stays "gemini" so saved configurations and session
// bindings survive the CLI migration. "agy" is also accepted at the CLI boundary.
export const geminiConfig: HarnessConfig = {
  capabilities: unenforced('gemini'),
  binary: 'agy',
  baseCmd: ['--disable-slash-commands'],
  bypassFlags: ['--dangerously-skip-permissions'],
  modelFlag: '--model',
  promptVia: 'flag',
  promptFlag: '--print',
  stdin: 'close',
  stdout: 'jsonl',
  sessionResumeFlags: (id) => ['--conversation', id],
  reasoningFlags: (level) => ['--effort', level],
  mcpCapability: 'required',
  probeRequiredMcpStartup: true,
  mcp: agyMcp,
  prepareCommand: prepareAgyCommand,
};
