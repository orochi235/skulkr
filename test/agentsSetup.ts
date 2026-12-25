// Every test reads the agents table's built-in rows unless it writes a table of its own: never this machine's
// ~/.config/skulkr/agents.json or a repository's own rows in its state directory, which a test could otherwise read, and
// a child process it starts too.
import { join } from 'node:path';
import { tmpdir } from 'node:os';

process.env.SKULKR_AGENTS = join(tmpdir(), `skulkr-no-agents-${process.pid}`, 'agents.json');
process.env.SKULKR_GATES = join(tmpdir(), `skulkr-no-gates-${process.pid}`, 'gates.json');
process.env.SKULKR_TENANT_AGENTS = join(tmpdir(), `skulkr-no-agents-${process.pid}`, 'tenants');
// Nor the account this machine's dashboard runs as, nor whether a drain started this run (a gate of skulkr's own).
process.env.SKULKR_DASHBOARD_ACCOUNT = join(tmpdir(), `skulkr-no-agents-${process.pid}`, 'dashboard.json');
delete process.env.SKULKR_DRAIN;
// No test reads this machine's account limits or is held by them: quota tests set this to a directory of their own.
process.env.SKULKR_QUOTA = 'off';
