// Every test reads the agents table's built-in rows unless it writes a table of its own: never this machine's
// ~/.config/skulkr/agents.json or a repository's own rows in its state directory, which a test could otherwise read, and
// a child process it starts too.
import { join } from 'node:path';
import { tmpdir } from 'node:os';

process.env.SKULKR_AGENTS = join(tmpdir(), `skulkr-no-agents-${process.pid}`, 'agents.json');
process.env.SKULKR_GATES = join(tmpdir(), `skulkr-no-gates-${process.pid}`, 'gates.json');
process.env.SKULKR_TENANT_AGENTS = join(tmpdir(), `skulkr-no-agents-${process.pid}`, 'tenants');
