# Codex Workspace Rules

## Stack & Language Conventions
- Discord bot using plain JavaScript. Never generate TypeScript files, interfaces, or type annotations.

## Context & File Reading
- Never scan the full repository. Only inspect files explicitly named or directly imported by the target component/endpoint.

## Terminal & Docker Execution
- Run targeted tests instead of the entire test suite.

## Workflow for Features & Fixes
- For multi-file feature requests, list the exact files you plan to create or modify in 3–5 bullet points and wait for confirmation before writing code.
- Keep diffs concise; do not rewrite untouched sections of a file.
