export function showTextReview(
  comparison: import('../file-diff/compare.js').Comparison,
  left: HTMLElement,
  right: HTMLElement,
  status: HTMLElement,
  onProgress?: (reviewed: number, total: number) => void,
): void
