export const privacyFrontendSuite: string;
export const privacyFrontendCases: readonly string[];
export const privacyFrontendModes: readonly string[];
export function frontendCheck(value: unknown, code?: string): asserts value;
export function frontendCaseFullName(id: string): string;
export function frontendCanaries(nonce: string): Readonly<Record<'email' | 'password' | 'username' | 'body' | 'access' | 'refresh' | 'verification', string>>;
export class FrontendDiagnosticCapture {
  constructor(limit?: number);
  limit: number; bytes: number; events: number; invalid: boolean;
  text(text: string): void;
  value(value: unknown): void;
  utf8(bytes: Uint8Array): void;
  clean(values: string[], requireEvent?: boolean): boolean;
}
export function validateFrontendReport(report: unknown, runId: string): unknown;
export function validateFrontendChild(summary: unknown, scenario: string, exit: { code: number | null; signal: string | null }): unknown;
export function projectFrontendChild(summary: unknown): unknown;
export function projectFrontendLifecycle(value: unknown): unknown;
export function closeFrontendBuilder(run: { stop(): unknown } | undefined, state: { promise?: Promise<unknown> }, timeoutMs?: number): Promise<unknown>;
