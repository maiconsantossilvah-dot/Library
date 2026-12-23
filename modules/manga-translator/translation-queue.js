// Only one job owns the inference worker. Rebuild the speculative window on
// navigation without losing explicit requests or retrying failed pages in a loop.
export function createQueue(length, run, onError, onIdle) {
  const requested = new Set(),
    done = new Set();
  let focus = 0,
    ahead = -1,
    paused = false,
    active = null,
    closed = false;
  function next() {
    if (requested.has(focus) || (ahead >= 0 && !done.has(focus))) return focus;
    for (let i = 1; i <= ahead && focus + i < length; i++)
      if (!done.has(focus + i)) return focus + i;
    return requested.values().next().value;
  }
  async function pump() {
    if (active || paused || closed) return;
    const index = next();
    if (index === undefined) {
      onIdle();
      return;
    }
    const controller = new AbortController();
    active = { index, controller };
    try {
      await run(index, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) onError(index, error);
    } finally {
      if (!controller.signal.aborted) {
        done.add(index);
        requested.delete(index);
      }
      active = null;
      pump();
    }
  }
  function abort() {
    active?.controller.abort();
  }
  return {
    navigate(index, lookahead) {
      focus = index;
      ahead = lookahead;
      pump();
    },
    request(index) {
      if (index === undefined) {
        for (let i = 0; i < length; i++) requested.add(i);
      } else requested.add(index);
      paused = false;
      pump();
    },
    pause() {
      paused = true;
      abort();
    },
    resume() {
      paused = false;
      pump();
    },
    get paused() {
      return paused;
    },
    get busy() {
      return !!active || next() !== undefined;
    },
    get pending() {
      return requested.size;
    },
    close() {
      closed = true;
      requested.clear();
      abort();
    },
  };
}
