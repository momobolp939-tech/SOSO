export type BotPose =
  | 'idle'
  | 'walk'
  | 'look'
  | 'lie'
  | 'sleep'
  | 'think'
  | 'listen'
  | 'speak'
  | 'scan';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode: 'text' | 'voice';
  ts: number;
  pending?: boolean;
}

export interface AppNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  ts: number;
  read?: boolean;
}

export interface Observation {
  id: number;
  ts: number;
  kind: string;
  title: string;
  content: string;
  topic: string | null;
  confidence: number;
  objects: string[];
  hasImage?: boolean;
  source?: string | null;
}

export interface VisionResult extends Observation {
  text?: string[];
  questions?: string[];
  provider?: string;
}

export interface Fact {
  id: number;
  ts: number;
  subject: string;
  predicate: string;
  object: string;
  confidence: number;
  source: string | null;
}

export interface Idea {
  id: number;
  ts: number;
  title: string;
  thesis: string;
  monetise: string[];
  steps: string[];
  effort: 'low' | 'medium' | 'high';
  potential: number;
  risk: 'low' | 'medium' | 'high';
  status: 'new' | 'kept' | 'dropped' | 'building';
  tags: string[];
}

export interface ResearchEntry {
  id: number;
  ts: number;
  topic: string;
  query: string;
  summary: string;
  urls: string[];
}

export interface AutonomyStatus {
  running: boolean;
  lastRunAt: number | null;
  nextRunAt: number | null;
  lastError: string | null;
  currentTopic: string | null;
  runs: number;
  enabled: boolean;
  intervalMin: number;
  queued: number;
}

export interface BrainStatus {
  active: string;
  activeLabel: string;
  providers: {
    id: string;
    label: string;
    available: boolean;
    vision: boolean;
  }[];
  /** Set when the active provider is in a cooldown after failing. */
  cooling?: { reason: string; until: number } | null;
}

export interface QuotaStatus {
  day: string;
  used: number;
  limit: number;
  remaining: number;
  exhausted: boolean;
  resetAt: number;
}

/** What Soso thinks he has learned, after thinking it over. */
export interface Reflection {
  id: number;
  ts: number;
  headline: string;
  learned: string[];
  patterns: string[];
  gaps: string[];
  questions: string[];
  report: string;
  provider: string | null;
}

/** Something that went wrong, kept so it can be looked at later. */
export interface ErrorEntry {
  id: number;
  ts: number;
  severity: string;
  source: string;
  message: string;
  detail: string | null;
  hint: string | null;
}

/** Which voice Soso is talking with. */
export interface VoiceStatus {
  /** True when the server can turn text into real speech. */
  server: boolean;
  provider: string | null;
  label: string | null;
  model: string | null;
  voice: string | null;
  aiGenerated: boolean;
  /** How many of the day's server voices are left. */
  quota?: {
    used: number;
    limit: number;
    remaining: number;
    exhausted: boolean;
    resetAt: number;
  } | null;
}

export interface ServerStatus {
  ok: boolean;
  brain: BrainStatus;
  autonomy: AutonomyStatus;
  quota?: QuotaStatus;
  profile?: Profile;
  power?: boolean;
  ideasEnabled?: boolean;
  memory: Record<string, number>;
  serverTime: number;
}

export interface Profile {
  name: string;
  title: string;
  voice: string;
  creator: string;
  appearance: string;
  greeting: string;
  notes: string;
}

export interface MemoryOverview {
  generatedAt: number;
  operator?: {
    name: string;
    title: string;
    creator: string;
    appearance: string;
  };
  totals: {
    facts: number;
    observations: number;
    ideas: number;
    research: number;
    conversations: number;
  };
  subjects: { subject: string; items: { id: number; predicate: string; object: string; ts: number }[] }[];
  topics: { topic: string; count: number }[];
  people: { id: number; subject: string; predicate: string; object: string; ts: number }[];
  ideas: { id: number; title: string; status: string; potential: number; ts: number }[];
  recentResearch: { id: number; topic: string; summary: string; ts: number }[];
  recentConversations: { role: string; content: string; ts: number }[];
}

/** A command the operator triggered by voice or text. */
export interface Command {
  type: string;
  value?: string;
}

export interface LinkUnderstanding {
  id: number;
  url: string;
  kind: string;
  title: string;
  author: string;
  hasTranscript: boolean;
  transcriptChars: number;
  summary: string;
  keyPoints: string[];
  questionsForNaheem: string[];
  opportunities: string[];
  whatHeMightNotGet: string[];
}
