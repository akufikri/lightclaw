// ─── Agent Roles ───────────────────────────────────────────────────────────────

export type AgentRole = 'planner' | 'executor' | 'validator';

// ─── Plan & Steps ──────────────────────────────────────────────────────────────

export interface Step {
  readonly id: string;
  readonly action: string;
  readonly tool?: string;
  readonly params?: Record<string, unknown>;
  readonly reasoning?: string;
}

export interface Plan {
  readonly taskId: string;
  readonly goal: string;
  readonly steps: readonly Step[];
}

// ─── Execution ─────────────────────────────────────────────────────────────────

export type StepStatus = 'pending' | 'running' | 'success' | 'failed' | 'skipped';

export interface StepResult {
  readonly stepId: string;
  readonly status: StepStatus;
  readonly output: unknown;
  readonly error?: string;
}

export interface ExecutionResult {
  readonly taskId: string;
  readonly stepResults: readonly StepResult[];
  readonly allSucceeded: boolean;
}

// ─── Validation ────────────────────────────────────────────────────────────────

export interface ValidationResult {
  readonly valid: boolean;
  readonly reason: string;
  readonly taskId: string;
}

// ─── API ───────────────────────────────────────────────────────────────────────

export interface TaskRequest {
  readonly task: string;
  readonly sessionId?: string;
}

export type TaskResponseStatus = 'success' | 'failed' | 'invalid';

export interface TaskResponse {
  readonly taskId: string;
  readonly status: TaskResponseStatus;
  readonly result?: unknown;
  readonly reason?: string;
  readonly correlationId: string;
}

// ─── Tools ─────────────────────────────────────────────────────────────────────

export const TOOL_NAMES = ['fetch', 'readFile', 'calculate', 'openBrowser', 'browserNavigate', 'browserGetContent', 'browserGetCurrentUrl', 'browserClick', 'browserType', 'browserScroll', 'browserPressKey', 'browserWaitFor', 'browserCollectProducts'] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export interface ToolInput {
  readonly name: ToolName;
  readonly params: Record<string, unknown>;
}

export interface ToolOutput {
  readonly success: boolean;
  readonly result?: unknown;
  readonly error?: string;
}

// ─── LLM ───────────────────────────────────────────────────────────────────────

export interface LLMMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

export interface LLMResponse {
  readonly content: string;
  readonly model: string;
}

// ─── Logging ───────────────────────────────────────────────────────────────────

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  readonly timestamp: string;
  readonly correlationId: string;
  readonly level: LogLevel;
  readonly operation: string;
  readonly message: string;
  readonly data?: Record<string, unknown>;
  readonly durationMs?: number;
}

// ─── Session ───────────────────────────────────────────────────────────────────

export interface ConversationTurn {
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly timestamp: string;
}

export interface Session {
  readonly id: string;
  readonly turns: ConversationTurn[];
  readonly createdAt: string;
  lastActiveAt: string;
}

// ─── Orchestrator Events ───────────────────────────────────────────────────────

export type TaskPhase = 'planning' | 'executing' | 'validating';

export type TaskEventType =
  | 'phase_start'
  | 'phase_done'
  | 'step_start'
  | 'step_done';

export interface TaskEvent {
  readonly type: TaskEventType;
  readonly phase?: TaskPhase;
  readonly step?: {
    readonly id: string;
    readonly action: string;
    readonly index: number;
    readonly total: number;
  };
  readonly status?: 'success' | 'failed';
  readonly error?: string;
  readonly meta?: Record<string, unknown>;
}

export type EventHandler = (event: TaskEvent) => void;

// ─── Skills ────────────────────────────────────────────────────────────────────

export type SkillType = 'builtin' | 'custom';

export interface Skill {
  id: string;
  name: string;
  description: string;
  type: SkillType;
  enabled: boolean;
  content?: string;   // injected into planner system prompt when active
  filePath?: string;  // source file (for custom skills)
  createdAt: string;
}

// ─── Scheduled Agent ───────────────────────────────────────────────────────────

export type AgentOutput = 'file' | 'webhook' | 'stdout';

export interface ScheduledAgent {
  id: string;
  name: string;
  description: string;
  schedule: string;           // cron expression e.g. "0 8 * * *"
  task: string;               // task template, supports {date} {time} {day}
  output: AgentOutput;
  outputPath?: string;        // dir for file output
  webhookUrl?: string;        // URL for webhook output
  enabled: boolean;
  createdAt: string;
  lastRunAt?: string;
  lastStatus?: 'success' | 'failed';
  lastResult?: string;
}

// ─── Memory ────────────────────────────────────────────────────────────────────

export interface MemoryEntry {
  readonly id: string;
  readonly timestamp: string;
  readonly task: string;
  readonly plan: Plan;
  readonly executionResult: ExecutionResult;
  readonly validationResult: ValidationResult;
}
