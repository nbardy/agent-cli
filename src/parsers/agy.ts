import { failureEvents } from '../diagnostics.ts';
import { asObject, asString } from '../json-utils.ts';
import type { UnifiedAgentEvent } from '../runtime-types.ts';

export function parseAgy(json: unknown): UnifiedAgentEvent[] {
  const row = asObject(json);
  switch (row?.event) {
    case 'init': return [{ type: 'turn.started' }];
    case 'acp_update': return parseUpdate(asObject(row.update) ?? {});
    case 'result': {
      const result = asObject(row.result);
      return result?.status === 'SUCCESS'
        ? [{ type: 'turn.complete', reason: 'success', text: asString(result.response) }]
        : failureEvents(asString(result?.error) ?? `Antigravity turn failed: ${String(result?.status)}`);
    }
    default: return [{ type: 'error', message: `Unknown Antigravity event: ${String(row?.event)}` }];
  }
}

function parseUpdate(update: Record<string, unknown>): UnifiedAgentEvent[] {
  switch (update.sessionUpdate) {
    case 'agent_message_chunk': {
      const text = asString(asObject(update.content)?.text);
      return text ? [{ type: 'text.delta', text }] : [];
    }
    case 'session_info_update': {
      const title = asString(update.title);
      return title ? [{ type: 'session.title', title, source: 'ai' }] : [];
    }
    case 'tool_call': {
      const name = asString(update.name);
      return name ? [{
        type: 'tool.use', name, input: asObject(update.rawInput) ?? {},
      }] : [];
    }
    case 'tool_call_update':
      return update.status === 'completed' || update.status === 'failed' ? [{
        type: 'tool.result', output: update.rawOutput ?? update.content, isError: update.status === 'failed',
      }] : [];
    default:
      return [{ type: 'progress', source: 'agy.acp', data: { update: update.sessionUpdate } }];
  }
}
