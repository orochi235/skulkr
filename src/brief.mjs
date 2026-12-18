/** The briefs a job's prompt is made from: the config's template for a role, or the shipped default, filled in. */
import { readFileSync } from 'node:fs';
import { briefAgentOf, briefPathFor } from './agent/index.mjs';
import { checksOnFleet, onFleetPrefix } from './verify.mjs';

/** The brief for `role` (`reviewer`, `matcher`, `fixer`, `repair`, or `conflict`): the config's template, or the shipped default. */
export const brief = (cfg, role) => readFileSync(briefPathFor(cfg, role), 'utf8');
export const fill = (text, vars) => text.replace(/\{\{(\w+)\}\}/g, (_, k) => String(vars[k] ?? ''));
/** What every brief may name besides its own variables: the project and its rules and checks. A repair or conflict
 *  repair takes the fixer's rules unless the config gives it its own. */
export const projectVars = (cfg, role) => ({
  project: cfg.name, rules: cfg.rules[role] ?? (role === 'repair' || role === 'conflict' ? cfg.rules.fixer : undefined) ?? '',
  test: cfg.checks.test, typecheck: cfg.checks.typecheck, lint: cfg.checks.lint,
  // Before a whole-repo check's command in a brief: runs it on the fleet under the local runner, else nothing.
  onFleet: onFleetPrefix(cfg, 'typecheck', 15, 'checks'),
  // Before a brief's test command: its test files on the fleet under the local runner, in one call, else nothing.
  onFleetTests: onFleetPrefix(cfg, 'test', 10, 'tests'),
  // The agent running the role: the instructions file it loads on its own, and who its commits name as co-author.
  instructions: briefAgentOf(cfg, role).instructions, coAuthor: briefAgentOf(cfg, role).coAuthor,
});

/** The fixer brief's "Fix the rule, not the case" section, for a guided fix's session, which reads no brief. Empty when
 *  the brief has none. */
export const guidedRuleOf = (cfg) => {
  const section = /^## Fix the rule, not the case\n[\s\S]*?(?=^## |(?![\s\S]))/m.exec(brief(cfg, 'fixer'))?.[0]?.trim();
  return section ? `${section}\n\n` : '';
};

/**
 * The fixer brief's "Before reporting" section, retitled and filled for a guided fix's session (docs/scour.md "Guided
 * fix runs"). The session runs on the machine driving the round, so where the project has a fleet (the onto runner, or
 * the local runner's fleet checks) its tests and whole-repo checks go there by a plain `onto do`, after committing,
 * since onto syncs commits; else they run in the worktree. Empty when the brief has none.
 */
export const guidedChecksOf = (cfg) => {
  const section = /^## Before reporting\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(brief(cfg, 'fixer'))?.[1]?.trim();
  if (!section) return '';
  const fleet = cfg.runner === 'onto' || checksOnFleet(cfg);
  const onto = (kind, minutes, name) => (fleet ? `onto do --kind ${kind} --task ${cfg.name}-guided-${name} --expect ${minutes}m --about "guided fix" -- ` : '');
  const lead = fleet ? 'Commit first: every test and whole-repo check below runs on the fleet, which syncs commits, never on this machine.\n\n' : '';
  return `## Before \`--land\`\n\n${lead}${fill(section, { ...projectVars(cfg, 'fixer'), onFleet: onto('typecheck', 15, 'checks'), onFleetTests: onto('test', 10, 'tests') })}\n\n`;
};
