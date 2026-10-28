/**
 * The photographs that appear beside Soso.
 *
 * - **photo1** is shown while he is on his break, talking an idea through.
 *   It sits on one side of the stage or the other — whichever feels right.
 * - **photo2** and **photo3** are shown when the operator calls him by name
 *   or says hello. He picks one at random each time.
 */

export const BREAK_PHOTO = '/photo1.jpg';
export const GREETING_PHOTOS = ['/photo2.jpg', '/photo3.jpg'];

export type PhotoSide = 'left' | 'right';
export type PhotoKind = 'break' | 'greeting';

/** Which side of Soso the photo sits on. */
export function pickSide(): PhotoSide {
  return Math.random() < 0.5 ? 'left' : 'right';
}

/** One of the greeting photos, picked at random. */
export function pickGreetingPhoto(): string {
  return GREETING_PHOTOS[Math.floor(Math.random() * GREETING_PHOTOS.length)];
}

/**
 * Does this message call him by name or say hello?
 *
 * The server matches greetings too, but the photograph has to appear the
 * moment he is spoken to — before the brain has finished thinking. So this
 * is deliberately wider than the server's rule: "Soso" or "Hey" on its own
 * counts, and so does a message that simply starts with his name.
 */
export function isGreeting(text: string): boolean {
  return /^\s*(hello|hi|hey|hiya|yo|good\s+(morning|afternoon|evening)|soso)\b/i.test(
    String(text || ''),
  );
}
