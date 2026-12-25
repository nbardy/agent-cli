/**
 * Canonical domain types for CLI agent invocation.
 *
 * These types encode the semantic space of "how to invoke a CLI agent."
 * All CLI syntax knowledge lives in HarnessConfig instances — one per agent.
 * The build function reads these configs to assemble argv deterministically.
 */

// =============================================================================
// Sum type: supported CLI agents
// =============================================================================

/** Adding a harness = adding one entry here + one config in harnesses/ */
export type Harness = 'claude' | 'codex' | 'opencode' | 'gemini' | 'cursor' | 'muse' | 'pi';
export type GeminiAlias = `gemini${number}`;
export type HarnessName = Harness | 'agy' | GeminiAlias;

// =============================================================================
// Prompt & stdin behavior
// =============================================================================

/**
 * How the prompt text is delivered to the CLI process.
 *
 * flag:     Value of a named flag (e.g. `-p "prompt"`)
 * cli-arg:  Last positional argument (e.g. `opencode run "prompt"`)
 * cli-sep:  After a separator (e.g. `codex exec -- "prompt"`)
 * stdin:    Written to the child process stdin, optionally with stdinPromptArg
 */
export type PromptDelivery = 'flag' | 'cli-arg' | 'cli-sep' | 'stdin';

/**
 * What the caller should do with process stdin after spawning.
 *
 * close:    Write "" and close immediately (prevent hang)
 * prompt:   Write the prompt text then close
 * pipe:     Leave open for caller to manage (interactive mode)
 */
export type StdinBehavior = 'close' | 'prompt' | 'pipe';

/**
 * What the caller should expect from process stdout.
 *
 * NOTE ON MOTIVATION: Even when CLI agents self-persist to disk (like Gemini or Codex),
 * they typically only write the session file at the very end of a turn.
 * Progressive stdout streaming (jsonl) is mandatory for real-time UI interactivity
 * (the "typewriter" effect) to prevent the UI from appearing frozen during long
 * generation tasks. Disk should be treated as a persistence/rehydration layer,
 * while stdout is the live interaction layer.
 *
 * jsonl:    Stream of JSON lines (claude, codex, opencode, gemini)
 * text:     Plain text output (single-shot mode)
 * ignore:   Output is irrelevant or handled out-of-band
 */
export type StdoutBehavior = 'jsonl' | 'text' | 'ignore';

// =============================================================================
// MCP (Model Context Protocol) servers
// =============================================================================

/**
 * Canonical, provider-agnostic description of one MCP server: a sum over its
 * transport. Callers describe WHAT to connect to; each HarnessConfig.mcp
 * encoder owns HOW that gets expressed on its CLI (TOML `-c` fragments, a JSON
 * flag, an env var, a settings file, ...). No caller should ever encode
 * per-CLI MCP syntax itself.
 */
export type McpServerSpec = McpStdioServer | McpHttpServer;

/** A server the CLI launches as a child process and talks to over stdio. */
export interface McpStdioServer {
  readonly kind: 'stdio';
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  /**
   * Environment requested for the MCP subprocess. Some CLIs can only forward
   * these through their own process environment, so values are kept out of
   * argv/config text but are not isolated from the harness process itself.
   */
  readonly env?: Readonly<Record<string, string>>;
  /** Fail the turn if the server cannot start, rather than running without it. */
  readonly required?: boolean;
}

/**
 * A streamable-HTTP server the CLI connects to (MCP 2025-03-26 transport).
 *
 * `headers` carry credentials (typically `Authorization: Bearer <per-turn
 * token>`). Encoders keep header VALUES out of argv wherever the CLI can
 * expand them from its environment (claude `${VAR}`, codex `env_http_headers`,
 * cursor `${env:VAR}`); muse cannot, so its values land in a 0600 settings
 * file that the runner deletes when the process exits (see
 * muse-mcp-settings.ts).
 */
export interface McpHttpServer {
  readonly kind: 'http';
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** Fail the turn if the server is unreachable, rather than running without it. */
  readonly required?: boolean;
}

/**
 * Strength of a harness's MCP contract.
 *
 * `inject` means the CLI accepts configuration but may continue when that
 * server fails. It is not sufficient for authority-bearing tools. `required`
 * means the harness can make MCP startup a turn-admission requirement.
 * Product policy belongs to the caller; this type only reports harness truth.
 */
export type McpCapability = 'none' | 'inject' | 'required';

/**
 * The result of encoding MCP servers for one harness: extra argv entries,
 * extra process env, and temp paths the run owns. A harness may need only one
 * of the first two (opencode is env-only; codex stdio is args-only).
 *
 * `ownedPaths` are files/dirs written for THIS process only (muse's merged
 * settings dir, which may hold a per-turn bearer token). runCommand deletes
 * them when the child closes.
 */
export interface McpEncoding {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly ownedPaths: readonly string[];
}

// =============================================================================
// Turn capabilities — what one turn may do, whatever its harness
// =============================================================================

/**
 * The files a turn may touch: a sum, so a shell can only exist inside a writable directory.
 *
 * read:   read `roots` (and its own cwd); write nothing; no shell.
 * write:  read and write `dir`, which must be the turn's cwd; read `reads` too; a shell
 *         inside `dir` when `shell` is `on` (no network for it either way); `git` names the
 *         metadata outside `dir` a commit on `dir`'s branch writes.
 *
 * Roots are directories (a harness may only grant directories).
 */
export type TurnFiles =
  | { readonly t: 'read'; readonly roots: readonly string[] }
  | {
      readonly t: 'write';
      /** Host-created scratch outside cwd/read roots; the host removes it at settle. */
      readonly temp: string;
      readonly dir: string;
      readonly reads: readonly string[];
      readonly shell: 'off' | 'on';
      readonly git: TurnGit;
    };

/**
 * Git metadata a `write` turn may write outside `dir`.
 *
 * none:     `dir` is not a linked worktree (or nothing commits there).
 * worktree: `dir` is a linked worktree whose git directory lives in another repository's `.git`.
 *           `dirs` are exactly what `git commit` on its own branch writes: the worktree's own git
 *           directory (index, HEAD), the object store, and the directories holding its branch's
 *           ref and reflog. Never the repository's config or hooks.
 *
 * Why it exists: the second real expedition run (2026-11-11) had a Codex checkout call that could
 * not commit, because `workspace-write` makes only the cwd writable and a linked worktree's
 * `index.lock` is in `<repo>/.git/worktrees/<name>/` ("Unable to create .../index.lock: Operation
 * not permitted"); its work was left uncommitted and its judge failed it.
 */
export type TurnGit =
  | { readonly t: 'none' }
  | { readonly t: 'worktree'; readonly dirs: readonly string[] };

/**
 * MCP servers a capability-limited turn may reach.
 *
 * none: no MCP server (global MCP config is stripped where the harness supports it).
 * only: exclusively the named servers declared here (global MCP config stays stripped).
 */
export type TurnMcp =
  | 'none'
  | { readonly t: 'only'; readonly servers: Readonly<Record<string, McpServerSpec>> };

/**
 * Everything one turn may do. A caller that passes this gives up the harness's default
 * (unattended, permissions bypassed) invocation: each harness turns it into its own flags and
 * reports, per capability, whether the harness enforces it or can only be told
 * (`capabilityReport`). No field is optional; `agents` and `schedule` have one value today, so a
 * turn with a capability set never spawns agents or schedules work; `mcp` is `'none'` or an
 * explicit allowlist of servers (`{ t: 'only', servers }`).
 *
 * `instructions`: which instruction files the harness loads on its own. `none`: neither the
 * user-level (global) instructions and memory nor the repository's. `project`: the
 * repository's only, never the user's.
 */
export interface TurnCapabilities {
  readonly files: TurnFiles;
  readonly web: 'off' | 'on';
  readonly instructions: 'none' | 'project';
  readonly agents: 'off';
  readonly schedule: 'off';
  readonly mcp: TurnMcp;
}

/** The capabilities a report covers. `reads` and `writes` split `files`: a harness may
 * confine one and not the other. */
export const CAPABILITY_NAMES = [
  'reads',
  'writes',
  'shell',
  'web',
  'agents',
  'schedule',
  'mcp',
  'instructions',
] as const;
export type CapabilityName = (typeof CAPABILITY_NAMES)[number];

/** Whether the harness itself holds a turn to a capability, or can only be told it. */
export type Enforcement =
  | { readonly t: 'enforced' }
  | { readonly t: 'advisory'; readonly reason: string };
export type CapabilityReport = { readonly [K in CapabilityName]: Enforcement };

/**
 * How one harness expresses a capability set.
 *
 * enforcing:   these args replace the harness's permission bypass; `report` says what they hold.
 * unenforced:  the harness has no mapping: the turn runs as an ordinary (bypassed) turn and every
 *              capability is advisory for `reason`. Never silent: the report carries it.
 */
export type CapabilityEncoding =
  | {
      readonly t: 'enforcing';
      readonly args: readonly string[];
      readonly report: CapabilityReport;
    }
  | { readonly t: 'unenforced'; readonly reason: string };

// =============================================================================
// Harness config — pure data describing CLI syntax
// =============================================================================

/**
 * Pure data structure describing how to invoke a CLI agent.
 *
 * One instance per harness. No imperative code — only small pure functions
 * for model decomposition and session flag construction.
 *
 * This is the ONLY place that encodes CLI flag syntax.
 */
export interface HarnessConfig {
  /** CLI binary name (e.g. 'claude', 'codex') */
  readonly binary: string;

  /** Subcommand(s) after binary (e.g. ['exec'] for codex, [] for claude) */
  readonly baseCmd: readonly string[];

  /** Flags to bypass all confirmation prompts */
  readonly bypassFlags: readonly string[];

  /**
   * Encode MCP servers for this CLI.
   *
   * ABSENT means this harness has NO MCP support at all — not "not wired up
   * yet". buildCommand rejects required servers and ignores optional servers
   * for such harnesses. `harnessSupportsMcp(name)` lets callers reject an
   * incompatible job before building it. Every harness that leaves this field
   * out carries a comment saying why.
   *
   * Encoders are additive: they must never disable the user's own
   * globally-configured MCP servers.
   */
  readonly mcpCapability: McpCapability;
  /**
   * Set when the CLI drops a failed MCP server SILENTLY (cursor). The runner
   * then earns `required` itself: it probes every required server's startup
   * alongside the CLI and fails the turn if a probe fails (mcp-startup.ts).
   * Absent where the CLI enforces required servers natively (codex, muse).
   *
   * Applies to stdio servers only. Required HTTP servers are probed for every
   * harness (a POST, not a spawn): claude also drops a failed HTTP server
   * silently (status "failed" in its init event, verified 2026-09-25), and a
   * dead URL must fail the turn before the model runs anywhere.
   */
  readonly probeRequiredMcpStartup?: true;
  /** The harness waits for its actual native tools before a provider request. */
  readonly guardsRequiredMcpStartup?: true;
  readonly mcp?: (servers: Readonly<Record<string, McpServerSpec>>) => McpEncoding;

  /**
   * Turn a capability set into this CLI's own flags (capabilities.ts). Every harness answers:
   * one without a mapping returns `unenforced` with its reason, never an empty encoding.
   */
  readonly capabilities: (caps: TurnCapabilities) => CapabilityEncoding;

  /** Flag name for model selection (e.g. '--model' or '-m') */
  readonly modelFlag: string;

  /** How the prompt is delivered to the CLI */
  readonly promptVia: PromptDelivery;

  /** Final transport adaptation when a CLI needs an interactive protocol driver. */
  readonly prepareCommand?: (spec: CommandSpec, options: BuildOptions) => CommandSpec;

  /** Flag name when promptVia is 'flag' (e.g. '-p') */
  readonly promptFlag?: string;

  /** Separator when promptVia is 'cli-sep' (e.g. '--') */
  readonly promptSep?: string;

  /** What the caller should do with process stdin */
  readonly stdin: StdinBehavior;

  /** Positional marker telling the CLI to read the prompt from stdin (for example Codex `-`). */
  readonly stdinPromptArg?: string;

  /** What the caller should expect from process stdout */
  readonly stdout: StdoutBehavior;

  /** Extra args appended to all commands (e.g. ['--output-format', 'stream-json']) */
  readonly extraArgs?: readonly string[];

  /**
   * Environment defaults applied only when the parent process has not set
   * the variable. Explicit caller env and MCP `env` both win.
   */
  readonly envDefaults?: Readonly<Record<string, string>>;

  /** CLI flag for working directory (undefined = use process cwd option) */
  readonly cwdFlag?: string;

  /** Flags for creating a new session with this ID */
  readonly sessionCreateFlags?: (sessionId: string) => readonly string[];

  /**
   * Flags for resuming an existing session.
   * For codex, this returns subcommand args ('resume', id) that go after baseCmd.
   * For claude, this returns flag args ('--resume', id).
   */
  readonly sessionResumeFlags?: (sessionId: string) => readonly string[];

  /**
   * Provider-SESSION fork strategy for merge reviews — NOT Unleashd's Chat
   * "Fork" button. Chat Fork is a soft handoff (new conversation + draft /
   * pasted transcript) and never sets these fields.
   *
   * Two mutually-exclusive shapes, one per harness:
   *
   *   NATIVE:   sessionForkFlags is set → CLI has a real fork flag
   *             (claude `--resume <id> --fork-session`, opencode
   *             `--session <id> --continue --fork`). executeCommand
   *             passes fork=true to buildCommand and the CLI mints a new id.
   *
   *   EMULATED: emulateFork is set → no CLI flag exists, so we copy the
   *             source session file to a new uuid on disk and then --resume
   *             the copy. Source stays byte-identical. See fork-emulation.ts.
   *
   *   NEITHER:  harness does not support merge session-fork — executeCommand
   *             throws if a caller passes forkSessionId. Chat soft Fork is
   *             still fine without these.
   *
   * The two are mutually exclusive by construction: a harness either has
   * a native fork flag OR needs emulation, never both.
   */
  readonly sessionForkFlags?: (sessionId: string) => readonly string[];

  /**
   * Emulated-fork implementation for harnesses without a native fork flag.
   * Called with the SOURCE session id; returns the new session id to --resume.
   * Must be synchronous (executeCommand is a sync factory).
   */
  readonly emulateFork?: (sourceSessionId: string) => { readonly newSessionId: string };

  /**
   * Model ID decomposition. Returns the full set of flags for model selection.
   * When provided, replaces the default `[modelFlag, modelId]` behavior.
   *
   * Used for:
   * - Codex composite IDs: 'gpt-5.3-codex-high' → ['-m', 'gpt-5.3-codex', '-c', 'model_reasoning_effort=high']
   * - OpenCode legacy format: 'openai/foo' → ['-m', 'opencode/foo']
   */
  readonly decomposeModel?: (modelId: string) => readonly string[];

  /**
   * Reasoning/effort flags. Called when BuildOptions.reasoning is set.
   * Currently used by codex (`-c model_reasoning_effort=X`) and claude
   * (`--effort X`). Returns flags to append, or empty array if not supported.
   *
   * This is separate from decomposeModel because oompa passes reasoning
   * as a standalone parameter (codex:model:reasoning), while claude-web-view
   * encodes it in the composite model ID (gpt-5.3-codex-high).
   * Both paths produce the same CLI flags.
   */
  readonly reasoningFlags?: (level: string) => readonly string[];
}

// =============================================================================
// Build options — what the caller provides
// =============================================================================

/** Options for building a CLI command. Caller provides these. */
export interface BuildOptions {
  /** Model identifier (harness-specific, passed through or decomposed) */
  model?: string;

  /** Prompt text */
  prompt?: string;

  /** Session ID (for create or resume) */
  sessionId?: string;

  /** Whether to resume an existing session (vs create new) */
  resume?: boolean;

  /**
   * Whether to FORK an existing session — inherit its full transcript into a
   * new session id, leaving the original untouched. Use with sessionId set to
   * the SOURCE session (the one being forked from).
   *
   * Only valid for harnesses that set sessionForkFlags. For harnesses without
   * native support (codex, gemini), caller must emulate via cp+resume before
   * calling buildCommand — see sessionForkFlags docs on HarnessConfig.
   *
   * Mutually exclusive with `resume` — fork takes precedence.
   */
  fork?: boolean;

  /** Working directory (used with cwdFlag or passed to process options) */
  cwd?: string;

  /** Whether to include permissions bypass flags */
  bypassPermissions?: boolean;

  /**
   * Reasoning/effort level.
   *   codex  → `-c model_reasoning_effort=X`
   *   claude → `--effort X`  (low | medium | high | xhigh | max)
   *
   * Two ways to specify effort for codex:
   * 1. Composite model ID: model='gpt-5.3-codex-high' (decomposeModel handles it)
   * 2. Separate reasoning: model='gpt-5.3-codex', reasoning='high' (this field)
   *
   * If the model ID already encodes effort, this field is ignored.
   * Ignored for harnesses without reasoningFlags (opencode, gemini, cursor).
   */
  reasoning?: string;

  /** Extra args appended after all generated args (project-specific flags) */
  extraArgs?: readonly string[];

  /**
   * MCP servers to expose to the agent, keyed by server name.
   *
   * Encoded by the harness config's `mcp` encoder. Harnesses with no `mcp`
   * encoder ignore this field entirely (see HarnessConfig.mcp).
   */
  mcpServers?: Readonly<Record<string, McpServerSpec>>;
}

// =============================================================================
// Command spec — what the tool outputs
// =============================================================================

/**
 * Everything a caller needs to spawn the CLI process.
 * The build function produces this; callers exec it.
 */
export interface CommandSpec {
  /** Full argv: [binary, ...args] */
  argv: string[];

  /** What the caller should do with process stdin */
  stdin: StdinBehavior;

  /** What the caller should expect from process stdout */
  stdout: StdoutBehavior;

  /** The prompt text (for stdin delivery or caller reference) */
  prompt?: string;

  /**
   * Extra environment variables the process must be spawned with (e.g.
   * opencode's OPENCODE_CONFIG_CONTENT). MERGE these over the inherited
   * environment — never use them as a replacement env. These win over
   * `envDefaults`.
   */
  env?: Readonly<Record<string, string>>;

  /**
   * Harness defaults filled in only for variables the parent environment
   * left unset. An explicit parent value is kept.
   */
  envDefaults?: Readonly<Record<string, string>>;

  /**
   * Temp files/dirs written for this process only. runCommand deletes them
   * when the child closes; a caller that spawns `argv` itself owns deleting
   * them.
   */
  ownedPaths: readonly string[];
}
