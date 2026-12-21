/** The self-test against the emulator: it must name the rule set that the harness loaded, and find the essentials working. */
import { DB_URL } from '../lib/emu.mjs';
import { SET } from '../lib/probe.mjs';
import { checkRoomRules } from '../selftest-core.mjs';

const report = await checkRoomRules(DB_URL, 'zzcheck', { projectId: 'demo-sushi' });
for (const c of report.checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'}  ${c.name}${c.detail && !c.ok ? `  (${c.detail})` : ''}`);
const ok = report.ruleSet === SET && report.essentialsOk && (SET !== 'new' || report.protectedOk);
console.log(`[selftest] loaded=${SET} detected=${report.ruleSet} essentials=${report.essentialsOk} protections=${report.protectedOk} → ${ok ? 'as expected' : 'MISMATCH'}`);
process.exit(ok ? 0 : 1);
