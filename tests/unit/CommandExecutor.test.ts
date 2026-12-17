import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandExecutor } from '../../src/commands/CommandExecutor';
import { LIMITS } from '../../src/config';
import { createDefaultRegistry } from '../../src/tools';
import { demoStore, FakeMap } from './helpers';

const setup = () => {
  const store = demoStore();
  const registry = createDefaultRegistry();
  const exec = new CommandExecutor(registry, { store, map: new FakeMap() });
  return { store, registry, exec };
};

describe('CommandExecutor', () => {
  // Tool definitions are module singletons: always restore spies.
  afterEach(() => vi.restoreAllMocks());

  it('runs the full pipeline and records timings separately', async () => {
    const { exec } = setup();
    const r = await exec.run('{"operation":"count_features","parameters":{"layer":"écoles"}}');
    expect(r.status).toBe('executed');
    expect(r.result!.values).toEqual({ count: 2 });
    expect(r.command!.parameters.layer).toBe('schools');
    expect(r.timings.executeMs).toBeGreaterThanOrEqual(0);
    expect(r.timings.totalMs).toBeGreaterThanOrEqual(r.timings.parseMs);
    expect(exec.log.list()[0]).toBe(r);
  });

  it('dry run (Preview) validates without executing', async () => {
    const { exec, store, registry } = setup();
    const spy = vi.spyOn(registry.get('buffer')!, 'execute');
    const r = await exec.run('{"operation":"buffer","parameters":{"layer":"schools","distance":100}}', { dryRun: true });
    expect(r.status).toBe('validated');
    expect(spy).not.toHaveBeenCalled();
    expect(store.has('schools_buffer_100m')).toBe(false);
  });

  it('never executes an invalid command', async () => {
    const { exec, registry } = setup();
    const spies = registry.list().map((t) => vi.spyOn(t, 'execute'));
    const bad = [
      'not json',
      '{"operation":"show_layer","parameters":{"layer":"hospitals"}}',
      '{"operation":"buffer","parameters":{"layer":"schools","distance":1,"unit":"degrees"}}',
      '{"operation":"run_js","parameters":{"code":"alert(1)"}}',
    ];
    for (const b of bad) expect(['parse_error', 'invalid']).toContain((await exec.run(b)).status);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });

  it('re-validates at execution time against the current state', async () => {
    const { exec, store } = setup();
    const cmd = '{"operation":"show_layer","parameters":{"layer":"parks"}}';
    expect((await exec.run(cmd, { dryRun: true })).status).toBe('validated');
    store.remove('parks');
    expect((await exec.run(cmd)).status).toBe('invalid');
  });

  it('reports runtime errors from tools without throwing', async () => {
    const { exec, registry } = setup();
    vi.spyOn(registry.get('count_features')!, 'execute').mockImplementation(() => { throw new Error('boom'); });
    const r = await exec.run('{"operation":"count_features","parameters":{"layer":"parks"}}');
    expect(r).toMatchObject({ status: 'execution_error', error: { key: 'error.execution', params: { detail: 'boom' } } });
  });

  it('keeps a bounded diagnostics log', async () => {
    const { exec } = setup();
    for (let i = 0; i < LIMITS.maxDiagnostics + 5; i++) await exec.run('{}');
    expect(exec.log.list()).toHaveLength(LIMITS.maxDiagnostics);
  });

  it('chained manual commands: buffer then count the result layer', async () => {
    const { exec } = setup();
    await exec.run('{"operation":"buffer","parameters":{"layer":"schools","distance":250,"output_layer":"school_zones"}}');
    const r = await exec.run('{"operation":"count_features","parameters":{"layer":"school_zones"}}');
    expect(r.result!.values).toEqual({ count: 2 });
  });
});
