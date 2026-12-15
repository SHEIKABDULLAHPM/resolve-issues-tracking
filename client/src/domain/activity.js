export function sortActivityChronologically(entries) {
  return [...entries].sort(
    (first, second) => new Date(first.createdAt).getTime() - new Date(second.createdAt).getTime(),
  );
}
