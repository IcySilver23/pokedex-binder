import { useEffect, useRef } from "react";
import { cardImage } from "../lib/catalog";
import { keyOfCard, type OwnedCard } from "../lib/collection";
import { insertKeyframes, INSERT_MS } from "../lib/insert";

export interface Flight {
  token: number;
  card: OwnedCard;
  /**
   * How long the arc takes. Left out for a newly added card, which gets the
   * full hand-carries-it pause; a form move passes something quicker because
   * the moves play one after another.
   */
  ms?: number;
  /**
   * Set for a form move: the pocket's ring and badge already say the card
   * arrived, so the layer stays quiet instead of pulsing it and raising a toast.
   */
  quiet?: boolean;
}

export interface LandedCard {
  /** Entry key of the pocket the card settled into. */
  key: string;
  /** Viewport position of the pocket the card settled into. */
  top: number;
  height: number;
  /** The flight asked not to be announced. */
  quiet?: boolean;
}

interface Props {
  flight: Flight;
  onLand: (landed: LandedCard) => void;
}

/** Longest the page turn is worth waiting for before measuring the pocket. */
const SETTLE_MS = 600;
/** A frame normally arrives in ~16ms; in an occluded window it never does. */
const FRAME_MS = 120;

/**
 * Flies the new card from the bottom of the screen into its pocket.
 * Waits for the page-turn animation to settle so the target is measured in its
 * final position, then reports where it landed.
 *
 * Reporting is guaranteed: every wait here is bounded and the pocket is settled
 * by hand rather than left as an empty sleeve.
 *
 * The animation is deliberately not skipped when `document.hidden` is set. That
 * flag is true in embedded/occluded windows where the page is still being
 * watched, and skipping on it silently turned the fly-in into a card that just
 * appears. A genuinely hidden tab still settles: frames are bounded below and
 * the binder's own guard lands the card if the animation never reports.
 */
export function FlightLayer({ flight, onLand }: Props) {
  const landRef = useRef(onLand);
  landRef.current = onLand;
  // Which flight is current, so a cleanup can tell "interrupted" from "replaced".
  const flightRef = useRef(flight);
  flightRef.current = flight;
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = cardRef.current;
    const pocketKey = keyOfCard(flight.card);
    let cancelled = false;
    let reported = false;
    // False until the animation is actually running. StrictMode mounts effects
    // twice, and the throwaway first cleanup must not settle the flight —
    // otherwise the card appears instantly and the animation is never seen.
    let began = false;

    const finish = (top = window.innerHeight, height = 0) => {
      if (cancelled || reported) return;
      reported = true;
      landRef.current({ key: pocketKey, top, height, quiet: flight.quiet });
    };

    // Nothing to fly: drop the card into its pocket straight away instead of
    // leaving it hidden behind the guard.
    if (!element) {
      finish();
      return () => {
        cancelled = true;
      };
    }

    const nextFrame = () =>
      new Promise<void>((resolve) => {
        let settled = false;
        const go = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        requestAnimationFrame(go);
        window.setTimeout(go, FRAME_MS);
      });

    const run = async () => {
      const page = document.querySelector(".page");
      const animations = page?.getAnimations ? page.getAnimations() : [];
      if (animations.length) {
        // Bounded: a frozen page turn would otherwise never resolve.
        await Promise.race([
          Promise.all(animations.map((a) => a.finished.catch(() => undefined))),
          new Promise<void>((resolve) => window.setTimeout(resolve, SETTLE_MS)),
        ]);
      }
      await nextFrame();
      if (cancelled || reported) return;

      const target = document.querySelector(`[data-card="${pocketKey}"]`);
      if (!(target instanceof HTMLElement)) {
        finish();
        return;
      }

      const to = target.getBoundingClientRect();
      const from = element.getBoundingClientRect();
      if (!from.width || !to.width) {
        finish(to.top, to.height);
        return;
      }

      const scale = Math.max(0.15, to.width / from.width);
      const dx = to.left + to.width / 2 - (from.left + from.width / 2);
      const dy = to.top + to.height / 2 - (from.top + from.height / 2);
      // How far above the sleeve the card hovers before it is dropped in.
      const hover = Math.max(46, to.height * 1.05);
      const land = () => finish(to.top, to.height);

      began = true;
      const animation = element.animate(insertKeyframes(dx, dy, scale, hover), {
        duration: flight.ms ?? INSERT_MS,
        fill: "forwards",
      });

      animation.onfinish = land;
      animation.oncancel = land;
    };

    // A throw anywhere in here would otherwise leave the pocket hidden for good.
    void run().catch(() => finish());

    return () => {
      // Interrupted with this flight still current (unmounted mid-animation): the
      // pocket must not stay an empty sleeve. When the flight was merely
      // replaced, the newer card owns `landing` and lands itself. A flight that
      // never started is left to the binder's own guard.
      if (!reported && began && flightRef.current.token === flight.token) finish();
      cancelled = true;
    };
  }, [flight.token, flight.card.dexId, flight.card.form, flight.ms, flight.quiet]);

  return (
    <div className="flight" ref={cardRef} aria-hidden="true">
      <img src={cardImage(flight.card.productId)} alt="" draggable={false} />
    </div>
  );
}
