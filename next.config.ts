import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone", // 컨테이너 이미지용 최소 번들 (Dockerfile web 단계, ADR-002)
  poweredByHeader: false, // 프레임워크 이름을 응답 헤더로 알리지 않는다
  /* config options here */
  cacheComponents: false, // v0 내부 콘솔: 서버 컴포넌트가 DB를 직접 읽는다 (2026-10-16)
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
