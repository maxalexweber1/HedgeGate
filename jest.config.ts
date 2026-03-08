import type { Config } from "jest";

const config: Config = {
  preset: "ts-jest",
  testEnvironment: "node",
  roots: ["<rootDir>/test"],
  testMatch: ["**/*.test.ts"],
  moduleFileExtensions: ["ts", "js", "json"],
  setupFiles: ["<rootDir>/test/setup.ts"],
  collectCoverageFrom: ["srv/**/*.ts", "!srv/**/*.d.ts", "!srv/**/index.ts"],
  coveragePathIgnorePatterns: ["/node_modules/", "/@cds-models/", "/gen/"],
  clearMocks: true,
  restoreMocks: true,
  verbose: true,
};

export default config;
