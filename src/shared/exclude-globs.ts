/** Default `privacy.excludeGlobs` (ENGINEERING.md section 3.1). */
export const DEFAULT_EXCLUDE_GLOBS: readonly string[] = [
  "**/.env",
  "**/.env.*",
  "**/*.pem",
  "**/*.key",
  "**/*.p12",
  "**/*.pfx",
  "**/id_rsa*",
  "**/secrets/**",
  "**/*.lock",
  "**/package-lock.json",
  "**/pnpm-lock.yaml",
  "**/yarn.lock",
  "**/*.min.js",
  "**/*.min.css",
  "**/*.map",
];
