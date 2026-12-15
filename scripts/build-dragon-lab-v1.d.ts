declare module '@/scripts/build-dragon-lab-v1.mjs' {
  export type DragonLabAuditResult = {
    ok: boolean;
    issues: string[];
    notes: string[];
    policyHash: string;
    hashLock: string;
    hashDrift: boolean;
  };

  export type DragonLabVerifyReport = {
    ok: boolean;
    errors: string[];
    scriptCount: number;
    auditResult: DragonLabAuditResult | null;
    bytes: number;
  };

  export function rewriteScopedCss(css: string): string;

  export function extractExecutableScripts(
    html: string,
  ): Array<{ attrs: string; body: string }>;

  export function transformDragonLabHtml(rawHtml: string): string;

  export function verifyDragonLabHtml(html: string): Promise<DragonLabVerifyReport>;
}
