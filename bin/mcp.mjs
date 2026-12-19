#!/usr/bin/env node
/**
 * Start the pinned REA MCP server over the inherited stdio transport.
 *
 * The DSH MCP client invokes this file with DSH's own runtime. This launcher
 * resolves the package-owned copy of REA, validates the exact version, and
 * hands the process to REA's public CLI entry without PATH or network lookup.
 */

import { pathToFileURL } from 'node:url'
import { REA_ENTRY, verifyReaInstallation } from '../lib/runtime.js'

try {
  verifyReaInstallation()
  process.argv = [process.execPath, REA_ENTRY, 'mcp']
  await import(pathToFileURL(REA_ENTRY).href)
} catch (cause) {
  const message = cause instanceof Error ? cause.message : String(cause)
  process.stderr.write(`dsh-rea: cannot start the bundled REA MCP server: ${message}\n`)
  process.exitCode = 1
}
