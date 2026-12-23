import { useEffect } from 'react';

export type TvRemoteCommand =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'select'
  | 'back'
  | 'home'
  | 'playPause';

interface UseTvRemoteNavigationOptions {
  onBack?: () => void;
  onHome?: () => void;
}

declare global {
  interface Window {
    __kinoRemoteCommand?: (command: TvRemoteCommand) => boolean;
  }
}

const FOCUSABLE_SELECTOR = [
  'button:not([disabled]):not([tabindex="-1"])',
  'a[href]:not([tabindex="-1"])',
  '[role="button"]:not([aria-disabled="true"]):not([tabindex="-1"])',
  '[role="tab"]:not([aria-disabled="true"])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex="0"]',
].join(',');

function getActiveScope(): ParentNode {
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"], [aria-modal="true"]'),
  ).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
  return dialogs[dialogs.length - 1] ?? document;
}

function isElementVisible(el: HTMLElement): boolean {
  if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') {
    return false;
  }
  const style = getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width >= 6 && rect.height >= 6;
}

function getFocusableElements(): HTMLElement[] {
  const scope = getActiveScope();
  return Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isElementVisible);
}

function centerOf(rect: DOMRect): { x: number; y: number } {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function isTypingTarget(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea' || el.isContentEditable) return true;
  if (tag === 'input') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return ['text', 'search', 'email', 'password', 'url', 'tel', 'number'].includes(type);
  }
  return false;
}

function toggleActiveVideo(): boolean {
  const videos = Array.from(document.querySelectorAll<HTMLVideoElement>('video')).filter(
    (v) => v.readyState >= 1 || Boolean(v.currentSrc || v.src),
  );
  const video = videos[videos.length - 1];
  if (!video) return false;
  if (video.paused) {
    video.play().catch(() => {});
  } else {
    video.pause();
  }
  return true;
}

/**
 * Spatial Apple TV-style D-pad navigation engine for arrow keys,
 * Bluetooth remotes, and the native iOS AirPlay remote overlay.
 */
export function useTvRemoteNavigation({ onBack, onHome }: UseTvRemoteNavigationOptions = {}) {
  useEffect(() => {
    let focusedEl: HTMLElement | null = null;
    let remoteMode = false;

    const clearFocusMark = () => {
      if (focusedEl) {
        focusedEl.removeAttribute('data-tv-focused');
      }
      focusedEl = null;
    };

    const setRemoteActive = (active: boolean) => {
      remoteMode = active;
      if (active) {
        document.documentElement.setAttribute('data-tv-remote', 'active');
      } else {
        document.documentElement.removeAttribute('data-tv-remote');
        clearFocusMark();
      }
    };

    const applyFocus = (el: HTMLElement) => {
      if (focusedEl && focusedEl !== el) {
        focusedEl.removeAttribute('data-tv-focused');
      }
      focusedEl = el;
      setRemoteActive(true);
      el.setAttribute('data-tv-focused', 'true');
      try {
        el.focus({ preventScroll: true });
      } catch {
        // Some non-native focusable elements ignore preventScroll
      }
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    };

    const ensureInitialFocus = (candidates: HTMLElement[]): HTMLElement | null => {
      if (candidates.length === 0) return null;
      const inView = candidates.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
      });
      const pool = inView.length > 0 ? inView : candidates;
      // Pick the topmost visible element (prefer active main content over fixed topbar if already scrolled)
      const mainFirst = pool.filter((el) => !el.closest('#kino-topbar'));
      return (mainFirst.length > 0 ? mainFirst[0] : pool[0]) ?? null;
    };

    const moveFocus = (direction: 'up' | 'down' | 'left' | 'right'): boolean => {
      const candidates = getFocusableElements();
      if (candidates.length === 0) return false;

      const current =
        focusedEl && document.contains(focusedEl) && candidates.includes(focusedEl)
          ? focusedEl
          : document.activeElement instanceof HTMLElement && candidates.includes(document.activeElement)
            ? document.activeElement
            : null;

      if (!current) {
        const first = ensureInitialFocus(candidates);
        if (!first) return false;
        applyFocus(first);
        return true;
      }

      const originRect = current.getBoundingClientRect();
      const origin = centerOf(originRect);

      let best: HTMLElement | null = null;
      let bestScore = Number.POSITIVE_INFINITY;

      for (const candidate of candidates) {
        if (candidate === current) continue;
        const rect = candidate.getBoundingClientRect();
        const target = centerOf(rect);

        const dx = target.x - origin.x;
        const dy = target.y - origin.y;

        let primary = 0;
        let secondary = 0;

        if (direction === 'right') {
          if (dx <= 6) continue;
          primary = dx;
          secondary = Math.abs(dy);
          // Favor same horizontal row
          if (rect.bottom < originRect.top || rect.top > originRect.bottom) {
            secondary += 120;
          }
        } else if (direction === 'left') {
          if (dx >= -6) continue;
          primary = -dx;
          secondary = Math.abs(dy);
          if (rect.bottom < originRect.top || rect.top > originRect.bottom) {
            secondary += 120;
          }
        } else if (direction === 'down') {
          if (dy <= 6) continue;
          primary = dy;
          secondary = Math.abs(dx);
          if (rect.right < originRect.left || rect.left > originRect.right) {
            secondary += 40;
          }
        } else {
          if (dy >= -6) continue;
          primary = -dy;
          secondary = Math.abs(dx);
          if (rect.right < originRect.left || rect.left > originRect.right) {
            secondary += 40;
          }
        }

        // Weighted Euclidean score strongly prefers aligned elements in the direction cone
        const score = primary + secondary * 2.1;
        if (score < bestScore) {
          bestScore = score;
          best = candidate;
        }
      }

      if (!best) return false;
      applyFocus(best);
      return true;
    };

    const executeCommand = (command: TvRemoteCommand): boolean => {
      if (command === 'playPause') {
        return toggleActiveVideo();
      }
      if (command === 'home') {
        clearFocusMark();
        onHome?.();
        return true;
      }
      if (command === 'back') {
        onBack?.();
        return true;
      }
      if (command === 'select') {
        const target =
          (focusedEl && document.contains(focusedEl) ? focusedEl : null) ??
          (document.activeElement instanceof HTMLElement ? document.activeElement : null);
        if (target) {
          target.click();
          return true;
        }
        const first = ensureInitialFocus(getFocusableElements());
        if (first) {
          applyFocus(first);
          return true;
        }
        return false;
      }
      return moveFocus(command);
    };

    window.__kinoRemoteCommand = executeCommand;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const typing = isTypingTarget(document.activeElement);

      if (event.key === 'MediaPlayPause') {
        if (toggleActiveVideo()) {
          event.preventDefault();
        }
        return;
      }

      if (event.key === 'Escape') {
        if (onBack) {
          onBack();
        }
        return;
      }

      if (typing) return;

      switch (event.key) {
        case 'ArrowUp':
          if (moveFocus('up')) event.preventDefault();
          break;
        case 'ArrowDown':
          if (moveFocus('down')) event.preventDefault();
          break;
        case 'ArrowLeft':
          if (moveFocus('left')) event.preventDefault();
          break;
        case 'ArrowRight':
          if (moveFocus('right')) event.preventDefault();
          break;
        case 'Enter':
          if (remoteMode && focusedEl && document.contains(focusedEl)) {
            event.preventDefault();
            focusedEl.click();
          }
          break;
        case 'Backspace':
          if (remoteMode && onBack) {
            event.preventDefault();
            onBack();
          }
          break;
        default:
          break;
      }
    };

    const handlePointerActivity = () => {
      if (remoteMode) {
        setRemoteActive(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pointerdown', handlePointerActivity, { passive: true });
    window.addEventListener('touchstart', handlePointerActivity, { passive: true });

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pointerdown', handlePointerActivity);
      window.removeEventListener('touchstart', handlePointerActivity);
      delete window.__kinoRemoteCommand;
      setRemoteActive(false);
    };
  }, [onBack, onHome]);
}
