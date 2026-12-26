// One queue for read-modify-write of the stored settings, so one writer cannot
// put back a value another has just replaced or removed.
let queue = Promise.resolve();

/** @template T @param {() => Promise<T>} task @returns {Promise<T>} */
export function withSettingsLock(task) {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}
