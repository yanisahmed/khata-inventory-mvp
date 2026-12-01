import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NAV_SECTIONS } from '@/components/layout/nav-config';

/**
 * Navigation-route coverage.
 *
 * Every destination in the sidebar must resolve to a real route — a nav item
 * pointing at a missing page renders a 404 for the user, so the two lists have
 * to stay in step. This is a structural check: the route group `(app)` in the
 * path is a Next.js grouping segment and is not part of the URL.
 */

const APP_DIR = join(process.cwd(), 'src', 'app');

/** Resolve a URL path to the page file that serves it. */
function pageFileFor(href: string): string {
  const segments = href.split('/').filter(Boolean);

  // Walk the app directory one segment at a time. At each level the next
  // segment may sit directly in the current directory, or inside a route
  // group such as `(app)` — a group is a grouping segment, not part of the
  // URL, so it may wrap any part of the path.
  let candidates = [APP_DIR];

  for (const segment of segments) {
    const next: string[] = [];

    for (const candidate of candidates) {
      next.push(join(candidate, segment));

      // Descend through a route group first, then through the segment.
      for (const group of ['(app)', '(auth)']) {
        const groupDir = join(candidate, group);
        if (existsSync(groupDir)) {
          next.push(join(groupDir, segment));
        }
      }
    }

    candidates = next;
  }

  for (const candidate of candidates) {
    const page = join(candidate, 'page.tsx');
    if (existsSync(page)) return page;
  }

  return join(APP_DIR, ...segments, 'page.tsx');
}

describe('navigation route coverage', () => {
  const navHrefs = NAV_SECTIONS.flatMap((section) =>
    section.items.map((item) => item.href),
  );

  it('declares the expected destinations', () => {
    expect(navHrefs).toHaveLength(13);
  });

  it('has no duplicate destinations', () => {
    expect(new Set(navHrefs).size).toBe(navHrefs.length);
  });

  it.each(navHrefs)('serves %s with a page', (href) => {
    expect(existsSync(pageFileFor(href))).toBe(true);
  });

  it('gives every nav item a permission', () => {
    for (const section of NAV_SECTIONS) {
      for (const item of section.items) {
        expect(item.permission).toBeTruthy();
        expect(item.labelKey).toBeTruthy();
      }
    }
  });
});
