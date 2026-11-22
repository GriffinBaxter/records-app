let operationQueue: Promise<void> = Promise.resolve();

export async function withRepositoryLock<T>(
  operation: () => Promise<T>,
): Promise<T> {
  const previous = operationQueue;
  let release!: () => void;
  operationQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await operation();
  } finally {
    release();
  }
}
