import { useEffect } from 'react';

/** Swap the tab icon (and title) while a page is open; put the site's own back when it closes. */
export function usePageIcon(href: string, title?: string) {
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    const prevHref = link?.getAttribute('href');
    const prevTitle = document.title;
    if (link) link.setAttribute('href', href);
    if (title) document.title = title;
    return () => {
      if (link && prevHref) link.setAttribute('href', prevHref);
      document.title = prevTitle;
    };
  }, [href, title]);
}
