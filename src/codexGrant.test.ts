import { describe, expect, it } from 'vitest';
import { fleetDir } from './fleet.mjs';
import { codexGrantsFor, withCodexGrants } from './codexGrant.mjs';

const grants = { trust: '/src/app', write: ['/src/app', '/state/app'] };

describe('codexGrantsFor', () => {
  it('covers the gate queue a landing waits in, which is outside the project\'s state', () => {
    expect(codexGrantsFor({ name: 'app', root: '/src/app', state: '/state/app' }).write).toContain(fleetDir('app'));
  });
});

describe('withCodexGrants', () => {
  it('adds to the default profile, keeping everything else', () => {
    const text = `default_permissions = "mine"
model = "m"

[projects."/src/other"]
trust_level = "trusted"

[permissions.mine]
extends = ":workspace"

[permissions.mine.filesystem]
"/src/other/.git" = "write"
"/state/app" = "read"
`;
    expect(withCodexGrants(text, grants)).toBe(`default_permissions = "mine"
model = "m"

[projects."/src/other"]
trust_level = "trusted"

[permissions.mine]
extends = ":workspace"

[permissions.mine.filesystem]
"/src/other/.git" = "write"
"/state/app" = "write"
"/src/app" = "write"

[projects."/src/app"]
trust_level = "trusted"

[permissions.mine.network]
enabled = true
`);
  });

  it('makes a profile of its own where the default is none of the user\'s, and changes nothing a second time', () => {
    const once = withCodexGrants('model = "m"\n', grants);
    expect(once).toBe(`model = "m"
default_permissions = "skulkr"

[permissions.skulkr]
extends = ":workspace"

[projects."/src/app"]
trust_level = "trusted"

[permissions.skulkr.network]
enabled = true

[permissions.skulkr.filesystem]
"/src/app" = "write"
"/state/app" = "write"
`);
    expect(withCodexGrants(once, grants)).toBe(once);
  });
});
