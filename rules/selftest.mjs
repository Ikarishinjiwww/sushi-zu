/**
 * "Check the room's rules" from the command line:
 *   node rules/selftest.mjs <databaseURL> [prefix]
 * Prints which rule set is installed and whether the essentials work (see selftest-core.mjs for what it writes).
 * Exit code 0 when the essentials work (and, under the new rules, the protections hold).
 */
import { checkRoomRules } from './selftest-core.mjs';

const url = process.argv[2];
if (!url) {
  console.error('usage: node rules/selftest.mjs <databaseURL> [prefix]');
  process.exit(2);
}
const report = await checkRoomRules(url, process.argv[3] ?? 'zzcheck');
for (const c of report.checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'}  ${c.name}${c.detail && !c.ok ? `  (${c.detail})` : ''}`);
console.log(`rule set: ${report.ruleSet}; essentials: ${report.essentialsOk ? 'ok' : 'BROKEN'}; protections: ${report.protectedOk ? 'on' : 'off'}; room: ${report.roomId}`);
process.exit(report.essentialsOk && (report.ruleSet !== 'new' || report.protectedOk) ? 0 : 1);
