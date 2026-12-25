import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Sync } from '../src/state/sync';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('sends many changes together, with the latest progress', async () => {
  let save = 'a';
  const send = vi.fn(() => Promise.resolve(true));
  const sync = new Sync(() => save, send);
  sync.touch();
  await vi.advanceTimersByTimeAsync(2000);
  save = 'b';
  sync.touch();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(send.mock.calls).toEqual([['b', false]]);
});

it('tries again when the connection fails', async () => {
  const send = vi.fn(() => Promise.resolve(true)).mockResolvedValueOnce(false);
  new Sync(() => 'a', send).touch();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(send).toHaveBeenCalledTimes(2);
});

it('sends nothing when nothing has changed or it was dropped', async () => {
  const send = vi.fn(() => Promise.resolve(true));
  const sync = new Sync(() => 'a', send);
  await sync.flush(true);
  sync.touch();
  sync.drop();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(send).not.toHaveBeenCalled();
});
