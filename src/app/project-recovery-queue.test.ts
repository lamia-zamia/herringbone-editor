import { expect, test, vi } from 'vitest';
import { createAtlasTemplate, openDraft } from '../format-stb/atlas-draft';
import { createRecoveryQueue, type RecoverySnapshot } from './project-recovery-queue';

const base = createAtlasTemplate({ mode: 'corner', labelCounts: [1, 1, 1, 1], shortSide: 2, variantsX: 1, variantsY: 1 }, true);

function snapshot(id: string, seed = 1): RecoverySnapshot {
  const fileName = id + '.png';
  const draft = openDraft(base);
  const artwork = new Map();
  const mapSettings = { seed, width: 8, height: 8 };
  return {
    session: {
      id, fileName, unknownExtensionData: {}, savedRevision: null, nextTileId: 0, untouchedRecovery: false,
      current: { draft, artwork, extensionState: new Map(), mapSettings, revision: 1 },
    },
    entry: { id, fileName, dirty: true },
    project: { fileName, draft, mapSettings, artwork, extensionData: {} },
  };
}

test('reports a failed in-flight snapshot and continues writing other pending projects', async () => {
  const first = snapshot('first');
  const second = snapshot('second');
  const crashed = new Error('The recovery worker stopped.');
  let rejectFirst: ((error: Error) => void) | undefined;
  const inFlight = new Promise<void>((_resolve, reject) => { rejectFirst = reject; });
  const write = vi.fn((pending: RecoverySnapshot) => pending === first ? inFlight : Promise.resolve());
  const report = vi.fn();
  const queue = createRecoveryQueue(write, report);
  const failed = queue.save(first);
  const pending = queue.save(second);
  expect(write.mock.calls).toEqual([[first]]);
  if (!rejectFirst) throw new Error('The test expected an in-flight recovery write.');
  rejectFirst(crashed);
  await expect(failed).resolves.toBe(false);
  await expect(pending).resolves.toBe(true);
  expect(write.mock.calls).toEqual([[first], [second]]);
  expect(report.mock.calls).toEqual([[first.entry, crashed.message], [second.entry, null]]);
});

test('coalesces queued edits per document and rejects overflow without dropping queued writes', async () => {
  const writes: RecoverySnapshot[] = [];
  const gates: (() => void)[] = [];
  const report = vi.fn();
  const queue = createRecoveryQueue((pending) => new Promise<void>((resolve) => {
    writes.push(pending);
    gates.push(resolve);
  }), report);
  const first = snapshot('first');
  const latest = snapshot('second', 10);
  const third = snapshot('third');
  const fourth = snapshot('fourth');
  const overflow = snapshot('overflow');
  try {
    const writing = queue.save(first);
    const older = queue.save(snapshot('second'));
    const replacement = queue.save(latest);
    expect(queue.save({ ...latest })).toBe(replacement);
    const queuedThird = queue.save(third);
    const queuedFourth = queue.save(fourth);
    await expect(queue.save(overflow)).resolves.toBe(false);
    await expect(older).resolves.toBe(false);
    for (const saved of [writing, replacement, queuedThird, queuedFourth]) {
      const finish = gates.shift();
      if (!finish) throw new Error('The test expected an in-flight recovery write.');
      finish();
      await expect(saved).resolves.toBe(true);
    }
    expect(writes).toEqual([first, latest, third, fourth]);
    expect(report).toHaveBeenCalledWith(overflow.entry, 'The recovery queue is full.');
  } finally {
    queue.stop();
  }
});
