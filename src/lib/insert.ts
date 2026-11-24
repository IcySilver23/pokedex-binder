/**
 * How long a card takes to be sleeved. Slow on purpose: it has to read as a
 * hand carrying the card across the page and dropping it into the pocket, not
 * as a flicker, so every beat gets enough time to register.
 */
export const INSERT_MS = 1300;

/**
 * Keyframes that carry a card from where it starts into a pocket.
 *
 * The beats: held at an angle → swung up and across → squared off above the
 * sleeve → dropped in with gravity. Every frame keeps the same transform
 * functions so positions interpolate rather than matrices, and each step eases
 * on its own so the lift is smooth while the drop accelerates.
 *
 * @param dx    horizontal travel to the pocket centre
 * @param dy    vertical travel to the pocket centre
 * @param scale size of the pocket relative to the flying card
 * @param hover how far above the pocket the card hangs before dropping
 */
export function insertKeyframes(
  dx: number,
  dy: number,
  scale: number,
  hover: number,
): Keyframe[] {
  return [
    {
      transform: "perspective(900px) translate(0px, 0px) scale(1) rotate(-8deg) rotateX(12deg)",
      filter: "drop-shadow(0 26px 22px rgba(0, 0, 0, 0.55))",
      opacity: 1,
      easing: "cubic-bezier(.22,.66,.3,1)",
    },
    {
      transform: `perspective(900px) translate(${dx * 0.58}px, ${
        dy * 0.6 - hover * 0.45
      }px) scale(${1 + (scale - 1) * 0.6}) rotate(-5deg) rotateX(16deg)`,
      filter: "drop-shadow(0 30px 26px rgba(0, 0, 0, 0.48))",
      opacity: 1,
      offset: 0.34,
      easing: "cubic-bezier(.3,.74,.34,1)",
    },
    {
      transform: `perspective(900px) translate(${dx}px, ${
        dy - hover
      }px) scale(${scale}) rotate(0deg) rotateX(7deg)`,
      filter: "drop-shadow(0 16px 12px rgba(0, 0, 0, 0.42))",
      opacity: 1,
      offset: 0.66,
      easing: "cubic-bezier(.55,.04,.85,.42)",
    },
    {
      transform: `perspective(900px) translate(${dx}px, ${dy}px) scale(${scale}) rotate(0deg) rotateX(0deg)`,
      filter: "drop-shadow(0 3px 3px rgba(0, 0, 0, 0.3))",
      opacity: 1,
      offset: 0.9,
      easing: "cubic-bezier(.2,.9,.4,1)",
    },
    {
      transform: `perspective(900px) translate(${dx}px, ${dy}px) scale(${scale}) rotate(0deg) rotateX(0deg)`,
      filter: "drop-shadow(0 1px 2px rgba(0, 0, 0, 0.24))",
      opacity: 1,
    },
  ];
}
