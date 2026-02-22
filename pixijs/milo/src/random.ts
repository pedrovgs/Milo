/** Returns a function that picks a random item from the array without repeating the last pick. */
export function createNoRepeatPicker<T>(items: T[]): () => T {
  let lastIndex = -1;
  return () => {
    if (items.length <= 1) return items[0];
    let index: number;
    do {
      index = Math.floor(Math.random() * items.length);
    } while (index === lastIndex);
    lastIndex = index;
    return items[index];
  };
}
