type PracticeStore = 'books' | 'removedCards' | 'studyProgress';

export function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function practiceTransaction<T>(
  stores: PracticeStore | PracticeStore[],
  mode: 'readonly' | 'readwrite',
  run: (transaction: IDBTransaction) => Promise<T>,
): Promise<T> {
  const open = indexedDB.open('kanji-islands-practice-books', 3);
  open.onupgradeneeded = ({ oldVersion }) => {
    const db = open.result;
    if (oldVersion < 1) db.createObjectStore('books', { keyPath: 'id' });
    if (oldVersion < 2) db.createObjectStore('removedCards', { keyPath: ['bookId', 'key'] });
    if (oldVersion < 3) db.createObjectStore('studyProgress', { keyPath: 'bookId' });
  };
  const db = await requestResult(open);
  db.onversionchange = () => db.close();
  try {
    const transaction = db.transaction(stores, mode, {
      durability: mode === 'readwrite' ? 'strict' : 'default',
    });
    const committed = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () =>
        reject(transaction.error ?? new DOMException('Transaction aborted'));
    });
    const work = new Promise<T>((resolve) => resolve(run(transaction)));
    try {
      const [result] = await Promise.all([work, committed]);
      return result;
    } catch (error) {
      try {
        transaction.abort();
      } catch {
        // A failed request may have already aborted the transaction.
      }
      throw error;
    }
  } finally {
    db.close();
  }
}
