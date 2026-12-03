import { useCallback, useEffect, useState } from 'react';

export interface PaginatedSlice<T> {
  pageItems: T[];
  pageIndex: number;
  totalPages: number;
  startIndex: number;
}

export interface SplitMagicSlide {
  kind: 'pairings' | 'standings';
  pageIndex: number;
  kindPageCount: number;
}

export function paginateItems<T>(
  items: T[],
  pageSize: number,
  pageIndex: number
): PaginatedSlice<T> {
  const safeSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(items.length / safeSize));
  const safePageIndex = Math.max(0, Math.min(pageIndex, totalPages - 1));
  const startIndex = safePageIndex * safeSize;
  const pageItems = items.slice(startIndex, startIndex + safeSize);

  return {
    pageItems,
    pageIndex: safePageIndex,
    totalPages,
    startIndex,
  };
}

export function buildSplitMagicSlides(
  pairingsCount: number,
  standingsCount: number,
  pairingsPageSize: number,
  standingsPageSize: number
): SplitMagicSlide[] {
  const slides: SplitMagicSlide[] = [];
  const pairingsPages =
    pairingsCount > 0 ? Math.ceil(pairingsCount / Math.max(1, pairingsPageSize)) : 0;
  const standingsPages =
    standingsCount > 0 ? Math.ceil(standingsCount / Math.max(1, standingsPageSize)) : 0;

  for (let i = 0; i < pairingsPages; i++) {
    slides.push({
      kind: 'pairings',
      pageIndex: i,
      kindPageCount: pairingsPages,
    });
  }

  for (let i = 0; i < standingsPages; i++) {
    slides.push({
      kind: 'standings',
      pageIndex: i,
      kindPageCount: standingsPages,
    });
  }

  return slides;
}

export function useAutoSlideIndex(
  slideCount: number,
  intervalMs = 9000
): number {
  const total = Math.max(1, slideCount);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    setIndex((prev) => (prev >= total ? 0 : prev));
    if (total <= 1) return;

    const handle = setInterval(() => {
      setIndex((prev) => (prev + 1) % total);
    }, intervalMs);

    return () => clearInterval(handle);
  }, [total, intervalMs]);

  return index >= total ? 0 : index;
}

export function useAutoPagination<T>(
  items: T[],
  pageSize: number,
  intervalMs = 9000
): PaginatedSlice<T> {
  const totalPages = Math.max(1, Math.ceil(items.length / Math.max(1, pageSize)));
  const pageIndex = useAutoSlideIndex(totalPages, intervalMs);
  return paginateItems(items, pageSize, pageIndex);
}

export function useElementHeight(): [(node: HTMLElement | null) => void, number] {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [height, setHeight] = useState(0);

  const ref = useCallback((node: HTMLElement | null) => {
    setElement(node);
  }, []);

  useEffect(() => {
    if (!element) {
      setHeight(0);
      return;
    }

    const update = () => {
      const next = Math.floor(element.clientHeight);
      setHeight((prev) => (prev === next ? prev : next));
    };

    update();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(update);
      observer.observe(element);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [element]);

  return [ref, height];
}

export function computeFitItems(
  containerHeight: number,
  options: {
    headerHeight?: number;
    rowHeight: number;
    gap?: number;
    columns?: number;
    min?: number;
    max?: number;
    fallback: number;
  }
): number {
  const {
    headerHeight = 0,
    rowHeight,
    gap = 0,
    columns = 1,
    min = 1,
    max = 20,
    fallback,
  } = options;
  if (containerHeight <= 0) return fallback;
  const usable = containerHeight - headerHeight;
  if (usable < rowHeight) return min * columns;
  const rows = Math.floor((usable + gap) / (rowHeight + gap));
  const clampedRows = Math.max(min, Math.min(max, rows));
  return clampedRows * columns;
}
