/**
 * Inputs staged for the Church Studio from elsewhere in the app (today:
 * Media Library Preview / Go Live) while the Studio is not open.
 *
 * The queue lives here — a core module the shell always loads — because
 * the Studio view itself is code-split and may never have been opened
 * this session: an event emitted before the Studio chunk loads would
 * otherwise be lost. The router (shell) enqueues; StudioView drains the
 * queue into real inputs when it attaches.
 */
export const pendingStudioInputs = [];
