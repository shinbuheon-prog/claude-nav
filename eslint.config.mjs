import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // 프로젝트 추가 (2026-10-16): 기획 덱 빌드 스크립트(CommonJS)와 Prisma 생성물은 앱 코드가 아니다
    "docs/**",
    "prisma/**",
    ".githooks/**",
  ]),
]);

export default eslintConfig;
