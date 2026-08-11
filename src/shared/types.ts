export type Dialect =
  | "javascript-regex"
  | "postgresql"
  | "ripgrep"
  | "elasticsearch"
  | "mongodb"
  | "mysql"
  | "jq"
  | "cypher";

export const DIALECTS: readonly Dialect[] = [
  "javascript-regex",
  "postgresql",
  "ripgrep",
  "elasticsearch",
  "mongodb",
  "mysql",
  "jq",
  "cypher",
] as const;

export type ValidationStatus = "valid" | "warning" | "invalid";

export type ValidationIssue = {
  code: string;
  message: string;
  path?: string;
};

export type ValidationResult = {
  status: ValidationStatus;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  facts: string[];
};

export type JavascriptRegexOutput = {
  dialect: "javascript-regex";
  pattern: string;
  flags: string;
};

export type PostgresqlOutput = {
  dialect: "postgresql";
  query: string;
  parameters: Array<string | number | boolean | null>;
};

export type RipgrepOutput = {
  dialect: "ripgrep";
  pattern: string;
  flags: string[];
  fileGlob?: string;
};

export type ElasticsearchOutput = {
  dialect: "elasticsearch";
  index: string;
  query: Record<string, unknown>;
};

export type MongodbOutput = {
  dialect: "mongodb";
  collection: string;
  filter: Record<string, unknown>;
  projection?: Record<string, unknown>;
  sort?: Record<string, unknown>;
};

export type MysqlOutput = {
  dialect: "mysql";
  query: string;
  parameters: Array<string | number | boolean | null>;
};

export type JqOutput = {
  dialect: "jq";
  filter: string;
};

export type CypherOutput = {
  dialect: "cypher";
  query: string;
};

export type TranslationOutput =
  | JavascriptRegexOutput
  | PostgresqlOutput
  | RipgrepOutput
  | ElasticsearchOutput
  | MongodbOutput
  | MysqlOutput
  | JqOutput
  | CypherOutput;

export type TranslationContext = {
  sqlSchema?: Record<string, Record<string, string>>;
  sampleInput?: string;
  timezone?: string;
};

export type TranslationMode = "nl" | "query";

export type TranslationRequest = {
  mode?: TranslationMode;
  prompt?: string;
  sourceDialect?: Dialect;
  sourceQuery?: string;
  dialects: Dialect[];
  context?: TranslationContext;
};

export type RefineBase = {
  mode?: TranslationMode;
  prompt?: string;
  sourceDialect?: Dialect;
  sourceQuery?: string;
  dialects: Dialect[];
  context?: TranslationContext;
};

export type RefineRequest = {
  mode: "refine";
  base: RefineBase;
  previous: {
    normalizedIntent: string;
    assumptions: string[];
    translations: TranslationOutput[];
  };
  instruction: string;
  refineDialects: Dialect[];
};

export type DialectResult = {
  dialect: Dialect;
  output: TranslationOutput;
  validation: ValidationResult;
};

export type SemanticDiffEntry = {
  code: string;
  severity: "info" | "warning" | "error";
  dialects: Dialect[];
  message: string;
};

export type TranslationResponse = {
  requestId: string;
  mode: TranslationMode;
  normalizedIntent: string;
  assumptions: string[];
  source?: DialectResult;
  results: DialectResult[];
  semanticDiff: SemanticDiffEntry[];
  refinedDialects?: Dialect[];
  meta: {
    model: string;
    retried: boolean;
    durationMs: number;
  };
};

export type ApiError = {
  requestId: string;
  error: {
    code: string;
    message: string;
    retryable: boolean;
  };
};

export type ExplainClause = {
  fragment: string;
  explanation: string;
};

export type ExplainWarning = {
  code: string;
  message: string;
};

export type ExplainResponse = {
  requestId: string;
  mode: "explain";
  dialect: Dialect;
  query: string;
  validation: ValidationResult;
  summary: string;
  clauses: ExplainClause[];
  warnings: ExplainWarning[];
  assumptions: string[];
  meta: {
    model: string;
    durationMs: number;
  };
};

export type LlmErrorKind =
  | "timeout"
  | "auth"
  | "rate_limit"
  | "upstream"
  | "invalid_output"
  | "aborted";
