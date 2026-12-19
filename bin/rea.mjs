#!/usr/bin/env node
/**
 * Forward to the bundled REA CLI while protecting the plugin-owned install.
 *
 * Analysis, evidence, environment, configuration, and doctor commands pass
 * through unchanged. Maintenance commands that would register or modify a
 * second REA installation are refused with plugin-manager guidance.
 */

import { pathToFileURL } from 'node:url'
import {
  REA_ENTRY,
  maintenanceCommandGuard,
  maintenanceGuardMessage,
  verifyReaInstallation,
} from '../lib/runtime.js'

const args = process.argv.slice(2)
const blocked = maintenanceCommandGuard(args)

if (blocked !== undefined) {
  process.stderr.write(`${maintenanceGuardMessage(blocked)}\n`)
  process.exitCode = 1
} else {
  try {
    verifyReaInstallation()
    process.argv = [process.execPath, REA_ENTRY, ...args]
    await import(pathToFileURL(REA_ENTRY).href)
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    process.stderr.write(`dsh-rea: cannot start the bundled REA CLI: ${message}\n`)
    process.exitCode = 1
  }
}
