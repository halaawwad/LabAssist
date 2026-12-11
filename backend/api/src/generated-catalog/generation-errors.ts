/**
 * The generation worker was interrupted (progress callback failed, job lease lost or its request
 * budget closed). Nothing is published: the saved checkpoint is kept so a later job resumes safely.
 */
export class GenerationInterrupted extends Error {
  constructor(readonly original: unknown) {
    super(original instanceof Error ? original.message : String(original));
    this.name = "GenerationInterrupted";
  }
}

/** The reference evidence does not confirm the requested identity, so nothing may be published. */
export class IdentityUnconfirmed extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IdentityUnconfirmed";
  }
}
